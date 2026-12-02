import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { plusDagen, vandaagLokaal } from '../../shared/organisaties/periode'
import {
  ORG_PRODUCTEN,
  PRODUCT_NAMEN,
  type InstrumentTelling,
  type OrgDetail,
  type OrgGroep,
  type OrgOverzicht,
  type OrgProduct,
  type OrgRegel,
  type Periode,
  type PeriodeKeuze,
  type Telling
} from '../../shared/organisaties/types'
import { verandering } from '../../shared/organisaties/verbruik'
import { voorstelAfgenomen } from '../../shared/organisaties/voorstel'
import { euroTekst } from '../../shared/prijzen/bereken'
import { api, unwrap } from './api'
import { Empty, Icon, Modal, useAction } from './ui'

const GROEPEN: { id: OrgGroep; label: string }[] = [
  { id: 'onderwijs', label: 'Onderwijs' },
  { id: 'professional', label: 'Professional' },
  { id: 'overig', label: 'Overig' }
]

// ---------- kleine hulpjes (ook voor het detailscherm) ----------

/** 'YYYY-MM-DD' → '1-3-2026' */
export function datum(dag: string): string {
  const [j, m, d] = dag.split('-').map(Number)
  return `${d}-${m}-${j}`
}

/** Periode met inclusieve einddatum, bijv. "1-3-2026 t/m 28-2-2027". */
export function periodeTekst(p: Periode): string {
  return `${datum(p.van)} t/m ${datum(plusDagen(p.tot, -1))}`
}

export function Verschil({ t }: { t: Telling }) {
  const v = verandering(t)
  if (v.soort === 'nieuw') return <span className="trend trend-op">nieuw</span>
  if (v.soort === 'gelijk') return <span className="trend">=</span>
  const op = v.soort === 'stijging'
  return (
    <span className={`trend ${op ? 'trend-op' : 'trend-af'}`} title={op ? 'Stijging' : 'Daling'}>
      {op ? '▲' : '▼'} {op ? '+' : ''}
      {v.verschil} ({v.procent}%)
    </span>
  )
}

export function productTekst(r: OrgRegel): string {
  return r.product ? PRODUCT_NAMEN[r.product] : 'Nog indelen'
}

function ExtraLabel({ r }: { r: OrgRegel }) {
  if (r.extra.soort === 'bedrag' && r.extra.bedragCenten > 0) return <span className="tag tag-warn">Extra {euroTekst(r.extra.bedragCenten)}</span>
  if (r.extra.soort === 'geen-prijs' && r.extra.teVeel > 0) return <span className="tag tag-warn">{r.extra.teVeel} te veel</span>
  return null
}

// ---------- scherm ----------

/** Organisaties: verbruik per organisatie, met extra verbruik boven het afgenomen aantal cliënten. */
export function Organisaties() {
  const [keuze, setKeuze] = useState<PeriodeKeuze>({ soort: 'licentiejaar' })
  const [data, setData] = useState<OrgOverzicht | null>(null)
  const [laden, setLaden] = useState(false)
  const [fout, setFout] = useState('')
  const [groep, setGroep] = useState<OrgGroep>('onderwijs')
  const [zoek, setZoek] = useState('')
  const [ookInactief, setOokInactief] = useState(false)
  const [open, setOpen] = useState<number | null>(null)

  const laad = useCallback(async (k: PeriodeKeuze): Promise<void> => {
    setLaden(true)
    setFout('')
    const r = await api.orgOverzicht(k)
    setLaden(false)
    if (r.ok) setData(r.value)
    else setFout(r.error)
  }, [])
  useEffect(() => void laad(keuze), [laad, keuze])

  const actief = useMemo(() => (data ? data.regels.filter((r) => ookInactief || !data.bron.heeftStatus || r.status === 'active') : []), [data, ookInactief])
  const gevonden = useMemo(() => {
    const q = zoek.trim().toLowerCase()
    return q ? actief.filter((r) => r.naam.toLowerCase().includes(q) || String(r.id) === q) : actief
  }, [actief, zoek])
  const aantal = (g: OrgGroep): number => gevonden.filter((r) => r.groep === g).length
  const tabjes = GROEPEN.filter((g) => g.id !== 'overig' || actief.some((r) => r.groep === 'overig'))
  const lijst = gevonden.filter((r) => r.groep === groep)

  if (open !== null) {
    return <OrgDetailScherm orgId={open} keuze={keuze} onTerug={() => setOpen(null)} onGewijzigd={() => void laad(keuze)} />
  }

  return (
    <div className="page">
      <header className="pane-head">
        <h1>Organisaties</h1>
        <button className="btn" disabled={laden} onClick={() => void laad(keuze)}>
          {laden ? 'Laden…' : 'Vernieuwen'}
        </button>
      </header>

      <PeriodeKiezer keuze={keuze} onChange={setKeuze} />
      {fout && <div className="notice notice-danger">{fout}</div>}
      {data?.waarschuwingen.map((w) => (
        <div key={w} className="notice notice-warn">
          {w}
        </div>
      ))}

      <div className="org-balk">
        <label className="search grow">
          <Icon name="search" />
          <input placeholder="Zoek op naam of platform-id" value={zoek} onChange={(e) => setZoek(e.target.value)} aria-label="Zoek organisatie" />
        </label>
        {data?.bron.heeftStatus !== false && (
          <label className="check">
            <input type="checkbox" checked={ookInactief} onChange={(e) => setOokInactief(e.target.checked)} />
            Ook niet-actieve organisaties
          </label>
        )}
      </div>

      <div className="tabs" role="tablist">
        {tabjes.map((g) => (
          <button key={g.id} role="tab" aria-selected={groep === g.id} className={groep === g.id ? 'on' : ''} onClick={() => setGroep(g.id)}>
            {g.label} <span className="muted">({aantal(g.id)})</span>
          </button>
        ))}
      </div>

      {!data && laden && <p className="muted">Gegevens ophalen uit Icares Professional…</p>}
      {data && lijst.length === 0 && <Empty>{zoek ? 'Geen organisaties gevonden.' : 'Geen organisaties in deze groep.'}</Empty>}
      {data && lijst.length > 0 && (
        <div className="card">
          <table className="table org-tabel">
            <thead>
              <tr>
                <th>Organisatie</th>
                <th>Product</th>
                <th className="right">Cliënten</th>
                <th className="right">Vorige periode</th>
                <th>Verschil</th>
                <th className="right">Professionals</th>
                <th>Extra verbruik</th>
              </tr>
            </thead>
            <tbody>
              {lijst.map((r) => (
                <tr key={r.id} className="org-rij" onClick={() => setOpen(r.id)}>
                  <td>
                    <button className="link-btn org-naam" onClick={() => setOpen(r.id)}>
                      {r.naam}
                    </button>
                    <div className="muted small">
                      id {r.id}
                      {keuze.soort === 'licentiejaar' && <> · {periodeTekst(r.periode)}</>}
                      {r.status && r.status !== 'active' && <> · {r.status}</>}
                    </div>
                  </td>
                  <td>
                    {productTekst(r)} {r.productAangepast ? <span className="tag">aangepast</span> : <span className="muted small">voorstel</span>}
                  </td>
                  <td className="right strong">{r.clienten.nu}</td>
                  <td className="right">{r.clienten.vorig}</td>
                  <td>
                    <Verschil t={r.clienten} />
                  </td>
                  <td className="right">{r.professionals.nu}</td>
                  <td>
                    <ExtraLabel r={r} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function PeriodeKiezer({ keuze, onChange }: { keuze: PeriodeKeuze; onChange: (k: PeriodeKeuze) => void }) {
  const vandaag = vandaagLokaal()
  const [eigen, setEigen] = useState(keuze.soort === 'eigen')
  const [van, setVan] = useState(keuze.soort === 'eigen' ? keuze.van : `${vandaag.slice(0, 4)}-01-01`)
  const [tot, setTot] = useState(keuze.soort === 'eigen' ? keuze.tot : vandaag)
  return (
    <div className="org-periode">
      <div className="chips" role="group" aria-label="Periode">
        <button
          className={`chip ${!eigen ? 'on' : ''}`}
          onClick={() => {
            setEigen(false)
            if (keuze.soort !== 'licentiejaar') onChange({ soort: 'licentiejaar' })
          }}
        >
          Licentiejaar
        </button>
        <button className={`chip ${eigen ? 'on' : ''}`} onClick={() => setEigen(true)}>
          Van … tot …
        </button>
      </div>
      {eigen && (
        <div className="row-wrap">
          <label className="row-wrap small">
            Van <input type="date" value={van} onChange={(e) => setVan(e.target.value)} aria-label="Van" />
          </label>
          <label className="row-wrap small">
            Tot en met <input type="date" value={tot} onChange={(e) => setTot(e.target.value)} aria-label="Tot en met" />
          </label>
          <button className="btn btn-sm btn-primary" disabled={!van || !tot || van > tot} onClick={() => onChange({ soort: 'eigen', van, tot })}>
            Toepassen
          </button>
        </div>
      )}
      <span className="muted small">
        {keuze.soort === 'licentiejaar'
          ? 'Per organisatie het huidige licentiejaar, vergeleken met het licentiejaar ervoor.'
          : `${periodeTekst({ van: keuze.van, tot: plusDagen(keuze.tot, 1) })}, vergeleken met een even lange periode ervoor.`}
      </span>
    </div>
  )
}

// ---------- detail ----------

function OrgDetailScherm({ orgId, keuze, onTerug, onGewijzigd }: { orgId: number; keuze: PeriodeKeuze; onTerug: () => void; onGewijzigd: () => void }) {
  const [d, setD] = useState<OrgDetail | null>(null)
  const [fout, setFout] = useState('')
  const [aanpassen, setAanpassen] = useState(false)

  const laad = useCallback(async (): Promise<void> => {
    setFout('')
    const r = await api.orgDetail(orgId, keuze)
    if (r.ok) setD(r.value)
    else setFout(r.error)
  }, [orgId, keuze])
  useEffect(() => void laad(), [laad])

  const r = d?.regel
  return (
    <div className="page">
      <div className="docs-nav">
        <button className="btn btn-sm back-btn" onClick={onTerug}>
          <Icon name="back" />
          Terug naar de lijst
        </button>
      </div>
      {fout && <div className="notice notice-danger">{fout}</div>}
      {!d && !fout && <p className="muted">Gegevens ophalen…</p>}
      {d && r && (
        <>
          <header className="pane-head">
            <div>
              <h1>{r.naam}</h1>
              <span className="muted small">
                Platform-id {r.id}
                {r.licentietype && <> · licentietype “{r.licentietype}”</>}
                {r.status && <> · status {r.status}</>}
              </span>
            </div>
            <button className="btn" onClick={() => setAanpassen(true)}>
              <Icon name="edit" />
              Aanpassen
            </button>
          </header>
          {d.waarschuwingen.map((w) => (
            <div key={w} className="notice notice-warn">
              {w}
            </div>
          ))}

          <div className="org-feiten">
            <div>
              <span className="field-label">Product</span>
              <span>
                {productTekst(r)} {r.productAangepast ? <span className="tag">aangepast</span> : <span className="muted small">voorstel</span>}
              </span>
            </div>
            <div>
              <span className="field-label">Afgenomen</span>
              <span>
                {r.afgenomen === null ? '—' : `${r.afgenomen} cliënten`}{' '}
                {r.afgenomen !== null && (r.afgenomenAangepast ? <span className="tag">aangepast</span> : <span className="muted small">voorstel</span>)}
              </span>
            </div>
            <div>
              <span className="field-label">{d.eigenPeriode ? 'Periode' : 'Licentiejaar'}</span>
              <span>{periodeTekst(r.periode)}</span>
            </div>
            <div>
              <span className="field-label">Vorige periode</span>
              <span>{periodeTekst(r.vorige)}</span>
            </div>
          </div>

          <div className="org-tegels">
            <Tegel titel="Nieuwe cliënten" getal={r.clienten.nu} onder={<Verschil t={r.clienten} />} />
            <Tegel titel="Nieuwe cliënten vorige periode" getal={r.clienten.vorig} />
            <Tegel titel="Professionals" getal={r.professionals.nu} onder={<Verschil t={r.professionals} />} />
            <Tegel titel="Professionals vorige periode" getal={r.professionals.vorig} />
          </div>

          <ExtraBlok r={r} />

          <h2 className="section-title">Instrumenten</h2>
          <Instrumenten lijst={d.instrumenten} />

          <p className="muted small">
            Cliënten zijn nieuwe cliëntaccounts die in Icares Professional zijn aangemaakt. Accounts die helemaal uit de database zijn gewist,
            tellen niet mee. Professionals is het aantal professionalaccounts op de laatste dag van de periode (of vandaag).
          </p>
          {aanpassen && (
            <Aanpassen
              regel={r}
              onClose={() => setAanpassen(false)}
              onOpgeslagen={() => {
                setAanpassen(false)
                void laad()
                onGewijzigd()
              }}
            />
          )}
        </>
      )}
    </div>
  )
}

function Tegel({ titel, getal, onder }: { titel: string; getal: number; onder?: ReactNode }) {
  return (
    <div className="org-tegel">
      <span className="field-label">{titel}</span>
      <span className="getal">{getal}</span>
      {onder}
    </div>
  )
}

function ExtraBlok({ r }: { r: OrgRegel }) {
  const e = r.extra
  const teVeel = (e.soort === 'bedrag' || e.soort === 'geen-prijs') && e.teVeel > 0
  return (
    <section className={`card stack org-extra ${teVeel ? 'te-veel' : ''}`} aria-label="Extra verbruik">
      <h2>Extra verbruik</h2>
      {e.soort === 'bedrag' && (
        <>
          <p className="offerte-uitleg">
            {e.clienten} nieuwe cliënten, {e.afgenomen} afgenomen →{' '}
            {e.teVeel > 0 ? `${e.teVeel} te veel → ${e.keer} × ${euroTekst(e.prijsCenten)} per 100 extra cliënten` : 'niet meer dan afgenomen'}
          </p>
          <span className="bedrag">
            {euroTekst(e.bedragCenten)} <span className="muted small">excl. btw</span>
          </span>
          <span className="muted small">Prijs: {e.prijsUitleg}. Elke begonnen 100 cliënten boven het afgenomen aantal telt.</span>
        </>
      )}
      {e.soort === 'geen-prijs' && (
        <p className="offerte-uitleg">
          {e.clienten} nieuwe cliënten, {e.afgenomen} afgenomen → {e.teVeel} te veel. Voor dit product staat geen prijs voor extra verbruik in de
          prijstabel.
        </p>
      )}
      {e.soort === 'geen-afgenomen' && <p className="offerte-uitleg">Vul bij “Aanpassen” het afgenomen aantal cliënten in (Solo: 12, 25 of 50).</p>}
      {e.soort === 'nvt' && (
        <p className="offerte-uitleg muted">
          {r.product ? `Niet van toepassing voor ${PRODUCT_NAMEN[r.product]}.` : 'Kies eerst bij “Aanpassen” het product van deze organisatie.'}
        </p>
      )}
    </section>
  )
}

function Instrumenten({ lijst }: { lijst: InstrumentTelling[] }) {
  if (lijst.length === 0) return <Empty>Geen afnames in deze en de vorige periode.</Empty>
  const groepen = [
    { titel: 'Begeleidingsinstrumenten', rijen: lijst.filter((i) => i.begeleiding) },
    { titel: 'Overig', rijen: lijst.filter((i) => !i.begeleiding) }
  ].filter((g) => g.rijen.length)
  return (
    <div className="card">
      <table className="table org-instrumenten">
        <thead>
          <tr>
            <th>Instrument</th>
            <th className="right">Gestart</th>
            <th className="right">Vorige periode</th>
            <th className="right">Afgerond</th>
            <th className="right">Vorige periode</th>
          </tr>
        </thead>
        <tbody>
          {groepen.map((g) => (
            <InstrumentGroep key={g.titel} titel={g.titel} rijen={g.rijen} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function InstrumentGroep({ titel, rijen }: { titel: string; rijen: InstrumentTelling[] }) {
  return (
    <>
      <tr className="org-groep">
        <td colSpan={5}>{titel}</td>
      </tr>
      {rijen.map((i) => (
        <tr key={i.type}>
          <td>
            {i.naam}
            {!i.begeleiding && i.naam !== i.type && <span className="muted small mono"> ({i.type})</span>}
            {i.naam === i.type && <span className="muted small"> · onbekend type</span>}
          </td>
          <td className="right strong">{i.gestart.nu}</td>
          <td className="right">{i.gestart.vorig}</td>
          <td className="right strong">{i.afgerond.nu}</td>
          <td className="right">{i.afgerond.vorig}</td>
        </tr>
      ))}
    </>
  )
}

function Aanpassen({ regel, onClose, onOpgeslagen }: { regel: OrgRegel; onClose: () => void; onOpgeslagen: () => void }) {
  const [product, setProduct] = useState<OrgProduct>(regel.product ?? 'ip-standaard')
  const [aantal, setAantal] = useState(regel.afgenomenAangepast && regel.afgenomen !== null ? String(regel.afgenomen) : '')
  const [bezig, setBezig] = useState(false)
  const act = useAction()
  const voorstel = voorstelAfgenomen(product, regel.professionalsVandaag)
  const vorigeOp = regel.correctie?.op ?? null
  const ongeldig = aantal.trim() !== '' && !/^\d+$/.test(aantal.trim())

  const opslaan = async (correctie: { product: OrgProduct; afgenomen?: number } | null, melding: string): Promise<void> => {
    setBezig(true)
    const ok = await act(() => unwrap(api.orgAanpassen(regel.id, correctie, vorigeOp)).then(() => true), melding)
    setBezig(false)
    if (ok) onOpgeslagen()
  }

  return (
    <Modal title={`${regel.naam} aanpassen`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!ongeldig) void opslaan({ product, ...(aantal.trim() ? { afgenomen: Number(aantal.trim()) } : {}) }, 'Opgeslagen.')
        }}
      >
        <label className="field">
          <span>Product</span>
          <select value={product} onChange={(e) => setProduct(e.target.value as OrgProduct)}>
            {ORG_PRODUCTEN.map((p) => (
              <option key={p} value={p}>
                {PRODUCT_NAMEN[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Afgenomen aantal cliënten</span>
          <input
            inputMode="numeric"
            value={aantal}
            onChange={(e) => setAantal(e.target.value)}
            placeholder={voorstel === null ? 'Geen voorstel' : `Voorstel: ${voorstel}`}
          />
        </label>
        <span className="muted small">Zoals in de licentie staat. Leeg = voorstel. Solo: 12, 25 of 50.</span>
        {ongeldig && <em className="form-error">Vul een heel getal in (0 of meer).</em>}
        <p className="muted small">
          Voorstel: {regel.voorstel.product ? PRODUCT_NAMEN[regel.voorstel.product] : 'Nog indelen'}
          {voorstel !== null && `, ${voorstel} cliënten (${regel.professionalsVandaag} professionals)`}.
          <br />
          {regel.correctie
            ? `Laatst aangepast door ${regel.correctie.door} op ${new Date(regel.correctie.op).toLocaleString('nl-NL')}.`
            : 'Nog niet aangepast.'}
        </p>
        <div className="row-end">
          <button type="button" className="btn" onClick={onClose}>
            Annuleren
          </button>
          {regel.correctie && (
            <button type="button" className="btn" disabled={bezig} onClick={() => void opslaan(null, 'Terug naar het voorstel.')}>
              Terug naar voorstel
            </button>
          )}
          <button className="btn btn-primary" disabled={bezig || ongeldig}>
            Opslaan
          </button>
        </div>
      </form>
    </Modal>
  )
}
