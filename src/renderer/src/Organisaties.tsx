import { useCallback, useEffect, useMemo, useState } from 'react'
import { plusDagen, vandaagLokaal } from '../../shared/organisaties/periode'
import { PRODUCT_NAMEN, type OrgGroep, type OrgOverzicht, type OrgRegel, type Periode, type PeriodeKeuze, type Telling } from '../../shared/organisaties/types'
import { verandering } from '../../shared/organisaties/verbruik'
import { euroTekst } from '../../shared/prijzen/bereken'
import { api } from './api'
import { Empty, Icon } from './ui'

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

  function setOpen(id: number): void {
    void id // detailscherm volgt in de volgende stap
  }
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
