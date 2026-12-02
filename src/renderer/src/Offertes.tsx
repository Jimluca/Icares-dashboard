import { useCallback, useEffect, useMemo, useState } from 'react'
import type { PrijzenView } from '../../shared/ipc'
import { BTW_SOORTEN, bereken, euroTekst } from '../../shared/prijzen/bereken'
import { INSTRUMENTEN, IP_MODULES, PRODUCTEN } from '../../shared/prijzen/catalogus'
import type { Btw, BtwSoort, Keuze, PakketPrijzen, ProductId, ProductPrijzen, Prijstabel, Uitkomst } from '../../shared/prijzen/types'
import { api } from './api'
import { KlantEnDocument } from './KlantEnDocument'
import { Icon } from './ui'

/** Offertes & licenties: rekenhulp op basis van de prijslijsten. */
export function Offertes() {
  const [view, setView] = useState<PrijzenView | null>(null)
  const [error, setError] = useState('')
  const [keuze, setKeuze] = useState<Keuze>(() => ({ jaar: new Date().getFullYear(), product: 'ip-standaard', pakket: 'basis' }))

  const load = useCallback(() => {
    setError('')
    void api.prijzenLaden().then((r) => {
      if (!r.ok) return setError(r.error)
      setView(r.value)
      // Jaar zonder prijzen? Dan het laatste jaar met prijzen.
      setKeuze((k) => (r.value.tabel.jaren.some((j) => j.jaar === k.jaar) ? k : { ...k, jaar: r.value.tabel.jaren.at(-1)?.jaar ?? k.jaar }))
    })
  }, [])
  useEffect(load, [load])

  const uitkomst = useMemo(() => (view ? bereken(keuze, view.tabel) : null), [keuze, view])

  return (
    <div className="page">
      <header className="pane-head">
        <h1>Offertes &amp; licenties</h1>
        {view && (
          <span className="muted small">
            {view.bron === 'gedeeld' && view.tabel.bijgewerkt
              ? `Prijzen: gedeeld bestand, bijgewerkt ${new Date(view.tabel.bijgewerkt.op).toLocaleDateString('nl-NL')} door ${view.tabel.bijgewerkt.door}`
              : 'Prijzen: ingebouwde prijslijsten'}
          </span>
        )}
      </header>
      {error && <div className="notice notice-danger">{error}</div>}
      {view?.waarschuwing && <div className="notice notice-warn">{view.waarschuwing}</div>}
      {view && uitkomst && (
        <div className="offerte-grid">
          <section className="card stack">
            <h2>Samenstellen</h2>
            <KeuzeVelden keuze={keuze} onChange={setKeuze} tabel={view.tabel} />
          </section>
          <section className="card stack offerte-overzicht">
            <h2>Overzicht</h2>
            <Overzicht uitkomst={uitkomst} />
          </section>
        </div>
      )}
      {view && uitkomst && <KlantEnDocument keuze={keuze} uitkomst={uitkomst} />}
    </div>
  )
}

// ---------- hulpjes ----------

function prijzenVan(t: Prijstabel, jaar: number, product: ProductId): ProductPrijzen | undefined {
  return t.jaren.find((j) => j.jaar === jaar)?.producten[product]
}

/** Het pakketdeel van de prijzen (bij IP Onderwijs de gekozen variant). */
function pakketVan(t: Prijstabel, k: Keuze): PakketPrijzen | undefined {
  const p = prijzenVan(t, k.jaar, k.product)
  if (p?.soort === 'pakket') return p
  if (p?.soort === 'onderwijs') return p.varianten[k.variant ?? 'bestaand']
  return undefined
}

function standaardBtw(t: Prijstabel, k: Keuze): Btw | undefined {
  const p = prijzenVan(t, k.jaar, k.product)
  if (!p) return undefined
  if (p.soort === 'onderwijs') return p.varianten[k.variant ?? 'bestaand']?.btw
  return p.btw
}

const getal = (s: string): number => Math.max(0, Math.floor(Number(s) || 0))

function Aantal({ label, value, onChange, min = 0 }: { label: string; value: number | undefined; onChange: (n: number) => void; min?: number }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="number" min={min} value={value ?? 0} onChange={(e) => onChange(getal(e.target.value))} />
    </label>
  )
}

function Keuzeknoppen<T extends string | number>({ label, opties, value, onChange }: { label: string; opties: { v: T; t: string; uit?: boolean }[]; value: T | undefined; onChange: (v: T) => void }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="chips">
        {opties.map((o) => (
          <button key={String(o.v)} type="button" className={`chip ${value === o.v ? 'on' : ''}`} disabled={o.uit} title={o.uit ? 'Niet beschikbaar voor dit jaar of deze variant' : undefined} onClick={() => onChange(o.v)}>
            {o.t}
          </button>
        ))}
      </div>
    </div>
  )
}

// ---------- formulier ----------

const PAKKET_PRODUCTEN: ProductId[] = ['ip-standaard', 'ip-light', 'ip-solo', 'ip-onderwijs', 'ip-mee']

/** Bij wisselen van product: alleen jaar en product houden, met handige standaardwaarden. */
function nieuweKeuze(jaar: number, product: ProductId): Keuze {
  const basis: Keuze = { jaar, product }
  if (PAKKET_PRODUCTEN.includes(product)) Object.assign(basis, { pakket: 'basis' })
  if (product === 'ip-onderwijs') basis.variant = 'bestaand'
  if (product === 'ip-solo') basis.staffel = 12
  if (product === 'ip-vijf') basis.vijf = 'basis'
  if (product === 'ipi') Object.assign(basis, { opties: 0, clienten: 1 })
  if (product === 'quest') basis.leerlingen = 100
  if (product === 'skills-match') basis.bundel = 'bundel'
  if (product === 'study') Object.assign(basis, { niveau: 'MBO', opleidingen: 10 })
  if (product === 'training') Object.assign(basis, { training: 'locatie', km: 0, personen: 1 })
  return basis
}

function KeuzeVelden({ keuze: k, onChange, tabel }: { keuze: Keuze; onChange: (k: Keuze) => void; tabel: Prijstabel }) {
  const set = (patch: Partial<Keuze>): void => onChange({ ...k, ...patch })
  const std = standaardBtw(tabel, k)
  return (
    <>
      <div className="grid-form">
        <label className="field">
          <span>Jaar</span>
          <select value={k.jaar} onChange={(e) => set({ jaar: Number(e.target.value) })}>
            {tabel.jaren.map((j) => (
              <option key={j.jaar} value={j.jaar}>
                {j.jaar}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Product</span>
          <select value={k.product} onChange={(e) => onChange(nieuweKeuze(k.jaar, e.target.value as ProductId))}>
            {PRODUCTEN.map((p) => (
              <option key={p.id} value={p.id}>
                {p.naam}
                {prijzenVan(tabel, k.jaar, p.id) ? '' : ' (geen prijs dit jaar)'}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted small offerte-uitleg">{PRODUCTEN.find((p) => p.id === k.product)?.omschrijving}</p>

      <ProductVelden keuze={k} set={set} tabel={tabel} />

      <label className="field">
        <span>BTW</span>
        <select value={k.btw ?? ''} onChange={(e) => set({ btw: e.target.value === '' ? undefined : (e.target.value as BtwSoort) })}>
          <option value="">Standaard voor dit product{std === undefined ? '' : std === 0 ? ' (vrijgesteld, CRKBO)' : ' (21%)'}</option>
          {(Object.keys(BTW_SOORTEN) as BtwSoort[]).map((s) => (
            <option key={s} value={s}>
              {BTW_SOORTEN[s].keuze}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}

function ProductVelden({ keuze: k, set, tabel }: { keuze: Keuze; set: (p: Partial<Keuze>) => void; tabel: Prijstabel }) {
  const p = prijzenVan(tabel, k.jaar, k.product)
  switch (k.product) {
    case 'ip-standaard':
    case 'ip-light':
    case 'ip-mee':
    case 'ip-onderwijs':
    case 'ip-solo':
      return <PakketVelden keuze={k} set={set} tabel={tabel} />

    case 'ip-vijf':
      return (
        <>
          <Keuzeknoppen
            label="Pakket (5 cliënten)"
            value={k.vijf}
            onChange={(v) => set({ vijf: v, ...(v === 'basis' ? {} : { instrumenten: [], modules: [] }) })}
            opties={[
              { v: 'enkel', t: 'Enkel (Beroepentest)' },
              { v: 'basis', t: 'Basis' },
              { v: 'compleet', t: 'Compleet' }
            ]}
          />
          {k.vijf === 'basis' && <Instrumenten keuze={k} set={set} uitleg="Kies 3 instrumenten, of 2 instrumenten en 1 module." />}
        </>
      )

    case 'ipi':
      return (
        <div className="grid-form">
          <label className="field">
            <span>Beroepentest plus</span>
            <select value={k.opties ?? 0} onChange={(e) => set({ opties: Number(e.target.value) })}>
              {Array.from({ length: 10 }, (_, i) => (
                <option key={i} value={i}>
                  {i === 0 ? 'geen opties' : `${i} ${i === 1 ? 'optie' : 'opties'}`}
                  {p?.soort === 'ipi' ? ` (${euroTekst(p.perOpties[i].centen)} per cliënt)` : ''}
                </option>
              ))}
            </select>
          </label>
          <Aantal label="Aantal cliënten" value={k.clienten} min={1} onChange={(n) => set({ clienten: n })} />
        </div>
      )

    case 'quest':
      return (
        <>
          <Aantal label="Aantal leerlingen" value={k.leerlingen} min={1} onChange={(n) => set({ leerlingen: n })} />
          <label className="check">
            <input
              type="checkbox"
              checked={!!k.metIpo}
              onChange={(e) => set({ metIpo: e.target.checked ? { jaar: k.jaar, product: 'ip-onderwijs', variant: 'bestaand', pakket: 'basis' } : undefined })}
            />
            Gecombineerd met Icares Professional Onderwijs (korting op het IPO-pakket)
          </label>
          {k.metIpo && (
            <div className="offerte-sub stack">
              <PakketVelden keuze={{ ...k.metIpo, jaar: k.jaar }} set={(patch) => set({ metIpo: { ...k.metIpo!, ...patch } })} tabel={tabel} />
            </div>
          )}
        </>
      )

    case 'skills-match': {
      const combi = k.bundel === 'combi' || k.bundel === 'combi-mini'
      return (
        <>
          <Keuzeknoppen
            label="Bundel"
            value={k.bundel}
            onChange={(v) => set({ bundel: v, ...(v === 'combi' || v === 'combi-mini' ? {} : { instrumenten: [], modules: [] }) })}
            opties={[
              { v: 'bundel', t: 'Bundel (100)' },
              { v: 'mini', t: 'Mini (20)' },
              { v: 'combi', t: 'Combi met Beroepentest (100)' },
              { v: 'combi-mini', t: 'Combi Mini (20)' }
            ]}
          />
          {combi && <Instrumenten keuze={k} set={set} uitleg="Optioneel: extra instrumenten en modules bij de Combi-bundel." />}
        </>
      )
    }

    case 'study':
      return (
        <div className="grid-form">
          <Keuzeknoppen
            label="Niveau"
            value={k.niveau}
            onChange={(v) => set({ niveau: v })}
            opties={[
              { v: 'MBO', t: 'MBO' },
              { v: 'HBO', t: 'HBO' },
              { v: 'WO', t: 'WO' }
            ]}
          />
          <Aantal label={`Gekoppelde opleidingen${p?.soort === 'study' && k.niveau ? ` (max. ${p.max[k.niveau]})` : ''}`} value={k.opleidingen} min={1} onChange={(n) => set({ opleidingen: n })} />
        </div>
      )

    case 'training':
      return (
        <>
          <Keuzeknoppen
            label="Training"
            value={k.training}
            onChange={(v) => set({ training: v })}
            opties={[
              { v: 'locatie', t: 'Incompany (op locatie)' },
              { v: 'icares', t: 'Bij Icares (per persoon)' }
            ]}
          />
          {k.training === 'icares' ? (
            <Aantal label="Aantal personen" value={k.personen} min={1} onChange={(n) => set({ personen: n })} />
          ) : (
            <Aantal label="Reiskilometers (heen en terug)" value={k.km} onChange={(n) => set({ km: n })} />
          )}
        </>
      )
  }
}

function PakketVelden({ keuze: k, set, tabel }: { keuze: Keuze; set: (p: Partial<Keuze>) => void; tabel: Prijstabel }) {
  const solo = k.product === 'ip-solo'
  const pp = pakketVan(tabel, k)
  const soloPrijzen = prijzenVan(tabel, k.jaar, 'ip-solo')
  const heeftGroot = solo ? true : !!pp?.groot
  const ipo = prijzenVan(tabel, k.jaar, 'ip-onderwijs')
  const geenNieuw = !(ipo?.soort === 'onderwijs' && ipo.varianten.nieuw)
  const basis = (k.pakket ?? 'basis') === 'basis'
  const uitleg =
    k.product === 'ip-onderwijs'
      ? 'In Basis zitten Beroepentest, CUBE8 en CAPAZ-Studie. Andere instrumenten en modules kosten extra.'
      : k.product === 'ip-mee'
        ? 'In Basis zitten Beroepentest, CUBE8 en CAPAZ-Studie óf CAPAZ-Werk. Andere instrumenten en modules kosten extra.'
        : 'In Basis zitten 3 instrumenten naar keuze, of 2 instrumenten en 1 module. Wat je meer kiest, kost extra.'
  return (
    <>
      {k.product === 'ip-onderwijs' && (
        <Keuzeknoppen
          label="Klant"
          value={k.variant ?? 'bestaand'}
          onChange={(v) => set({ variant: v })}
          opties={[
            { v: 'bestaand', t: 'Bestaande klant' },
            { v: 'nieuw', t: 'Nieuwe klant', uit: geenNieuw }
          ]}
        />
      )}
      {solo && (
        <Keuzeknoppen
          label="Aantal cliënten per jaar"
          value={k.staffel}
          onChange={(v) => set({ staffel: v })}
          opties={[
            { v: 12, t: '12', uit: soloPrijzen?.soort !== 'solo' },
            { v: 25, t: '25', uit: soloPrijzen?.soort !== 'solo' },
            { v: 50, t: '50', uit: soloPrijzen?.soort !== 'solo' }
          ]}
        />
      )}
      <Keuzeknoppen
        label="Pakket"
        value={k.pakket ?? 'basis'}
        onChange={(v) => set({ pakket: v })}
        opties={[
          { v: 'basis', t: 'Basis' },
          { v: 'groot', t: 'Groot (alle instrumenten en modules)', uit: !heeftGroot },
          { v: 'compleet', t: 'Compleet (ook Skills Match)' }
        ]}
      />
      {basis ? (
        <Instrumenten keuze={k} set={set} uitleg={uitleg} />
      ) : (
        <p className="muted small">Alle instrumenten en modules zitten in dit pakket.</p>
      )}
      {k.pakket !== 'compleet' && (
        <label className="check">
          <input type="checkbox" checked={!!k.skillsMatch} onChange={(e) => set({ skillsMatch: e.target.checked })} />
          Skills Match (Skillstest, Skillswiper en Skillsdashboard)
        </label>
      )}
      {!solo && (
        <div className="grid-form">
          <Aantal label={k.product === 'ip-light' ? 'Extra professionals (10 cliënten per stuk)' : 'Extra professionals (100 cliënten per stuk)'} value={k.extraProfessionals} onChange={(n) => set({ extraProfessionals: n })} />
          <Aantal
            label={`Extra verbruik: overschrijdingen van 100 cliënten${pp ? ` (${euroTekst((pp.extra100 ?? pp.extraProfessional).centen)} per keer)` : ''}`}
            value={k.extra100}
            onChange={(n) => set({ extra100: n })}
          />
          {k.product === 'ip-onderwijs' && <Aantal label="Extra beroepensets (andere taal/land)" value={k.beroepensets} onChange={(n) => set({ beroepensets: n })} />}
        </div>
      )}
    </>
  )
}

function Instrumenten({ keuze: k, set, uitleg }: { keuze: Keuze; set: (p: Partial<Keuze>) => void; uitleg: string }) {
  const toggle = (lijst: string[] | undefined, v: string): string[] => ((lijst ?? []).includes(v) ? (lijst ?? []).filter((x) => x !== v) : [...(lijst ?? []), v])
  return (
    <div className="field">
      <span>Instrumenten en modules</span>
      <p className="muted small offerte-uitleg">{uitleg}</p>
      <div className="offerte-checks">
        {INSTRUMENTEN.map((i) => (
          <label key={i} className="check">
            <input type="checkbox" checked={(k.instrumenten ?? []).includes(i)} onChange={() => set({ instrumenten: toggle(k.instrumenten, i) })} />
            {i}
          </label>
        ))}
        {IP_MODULES.map((m) => (
          <label key={m} className="check">
            <input type="checkbox" checked={(k.modules ?? []).includes(m)} onChange={() => set({ modules: toggle(k.modules, m) })} />
            {m} <span className="muted small">(module)</span>
          </label>
        ))}
      </div>
    </div>
  )
}

// ---------- overzicht ----------

function Overzicht({ uitkomst: u }: { uitkomst: Uitkomst }) {
  if (u.fout) return <div className="notice notice-warn">{u.fout}</div>
  return (
    <>
      <table className="table offerte-regels">
        <thead>
          <tr>
            <th>Omschrijving</th>
            <th className="right">Aantal</th>
            <th className="right">Prijs</th>
            <th className="right">Bedrag</th>
          </tr>
        </thead>
        <tbody>
          {u.regels.map((r, i) => (
            <tr key={i}>
              <td>
                {r.omschrijving}
                <div className="muted small">
                  {r.wefact ? `WeFact: ${r.wefact}` : 'geen WeFact-code'}
                  {r.btwSoort !== '21' ? ` · ${BTW_SOORTEN[r.btwSoort].kort}` : ''}
                </div>
              </td>
              <td className="right">{r.aantal}</td>
              <td className="right nowrap">{euroTekst(r.stukCenten)}</td>
              <td className="right nowrap">{euroTekst(r.bedragCenten)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="offerte-totaal">
        <div>
          <span>Subtotaal (excl. BTW)</span>
          <span>{euroTekst(u.subtotaal)}</span>
        </div>
        <div>
          <span>{[...new Set(u.regels.map((r) => BTW_SOORTEN[r.btwSoort].tekst))].join(' / ') || 'BTW'}</span>
          <span>{euroTekst(u.btwBedrag)}</span>
        </div>
        <div className="strong">
          <span>Totaal</span>
          <span>{euroTekst(u.totaal)}</span>
        </div>
      </div>
      {u.meldingen.map((m) => (
        <div key={m} className="notice notice-warn">
          <Icon name="star" /> {m}
        </div>
      ))}
    </>
  )
}
