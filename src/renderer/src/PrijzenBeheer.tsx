import { useCallback, useEffect, useState } from 'react'
import type { PrijzenView } from '../../shared/ipc'
import { PRODUCTEN } from '../../shared/prijzen/catalogus'
import { nieuwJaar } from '../../shared/prijzen/jaar'
import type { ProductId, Prijstabel } from '../../shared/prijzen/types'
import { api, unwrap } from './api'
import { Modal, useAction } from './ui'

/** Beheer > Prijzen: de prijstabel per jaar aanpassen (alleen super admin). */
export function PrijzenBeheer() {
  const [view, setView] = useState<PrijzenView | null>(null)
  const [draft, setDraft] = useState<Prijstabel | null>(null)
  const [jaar, setJaar] = useState<number>(new Date().getFullYear())
  const [error, setError] = useState('')
  const [nieuw, setNieuw] = useState(false)
  const act = useAction()

  const load = useCallback(() => {
    setError('')
    void api.prijzenLaden().then((r) => {
      if (!r.ok) return setError(r.error)
      setView(r.value)
      setDraft(kopie(r.value.tabel))
      setJaar((j) => (r.value.tabel.jaren.some((x) => x.jaar === j) ? j : (r.value.tabel.jaren.at(-1)?.jaar ?? j)))
    })
  }, [])
  useEffect(load, [load])

  if (error) return <div className="notice notice-danger">{error}</div>
  if (!view || !draft) return null
  const gewijzigd = JSON.stringify(draft) !== JSON.stringify(view.tabel)
  const huidig = draft.jaren.find((j) => j.jaar === jaar)
  const vorig = draft.jaren.filter((j) => j.jaar < jaar).at(-1)
  const ontbreekt = PRODUCTEN.filter((p) => !huidig?.producten[p.id])

  const zet = (pad: (string | number)[], waarde: unknown): void => {
    const t = kopie(draft)
    let o = t.jaren.find((j) => j.jaar === jaar)!.producten as Record<string | number, unknown>
    for (const k of pad.slice(0, -1)) o = o[k] as Record<string | number, unknown>
    if (waarde === undefined) delete o[pad.at(-1)!]
    else o[pad.at(-1)!] = waarde
    setDraft(t)
  }

  const overnemen = (id: ProductId): void => {
    if (!vorig?.producten[id]) return
    const t = kopie(draft)
    t.jaren.find((j) => j.jaar === jaar)!.producten[id] = zonderCodes(kopie(vorig.producten[id]!))
    setDraft(t)
  }

  const opslaan = async (): Promise<void> => {
    const r = await act(() => unwrap(api.prijzenOpslaan(draft, view.versie)), 'Prijzen opgeslagen. Iedereen ziet ze na het opnieuw openen van Offertes & licenties.')
    if (r) {
      setView(r)
      setDraft(kopie(r.tabel))
    }
  }

  return (
    <div className="stack">
      <div className="notice">
        Prijzen staan in <span className="mono small">{view.bestand}</span> ({view.bron === 'gedeeld' ? 'gedeeld bestand' : 'nog niet aangemaakt: de ingebouwde prijzen gelden'}).
        {view.tabel.bijgewerkt && ` Laatst bijgewerkt ${new Date(view.tabel.bijgewerkt.op).toLocaleString('nl-NL')} door ${view.tabel.bijgewerkt.door}.`}
      </div>
      {view.waarschuwing && <div className="notice notice-warn">{view.waarschuwing}</div>}
      <div className="input-with-btns">
        <label className="field" style={{ width: 160 }}>
          <span>Jaar</span>
          <select value={jaar} onChange={(e) => setJaar(Number(e.target.value))}>
            {draft.jaren.map((j) => (
              <option key={j.jaar} value={j.jaar}>
                {j.jaar}
              </option>
            ))}
          </select>
        </label>
        <button className="btn" style={{ alignSelf: 'flex-end' }} onClick={() => setNieuw(true)}>
          Nieuw jaar…
        </button>
        <span style={{ flex: 1 }} />
        <button className="btn" style={{ alignSelf: 'flex-end' }} disabled={!gewijzigd} onClick={() => setDraft(kopie(view.tabel))}>
          Wijzigingen ongedaan maken
        </button>
        <button className="btn btn-primary" style={{ alignSelf: 'flex-end' }} disabled={!gewijzigd} onClick={() => void opslaan()}>
          Opslaan
        </button>
      </div>

      {ontbreekt.length > 0 && (
        <div className="notice notice-warn">
          <p>Voor {jaar} zijn nog geen prijzen voor:</p>
          {ontbreekt.map((p) => (
            <div key={p.id} className="input-with-btns">
              <span style={{ flex: 1 }}>{p.naam}</span>
              {vorig?.producten[p.id] && (
                <button className="btn btn-sm" onClick={() => overnemen(p.id)}>
                  Overnemen uit {vorig.jaar}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {PRODUCTEN.filter((p) => huidig?.producten[p.id]).map((p) => (
        <section key={p.id} className="card stack">
          <div className="input-with-btns">
            <h2 style={{ flex: 1 }}>{p.naam}</h2>
            <button className="btn btn-sm btn-ghost-danger" onClick={() => zet([p.id], undefined)} title={`Geen prijs voor ${p.naam} in ${jaar}`}>
              Weghalen uit {jaar}
            </button>
          </div>
          <Velden waarde={huidig!.producten[p.id]} pad={[p.id]} zet={zet} />
        </section>
      ))}

      {nieuw && (
        <NieuwJaar
          tabel={draft}
          onClose={() => setNieuw(false)}
          onMaak={(van, naar, pct) => {
            try {
              setDraft(nieuwJaar(draft, van, naar, pct))
              setJaar(naar)
              setNieuw(false)
            } catch (e) {
              void act(() => Promise.reject(e))
            }
          }}
        />
      )}
    </div>
  )
}

const kopie = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T

function zonderCodes<T>(x: T): T {
  return JSON.parse(JSON.stringify(x), (k, v) => (k === 'wefact' ? undefined : v)) as T
}

const LABELS: Record<string, string> = {
  basis: 'Basispakket',
  groot: 'Groot pakket',
  compleet: 'Compleet pakket',
  instrument: 'Extra instrument',
  module: 'Extra module',
  skillsMatch: 'Skills Match',
  extraProfessional: 'Extra professional account',
  extra100: 'Extra verbruik (per overschrijding van 100 cliënten)',
  beroepenset: 'Extra beroepenset',
  enkel: 'Enkel (Beroepentest)',
  start: 'Startbedrag',
  startTot: 'Startbedrag tot en met (leerlingen)',
  perLeerling: 'Per leerling',
  bundel: 'Bundel (100 cliënten)',
  mini: 'Mini Bundel (20 cliënten)',
  combi: 'Combi Bundel (100 cliënten)',
  combiMini: 'Combi Mini Bundel (20 cliënten)',
  incompany: 'Incompany training',
  perKm: 'Reiskosten per km',
  perPersoon: 'Training bij Icares per persoon',
  index: 'Index op de basisstaffel (2026: 1,03)',
  max: 'Maximaal aantal opleidingen',
  staffels: 'Staffels',
  varianten: 'Varianten',
  bestaand: 'Bestaande klant',
  nieuw: 'Nieuwe klant',
  perOpties: 'Prijs per cliënt',
  wefact: 'WeFact-code'
}

const isPrijs = (v: unknown): v is { centen: number; wefact?: string } =>
  !!v && typeof v === 'object' && typeof (v as { centen?: unknown }).centen === 'number' && Object.keys(v).every((k) => k === 'centen' || k === 'wefact')

function label(k: string | number, ouder?: string | number): string {
  if (ouder === 'perOpties') return Number(k) === 0 ? 'Beroepentest' : `Beroepentest + ${k} ${Number(k) === 1 ? 'optie' : 'opties'}`
  if (ouder === 'staffels') return `${k} cliënten`
  return LABELS[String(k)] ?? String(k)
}

function Velden({ waarde, pad, zet }: { waarde: unknown; pad: (string | number)[]; zet: (pad: (string | number)[], v: unknown) => void }) {
  if (!waarde || typeof waarde !== 'object') return null
  const ouder = pad.at(-1)
  const items = Object.entries(waarde as Record<string, unknown>).filter(([k]) => k !== 'soort' && k !== 'basisInhoud')
  return (
    <div className="prijs-velden">
      {items.map(([k, v]) => {
        const key = Array.isArray(waarde) ? Number(k) : k
        const p = [...pad, key]
        if (isPrijs(v))
          return (
            <div key={k} className="prijs-rij">
              <span>{label(key, ouder)}</span>
              <input
                type="number"
                step="0.01"
                min={0}
                aria-label={`${label(key, ouder)} (euro)`}
                value={v.centen / 100}
                onChange={(e) => zet(p, { ...v, centen: Math.max(0, Math.round(Number(e.target.value) * 100)) })}
              />
              <input
                aria-label={`${label(key, ouder)} WeFact-code`}
                placeholder="WeFact-code"
                value={v.wefact ?? ''}
                onChange={(e) => zet(p, e.target.value.trim() ? { ...v, wefact: e.target.value.trim() } : { centen: v.centen })}
              />
            </div>
          )
        if (k === 'btw')
          return (
            <div key={k} className="prijs-rij">
              <span>BTW (standaard)</span>
              <select value={String(v)} onChange={(e) => zet(p, Number(e.target.value))}>
                <option value="21">21%</option>
                <option value="0">Vrijgesteld (CRKBO)</option>
              </select>
              <span />
            </div>
          )
        if (typeof v === 'number')
          return (
            <div key={k} className="prijs-rij">
              <span>{ouder === 'max' ? k : label(key, ouder)}</span>
              <input type="number" step={k === 'index' ? '0.0001' : '1'} min={0} value={v} onChange={(e) => zet(p, Math.max(0, Number(e.target.value)))} />
              <span />
            </div>
          )
        if (typeof v === 'string')
          return (
            <div key={k} className="prijs-rij">
              <span>{label(key, ouder)}</span>
              <input value={v} onChange={(e) => zet(p, e.target.value.trim() || undefined)} />
              <span />
            </div>
          )
        return (
          <div key={k} className="prijs-groep">
            <h3>{label(key, ouder)}</h3>
            <Velden waarde={v} pad={p} zet={zet} />
          </div>
        )
      })}
    </div>
  )
}

function NieuwJaar({ tabel, onClose, onMaak }: { tabel: Prijstabel; onClose: () => void; onMaak: (van: number, naar: number, procent: number) => void }) {
  const laatste = tabel.jaren.at(-1)?.jaar ?? new Date().getFullYear()
  const [van, setVan] = useState(laatste)
  const [naar, setNaar] = useState(laatste + 1)
  const [pct, setPct] = useState(3)
  return (
    <Modal title="Nieuw jaar" onClose={onClose}>
      <div className="stack">
        <p className="muted">
          Het nieuwe jaar wordt een kopie van een bestaand jaar, met alle bedragen een percentage hoger (vanaf € 5 afgerond op hele euro’s). WeFact-codes worden leeggemaakt: vul de nieuwe
          codes daarna in. Er wordt pas iets opgeslagen als je op Opslaan klikt.
        </p>
        <div className="grid-form">
          <label className="field">
            <span>Uitgaan van</span>
            <select value={van} onChange={(e) => setVan(Number(e.target.value))}>
              {tabel.jaren.map((j) => (
                <option key={j.jaar} value={j.jaar}>
                  {j.jaar}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Nieuw jaar</span>
            <input type="number" value={naar} onChange={(e) => setNaar(Number(e.target.value))} />
          </label>
          <label className="field">
            <span>Verhoging (%)</span>
            <input type="number" step="0.1" value={pct} onChange={(e) => setPct(Number(e.target.value))} />
          </label>
        </div>
        <div className="row-end">
          <button className="btn" onClick={onClose}>
            Annuleren
          </button>
          <button className="btn btn-primary" onClick={() => onMaak(van, naar, pct)}>
            Jaar maken
          </button>
        </div>
      </div>
    </Modal>
  )
}
