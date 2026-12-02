import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { PAKKET_KEUZES } from '../../shared/organisaties/instrumenten'
import { datumTekst, periodeNaam, periodeTekst, plusDagen, vandaagLokaal } from '../../shared/organisaties/periode'
import {
  ORG_PRODUCTEN,
  PAKKET_NAMEN,
  PRODUCT_NAMEN,
  type CorrectieInvoer,
  type InstrumentTelling,
  type OrgDetail,
  type OrgGroep,
  type OrgOverzicht,
  type OrgPakket,
  type OrgPersoon,
  type OrgProduct,
  type OrgRegel,
  type Periode,
  type PeriodeKeuze,
  type Telling
} from '../../shared/organisaties/types'
import { verandering } from '../../shared/organisaties/verbruik'
import { naarGroep, voorstelAfgenomen } from '../../shared/organisaties/voorstel'
import { STATUS_LABEL } from '../../shared/people'
import { euroTekst } from '../../shared/prijzen/bereken'
import { api, unwrap } from './api'
import { Empty, Icon, Modal, useAction } from './ui'

/** Zolang het scherm open staat, worden de cijfers zo vaak opnieuw opgehaald. */
const VERVERS_MS = 5 * 60 * 1000

const GROEPEN: { id: OrgGroep; label: string }[] = [
  { id: 'onderwijs', label: 'Onderwijs' },
  { id: 'professional', label: 'Professional' },
  { id: 'overig', label: 'Overig' }
]

// ---------- periodes in woorden (periodeNaam en periodeTekst staan in shared/organisaties/periode) ----------

/** "in 2026", "in aug 2025 – jul 2026" of "van 10-1-2026 t/m 19-1-2026". */
function inPeriode(p: Periode): string {
  const n = periodeNaam(p)
  return n.includes('t/m') ? `van ${n}` : `in ${n}`
}

/** "2026 (1-1-2026 t/m 31-12-2026)", "aug 2025 – jul 2026 (1-8-2025 t/m 31-7-2026)" of alleen de datums. */
function periodeVol(p: Periode): string {
  const n = periodeNaam(p)
  const t = periodeTekst(p)
  return n === t ? t : `${n} (${t})`
}

/** De dag waarop de professionals geteld zijn: de laatste dag van de periode, of vandaag als die nog niet voorbij is. */
function peildag(p: Periode): string {
  const vandaag = vandaagLokaal()
  const laatste = plusDagen(p.tot, -1)
  return laatste >= vandaag ? `${datumTekst(vandaag)} (vandaag)` : datumTekst(laatste)
}

// ---------- kleine onderdelen ----------

/** Stijging of daling; daaronder (op een eigen regel) waartegen vergeleken is. */
function Verschil({ t, tov }: { t: Telling; tov: string }) {
  const v = verandering(t)
  const op = v.soort === 'stijging'
  return (
    <span className="verschil">
      {v.soort === 'nieuw' && <span className="trend trend-op">nieuw</span>}
      {v.soort === 'gelijk' && <span className="trend">gelijk</span>}
      {(v.soort === 'stijging' || v.soort === 'daling') && (
        <span className={`trend ${op ? 'trend-op' : 'trend-af'}`} title={op ? 'Stijging' : 'Daling'}>
          {op ? '▲' : '▼'} {op ? '+' : ''}
          {v.verschil} ({v.procent}%)
        </span>
      )}
      <span className="tov muted small">t.o.v. {tov}</span>
    </span>
  )
}

/** Knop Vernieuwen met het tijdstip van de laatste keer ophalen. */
function Ververs({ laden, bijgewerkt, onVervers }: { laden: boolean; bijgewerkt: Date | null; onVervers: () => void }) {
  return (
    <div className="row-wrap">
      {bijgewerkt && (
        <span className="muted small" title="Ververst vanzelf elke 5 minuten">
          Bijgewerkt om {bijgewerkt.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}
        </span>
      )}
      <button className="btn" disabled={laden} onClick={onVervers}>
        {laden ? 'Laden…' : 'Vernieuwen'}
      </button>
    </div>
  )
}

function productTekst(r: OrgRegel): string {
  return r.product ? PRODUCT_NAMEN[r.product] : 'Nog indelen'
}

/** Waar het afgenomen aantal vandaan komt. */
function afgenomenUitleg(r: OrgRegel): string {
  if (r.afgenomenAangepast) return r.correctie ? `aangepast door ${r.correctie.door}` : 'aangepast'
  switch (r.product) {
    case 'ip-standaard':
    case 'ip-onderwijs':
    case 'ip-mee':
      return `voorstel: ${r.professionalsVandaag} professionals × 100`
    case 'ip-light':
      return `voorstel: ${r.professionalsVandaag} professionals × 10`
    case 'ip-vijf':
      return 'voorstel: IP Vijf is 5 cliënten'
    default:
      return ''
  }
}

/** Korte samenvatting van het extra verbruik voor in de lijst. */
function ExtraKort({ r }: { r: OrgRegel }) {
  const e = r.extra
  if (e.soort === 'bedrag' && e.teVeel > 0) return <span className="tag tag-warn nowrap">{`${e.teVeel} te veel → ${euroTekst(e.bedragCenten)}`}</span>
  if (e.soort === 'geen-prijs' && e.teVeel > 0) return <span className="tag tag-warn nowrap">{`${e.teVeel} te veel (geen prijs)`}</span>
  if (e.soort === 'bedrag' || e.soort === 'geen-prijs')
    return <span className="muted small nowrap">{e.afgenomen > e.clienten ? `nog ${e.afgenomen - e.clienten} over` : 'precies op'}</span>
  if (e.soort === 'geen-afgenomen') return <span className="muted small">afgenomen onbekend</span>
  return <span className="muted small">n.v.t.</span>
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
  const [ookIntern, setOokIntern] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const [bijgewerkt, setBijgewerkt] = useState<Date | null>(null)

  const laad = useCallback(async (k: PeriodeKeuze): Promise<void> => {
    setLaden(true)
    setFout('')
    const r = await api.orgOverzicht(k)
    setLaden(false)
    if (r.ok) {
      setData(r.value)
      setBijgewerkt(new Date())
    } else setFout(r.error)
  }, [])
  // Altijd actueel: bij openen, bij terugkomen uit het detailscherm en elke paar minuten opnieuw ophalen
  useEffect(() => {
    if (open !== null) return
    void laad(keuze)
    const t = setInterval(() => void laad(keuze), VERVERS_MS)
    return () => clearInterval(t)
  }, [laad, keuze, open])

  const zichtbaar = useMemo(
    () =>
      data
        ? data.regels.filter((r) => (ookInactief || !data.bron.heeftStatus || r.status === 'active') && (ookIntern || r.product !== 'intern'))
        : [],
    [data, ookInactief, ookIntern]
  )
  const gevonden = useMemo(() => {
    const q = zoek.trim().toLowerCase()
    return q ? zichtbaar.filter((r) => r.naam.toLowerCase().includes(q) || String(r.id) === q) : zichtbaar
  }, [zichtbaar, zoek])
  const aantal = (g: OrgGroep): number => gevonden.filter((r) => r.groep === g).length
  const tabjes = GROEPEN.filter((g) => g.id !== 'overig' || zichtbaar.some((r) => r.groep === 'overig'))
  const lijst = gevonden.filter((r) => r.groep === groep)
  const eigen = keuze.soort === 'eigen' ? lijst[0] : undefined

  if (open !== null) {
    return <OrgDetailScherm orgId={open} keuze={keuze} onTerug={() => setOpen(null)} />
  }

  return (
    <div className="page">
      <header className="pane-head">
        <h1>Organisaties</h1>
        <Ververs laden={laden} bijgewerkt={bijgewerkt} onVervers={() => void laad(keuze)} />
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
        <label className="check">
          <input type="checkbox" checked={ookIntern} onChange={(e) => setOokIntern(e.target.checked)} />
          Ook Icares en demo’s
        </label>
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
        <div className="card org-scroll">
          <table className="table org-tabel">
            <thead>
              <tr>
                <th>Organisatie</th>
                <th>Product</th>
                <th className="right">{eigen ? `Nieuwe cliënten ${periodeNaam(eigen.periode)}` : 'Nieuwe cliënten dit licentiejaar'}</th>
                <th className="right">{eigen ? periodeNaam(eigen.vorige) : 'Vorig licentiejaar'}</th>
                <th>Verschil</th>
                <th className="right" title="Afgenomen aantal cliënten volgens de licentie">
                  Mag gebruiken
                </th>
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
                      {keuze.soort === 'licentiejaar' && <> · licentiejaar {periodeNaam(r.periode)}</>}
                      {r.status && r.status !== 'active' && <> · {r.status}</>}
                    </div>
                  </td>
                  <td>
                    {productTekst(r)}
                    {r.pakket && <> · {PAKKET_NAMEN[r.pakket]}</>}{' '}
                    {r.productAangepast ? (
                      <span className="tag">aangepast</span>
                    ) : (
                      <span className="muted small" title="Automatisch bepaald. Klopt het niet? Open de organisatie en kies Aanpassen.">
                        voorstel
                      </span>
                    )}
                    <div>
                      <VerplaatsKnop r={r} klein onKlaar={() => void laad(keuze)} />
                    </div>
                  </td>
                  <td className="right strong">{r.clienten.nu}</td>
                  <td className="right">{r.clienten.vorig}</td>
                  <td>
                    <Verschil t={r.clienten} tov={periodeNaam(r.vorige)} />
                  </td>
                  <td className="right">{r.afgenomen ?? '—'}</td>
                  <td className="right">{r.professionals.nu}</td>
                  <td>
                    <ExtraKort r={r} />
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

/**
 * Licentiejaar of een eigen periode (van … tot en met …).
 * `standaard` = de datums die klaarstaan bij "Van … tot …" (bijv. het licentiejaar van de organisatie).
 */
function PeriodeKiezer({
  keuze,
  onChange,
  standaard,
  uitlegLicentiejaar = 'Per organisatie het huidige licentiejaar, vergeleken met het licentiejaar ervoor.'
}: {
  keuze: PeriodeKeuze
  onChange: (k: PeriodeKeuze) => void
  standaard?: Periode
  uitlegLicentiejaar?: string
}) {
  const vandaag = vandaagLokaal()
  const [eigen, setEigen] = useState(keuze.soort === 'eigen')
  const [van, setVan] = useState(keuze.soort === 'eigen' ? keuze.van : (standaard?.van ?? `${vandaag.slice(0, 4)}-01-01`))
  const [tot, setTot] = useState(keuze.soort === 'eigen' ? keuze.tot : standaard ? plusDagen(standaard.tot, -1) : vandaag)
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
        <button
          className={`chip ${eigen ? 'on' : ''}`}
          onClick={() => {
            // Begin bij de periode die je nu ziet
            if (!eigen && keuze.soort === 'licentiejaar' && standaard) {
              setVan(standaard.van)
              setTot(plusDagen(standaard.tot, -1))
            }
            setEigen(true)
          }}
        >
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
          ? uitlegLicentiejaar
          : `${periodeTekst({ van: keuze.van, tot: plusDagen(keuze.tot, 1) })}, vergeleken met een even lange periode ervoor.`}
      </span>
    </div>
  )
}

// ---------- detail ----------

function OrgDetailScherm({ orgId, keuze: lijstKeuze, onTerug }: { orgId: number; keuze: PeriodeKeuze; onTerug: () => void }) {
  // Eigen periodekeuze per organisatie; begint met wat in de lijst gekozen was
  const [keuze, setKeuze] = useState<PeriodeKeuze>(lijstKeuze)
  const [d, setD] = useState<OrgDetail | null>(null)
  const [fout, setFout] = useState('')
  const [laden, setLaden] = useState(false)
  const [bijgewerkt, setBijgewerkt] = useState<Date | null>(null)
  const [aanpassen, setAanpassen] = useState(false)

  const laad = useCallback(async (): Promise<void> => {
    setLaden(true)
    setFout('')
    const r = await api.orgDetail(orgId, keuze)
    setLaden(false)
    if (r.ok) {
      setD(r.value)
      setBijgewerkt(new Date())
    } else setFout(r.error)
  }, [orgId, keuze])
  useEffect(() => {
    void laad()
    const t = setInterval(() => void laad(), VERVERS_MS)
    return () => clearInterval(t)
  }, [laad])

  const r = d?.regel
  return (
    <div className="page">
      <div className="docs-nav row-between">
        <button className="btn btn-sm back-btn" onClick={onTerug}>
          <Icon name="back" />
          Terug naar de lijst
        </button>
        <Ververs laden={laden} bijgewerkt={bijgewerkt} onVervers={() => void laad()} />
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
            <div className="row-wrap">
              <VerplaatsKnop r={r} onKlaar={() => void laad()} />
              <button className="btn" onClick={() => setAanpassen(true)}>
                <Icon name="edit" />
                Aanpassen
              </button>
            </div>
          </header>
          <PeriodeKiezer
            keuze={keuze}
            onChange={setKeuze}
            standaard={r.periode}
            uitlegLicentiejaar="Het huidige licentiejaar van deze organisatie, vergeleken met het licentiejaar ervoor."
          />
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
            <div className="org-pakket">
              <span className="field-label">Pakket</span>
              <PakketTekst r={r} />
            </div>
            <div>
              <span className="field-label">Mag gebruiken (afgenomen)</span>
              <span>
                {r.afgenomen === null ? '—' : `${r.afgenomen} cliënten per licentiejaar`}{' '}
                <span className="muted small">{afgenomenUitleg(r)}</span>
              </span>
            </div>
            <div>
              <span className="field-label">{d.eigenPeriode ? 'Periode' : 'Licentiejaar'}</span>
              <span>
                {periodeVol(r.periode)} {!d.eigenPeriode && r.licentieStartAangepast && <span className="tag">aangepast</span>}
              </span>
            </div>
            <div>
              <span className="field-label">Vergeleken met</span>
              <span>{periodeVol(r.vorige)}</span>
            </div>
          </div>

          <div className="org-tegels">
            <Tegel titel={`Nieuwe cliënten ${inPeriode(r.periode)}`} getal={r.clienten.nu} onder={<Verschil t={r.clienten} tov={periodeNaam(r.vorige)} />} />
            <Tegel titel={`Professionals op ${peildag(r.periode)}`} getal={r.professionals.nu} onder={<Verschil t={r.professionals} tov={peildag(r.vorige)} />} />
            <Tegel titel={`Professionals op ${peildag(r.vorige)}`} getal={r.professionals.vorig} />
            <Tegel titel={`Nieuwe cliënten ${inPeriode(r.vorige)}`} getal={r.clienten.vorig} />
          </div>

          <ExtraBlok r={r} />

          <h2 className="section-title">Instrumenten</h2>
          {d.buitenPakket.length > 0 && (
            <div className="notice notice-warn">
              Gebruikt {inPeriode(r.periode)}, maar niet in het pakket:{' '}
              <strong>{d.buitenPakket.map((b) => `${b.naam} (${b.keer}×)`).join(', ')}</strong>. Klopt het pakket, dan is dit mogelijk extra te
              factureren.
            </div>
          )}
          <Instrumenten lijst={d.instrumenten} nu={r.periode} vorig={r.vorige} />

          <Mensen lijst={d.mensen} />

          <p className="muted small">
            Cliënten zijn nieuwe cliëntaccounts die in Icares Professional zijn aangemaakt. Accounts die helemaal uit de database zijn gewist,
            tellen niet mee. Professionals is het aantal professionalaccounts op de genoemde dag.
          </p>
          {aanpassen && (
            <Aanpassen
              regel={r}
              onClose={() => setAanpassen(false)}
              onOpgeslagen={() => {
                setAanpassen(false)
                void laad()
              }}
            />
          )}
        </>
      )}
    </div>
  )
}

/** Knop om een organisatie naar de andere groep te verplaatsen: van Onderwijs naar Professional en andersom. */
function VerplaatsKnop({ r, onKlaar, klein }: { r: OrgRegel; onKlaar: () => void; klein?: boolean }) {
  const act = useAction()
  const [bezig, setBezig] = useState(false)
  if (r.groep !== 'onderwijs' && r.groep !== 'professional') return null
  const doel = r.groep === 'onderwijs' ? 'professional' : 'onderwijs'
  const naam = doel === 'onderwijs' ? 'Onderwijs' : 'Professional'
  const klik = async (e: { stopPropagation: () => void }): Promise<void> => {
    e.stopPropagation() // niet ook de organisatie openen
    setBezig(true)
    const ok = await act(
      () => unwrap(api.orgAanpassen(r.id, naarGroep(r.correctie, r.voorstel.product, doel), r.correctie?.op ?? null)).then(() => true),
      `${r.naam} staat nu bij ${naam}.`
    )
    setBezig(false)
    if (ok) onKlaar()
  }
  return (
    <button className={klein ? 'link-btn org-verplaats' : 'btn'} disabled={bezig} onClick={(e) => void klik(e)} title={`Verplaats ${r.naam} naar ${naam}`}>
      Naar {naam}
    </button>
  )
}

/** Pakket met de instrumenten en modules die erin zitten. */
function PakketTekst({ r }: { r: OrgRegel }) {
  if (!r.pakket) return <span className="muted">nog niet ingevuld (kies Aanpassen)</span>
  const naam = PAKKET_NAMEN[r.pakket]
  if (r.pakket === 'groot') return <span>{naam}: alle instrumenten en modules</span>
  if (r.pakket === 'compleet') return <span>{naam}: alle instrumenten en modules, en Skills Match</span>
  const lijst = r.inPakket ?? []
  return (
    <span>
      {naam}: {lijst.length ? lijst.join(', ') : <span className="muted">geen instrumenten aangevinkt</span>}
      <span className="muted small"> (Beroepentest zit er altijd in)</span>
    </span>
  )
}

/** Organisatiemanagers en professionals van de organisatie; standaard alleen de actieve. */
function Mensen({ lijst }: { lijst: OrgPersoon[] }) {
  const [ookNietActief, setOokNietActief] = useState(false)
  const groepen: { rol: OrgPersoon['rol']; titel: string }[] = [
    { rol: 'organization manager', titel: 'Organisatiemanagers' },
    { rol: 'professional', titel: 'Professionals' }
  ]
  return (
    <section aria-label="Mensen">
      <div className="row-between section-title">
        <h2>Organisatiemanagers en professionals</h2>
        <label className="check">
          <input type="checkbox" checked={ookNietActief} onChange={(e) => setOokNietActief(e.target.checked)} />
          Ook niet-actieve
        </label>
      </div>
      {groepen.map((g) => {
        const alle = lijst.filter((m) => m.rol === g.rol)
        const actief = alle.filter((m) => m.status === 'active')
        const tonen = ookNietActief ? alle : actief
        return (
          <div key={g.rol} className="org-mensen">
            <h3>
              {g.titel} <span className="muted small">({actief.length} actief{alle.length > actief.length ? `, ${alle.length - actief.length} niet actief` : ''})</span>
            </h3>
            {tonen.length === 0 ? (
              <p className="muted small">{alle.length ? 'Geen actieve; zet het vinkje aan om de rest te zien.' : 'Geen.'}</p>
            ) : (
              <div className="card org-scroll">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Naam</th>
                      <th>E-mail</th>
                      <th>Status</th>
                      <th className="right">Cliënten</th>
                      <th>Aangemaakt</th>
                      <th>Laatst ingelogd</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tonen.map((m) => (
                      <tr key={m.id}>
                        <td className="strong">{m.naam}</td>
                        <td>{m.email}</td>
                        <td>
                          <span className={`pill ${m.status === 'active' ? 'pill-ok' : ''}`}>{STATUS_LABEL[m.status] ?? m.status}</span>
                        </td>
                        <td className="right">{m.clienten}</td>
                        <td>{m.aangemaakt ? datumTekst(m.aangemaakt) : '—'}</td>
                        <td>{m.laatstIngelogd ? datumTekst(m.laatstIngelogd) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )
      })}
    </section>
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

/** Het extra verbruik als stapsgewijze berekening. */
function ExtraBlok({ r }: { r: OrgRegel }) {
  const e = r.extra
  const product = r.product ? PRODUCT_NAMEN[r.product] : ''
  const teVeel = (e.soort === 'bedrag' || e.soort === 'geen-prijs') && e.teVeel > 0
  return (
    <section className={`card stack org-extra ${teVeel ? 'te-veel' : ''}`} aria-label="Extra verbruik">
      <h2>Extra verbruik {inPeriode(r.periode)}</h2>

      {(e.soort === 'bedrag' || e.soort === 'geen-prijs') && !teVeel && (
        <p className="ok-text">
          Geen extra verbruik: {e.clienten} van de {e.afgenomen} cliënten gebruikt
          {e.afgenomen > e.clienten ? ` (nog ${e.afgenomen - e.clienten} over).` : ' (precies het afgenomen aantal).'}
        </p>
      )}

      {(e.soort === 'bedrag' || e.soort === 'geen-prijs') && teVeel && (
        <table className="org-som">
          <tbody>
            <tr>
              <td>Nieuwe cliënten {inPeriode(r.periode)}</td>
              <td className="right">{e.clienten}</td>
            </tr>
            <tr>
              <td>
                Mag gebruiken (afgenomen) <span className="muted small">{afgenomenUitleg(r)}</span>
              </td>
              <td className="right">− {e.afgenomen}</td>
            </tr>
            <tr className="tussen">
              <td>Boven het afgenomen aantal</td>
              <td className="right">{e.teVeel} cliënten te veel</td>
            </tr>
            {e.soort === 'bedrag' && (
              <>
                <tr>
                  <td>Blokken van 100 extra cliënten (elke begonnen 100 telt)</td>
                  <td className="right">
                    {e.keer} × {euroTekst(e.prijsCenten)}
                  </td>
                </tr>
                <tr className="totaal">
                  <td>Extra te factureren</td>
                  <td className="right">
                    {euroTekst(e.bedragCenten)} <span className="muted small">excl. btw</span>
                  </td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      )}

      {e.soort === 'bedrag' && (
        <span className="muted small">
          {product}: {euroTekst(e.prijsCenten)} per begonnen 100 cliënten boven het afgenomen aantal ({e.prijsUitleg}). 1 t/m 100 te veel = 1 blok, 101
          t/m 200 te veel = 2 blokken, enzovoort.
        </span>
      )}
      {e.soort === 'geen-prijs' && teVeel && (
        <span className="muted small">Voor {product} staat geen prijs voor extra verbruik in de prijstabel. Reken dit zelf af.</span>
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

function Instrumenten({ lijst, nu, vorig }: { lijst: InstrumentTelling[]; nu: Periode; vorig: Periode }) {
  if (lijst.length === 0) return <Empty>Geen afnames {inPeriode(nu)} en {inPeriode(vorig)}.</Empty>
  const groepen = [
    { titel: 'Begeleidingsinstrumenten', rijen: lijst.filter((i) => i.begeleiding) },
    { titel: 'Overig', rijen: lijst.filter((i) => !i.begeleiding) }
  ].filter((g) => g.rijen.length)
  return (
    <div className="card org-scroll">
      <table className="table org-instrumenten">
        <thead>
          <tr>
            <th rowSpan={2}>Instrument</th>
            <th colSpan={2} className="groep">
              Aantal keer gestart
            </th>
            <th colSpan={2} className="groep">
              Aantal keer afgerond
            </th>
          </tr>
          <tr>
            <th className="right">{periodeNaam(nu)}</th>
            <th className="right">{periodeNaam(vorig)}</th>
            <th className="right">{periodeNaam(nu)}</th>
            <th className="right">{periodeNaam(vorig)}</th>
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
  const c = regel.correctie
  // '' = voorstel gebruiken
  const [product, setProduct] = useState<OrgProduct | ''>(c?.product ?? '')
  const [aantal, setAantal] = useState(typeof c?.afgenomen === 'number' ? String(c.afgenomen) : '')
  const [pakket, setPakket] = useState<OrgPakket | ''>(c?.pakket ?? '')
  const [gekozen, setGekozen] = useState<string[]>(c?.instrumenten ?? [])
  const [start, setStart] = useState(c?.licentieStart ?? '')
  const [bezig, setBezig] = useState(false)
  const act = useAction()
  const geldend = product || regel.voorstel.product
  const voorstel = voorstelAfgenomen(geldend, regel.professionalsVandaag)
  const vorigeOp = c?.op ?? null
  const ongeldig = aantal.trim() !== '' && !/^\d+$/.test(aantal.trim())
  const wissel = (x: string): void => setGekozen((l) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x]))

  const opslaan = async (correctie: CorrectieInvoer | null, melding: string): Promise<void> => {
    setBezig(true)
    const ok = await act(() => unwrap(api.orgAanpassen(regel.id, correctie, vorigeOp)).then(() => true), melding)
    setBezig(false)
    if (ok) onOpgeslagen()
  }

  return (
    <Modal title={`${regel.naam} aanpassen`} onClose={onClose} wide>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (ongeldig) return
          const invoer: CorrectieInvoer = {
            ...(product ? { product } : {}),
            ...(aantal.trim() ? { afgenomen: Number(aantal.trim()) } : {}),
            ...(pakket ? { pakket } : {}),
            ...(pakket === 'basis' && gekozen.length ? { instrumenten: gekozen } : {}),
            ...(start ? { licentieStart: start } : {})
          }
          void opslaan(Object.keys(invoer).length ? invoer : null, 'Opgeslagen.')
        }}
      >
        <label className="field">
          <span>Product</span>
          <select value={product} onChange={(e) => setProduct(e.target.value as OrgProduct | '')}>
            <option value="">Voorstel: {regel.voorstel.product ? PRODUCT_NAMEN[regel.voorstel.product] : 'Nog indelen'}</option>
            {ORG_PRODUCTEN.map((p) => (
              <option key={p} value={p}>
                {PRODUCT_NAMEN[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Pakket</span>
          <select value={pakket} onChange={(e) => setPakket(e.target.value as OrgPakket | '')}>
            <option value="">Nog niet ingevuld</option>
            {(Object.keys(PAKKET_NAMEN) as OrgPakket[]).map((p) => (
              <option key={p} value={p}>
                {PAKKET_NAMEN[p]}
                {p === 'groot' ? ' (alle instrumenten en modules)' : p === 'compleet' ? ' (alles, ook Skills Match)' : ''}
              </option>
            ))}
          </select>
        </label>
        {pakket === 'basis' && (
          <fieldset className="org-keuzes">
            <legend>Instrumenten en modules in het pakket</legend>
            {PAKKET_KEUZES.map((x) => (
              <label key={x} className="check">
                <input type="checkbox" checked={gekozen.includes(x)} onChange={() => wissel(x)} />
                {x}
              </label>
            ))}
            <span className="muted small">De Beroepentest zit altijd in het pakket.</span>
          </fieldset>
        )}
        <label className="field">
          <span>Mag gebruiken (afgenomen aantal cliënten)</span>
          <input
            inputMode="numeric"
            value={aantal}
            onChange={(e) => setAantal(e.target.value)}
            placeholder={voorstel === null ? 'Geen voorstel' : `Voorstel: ${voorstel}`}
          />
        </label>
        <span className="muted small">Zoals in de licentie staat. Leeg = voorstel. Solo: 12, 25 of 50.</span>
        <label className="field">
          <span>Licentiejaar begint op</span>
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <span className="muted small">
          Leeg = zoals in het platform (
          {regel.licentieStartPlatform ? `${datumTekst(regel.licentieStartPlatform)}` : 'geen datum; dan geldt het kalenderjaar'}).
        </span>
        {ongeldig && <em className="form-error">Vul een heel getal in (0 of meer).</em>}
        <p className="muted small">
          Voorstel: {regel.voorstel.product ? PRODUCT_NAMEN[regel.voorstel.product] : 'Nog indelen'}
          {voorstel !== null && `, ${voorstel} cliënten (${regel.professionalsVandaag} professionals)`}.
          <br />
          {c ? `Laatst aangepast door ${c.door} op ${new Date(c.op).toLocaleString('nl-NL')}.` : 'Nog niet aangepast.'}
        </p>
        <div className="row-end">
          <button type="button" className="btn" onClick={onClose}>
            Annuleren
          </button>
          {c && (
            <button type="button" className="btn" disabled={bezig} onClick={() => void opslaan(null, 'Alles staat weer op het voorstel.')}>
              Alles terug naar voorstel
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
