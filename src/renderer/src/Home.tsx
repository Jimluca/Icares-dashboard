// Homescreen: welkom, jouw taken uit CRM Icares, de taken uit de support-mail en je eigen to-do-lijst.
import { useCallback, useEffect, useState } from 'react'
import { dayOf, HR_REPEAT_LABEL, HR_STAFF, type HrHome, type HrTask, type HrTodo } from '../../shared/highrise'
import type { MailVerzoek } from '../../shared/mail'
import { api, unwrap } from './api'
import { Empty, Icon, useAction } from './ui'

/** Na een wijziging op het homescreen: ook het getal in het menu bijwerken */
export const HOME_GEWIJZIGD = 'icares:home-gewijzigd'
/** Zo vaak kijkt het homescreen of er iets nieuws is (taken van collega's komen via de SharePoint-map) */
const VERVERS_MS = 20_000

function datum(iso?: string, tijd = false): string {
  if (!iso) return ''
  const d = new Date(iso.length === 10 ? `${iso}T00:00` : iso)
  if (Number.isNaN(d.getTime())) return iso
  const dag = d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })
  return tijd ? `${dag}, ${d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}` : dag
}

/** Het overzicht ophalen, en opnieuw bij nieuwe taken (eigen, van collega's of uit de support-mail) */
export function useHome(): { home: HrHome | null; error: string; reload: () => void } {
  const [home, setHome] = useState<HrHome | null>(null)
  const [error, setError] = useState('')
  const reload = useCallback(
    () =>
      void api.homeOverview().then((r) => {
        if (r.ok) {
          setHome(r.value)
          setError('')
        } else setError(r.error)
      }),
    []
  )
  useEffect(() => {
    reload()
    const t = setInterval(reload, VERVERS_MS)
    const offHome = api.onHome(reload)
    const offCrm = api.onHighriseUpdated(() => reload())
    window.addEventListener(HOME_GEWIJZIGD, reload)
    return () => {
      clearInterval(t)
      offHome()
      offCrm()
      window.removeEventListener(HOME_GEWIJZIGD, reload)
    }
  }, [reload])
  return { home, error, reload }
}

const gewijzigd = (): void => void window.dispatchEvent(new Event(HOME_GEWIJZIGD))

export function Home({ openMail, openCrm }: { openMail: (v: MailVerzoek) => void; openCrm: () => void }) {
  const { home, error } = useHome()
  const vandaag = new Date().toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })
  return (
    <div className="page home">
      <header className="pane-head home-head">
        <div>
          <h1>Welkom{home?.firstName ? `, ${home.firstName}` : ''}</h1>
          <p className="muted home-date">{vandaag}</p>
        </div>
      </header>
      {error && <div className="notice notice-danger">{error}</div>}
      {home?.note && <div className="notice notice-warn">{home.note}</div>}
      {!home && !error && <p className="muted">Laden…</p>}
      {home && (
        <div className="home-grid">
          <MijnTaken home={home} openCrm={openCrm} />
          <SupportTaken home={home} openMail={openMail} />
          <Todo home={home} />
        </div>
      )}
    </div>
  )
}

function MijnTaken({ home, openCrm }: { home: HrHome; openCrm: () => void }) {
  const act = useAction()
  const klaar = async (t: HrTask): Promise<void> => {
    const r = await act(() => unwrap(api.highriseUpdateTask(t.id, { done: true })), t.repeat ? 'Klaar. Hij komt terug op de volgende datum.' : 'Klaar.')
    if (r !== undefined) gewijzigd()
  }
  const late = dayOf(new Date())
  return (
    <section className="card home-card" aria-label="Mijn taken">
      <h2>
        Mijn taken {home.mine.length > 0 && <span className="home-count">{home.mine.length}</span>}
      </h2>
      {!home.staff && <WieBenJij />}
      {home.mine.length ? (
        <ul className="home-list">
          {home.mine.map((t) => {
            const nieuw = home.fresh.includes(t.id)
            return (
              <li key={t.id} className={`home-task ${nieuw ? 'home-new' : ''}`}>
                <div className="home-task-main">
                  <span className="home-task-text">
                    {nieuw && (
                      <span className="home-dot" title="Aan jou gegeven; weg als je op Klaar klikt">
                        nieuw
                      </span>
                    )}
                    {t.text}
                  </span>
                  <span className="home-meta">
                    {t.companyName && (
                      <button className="link-btn" onClick={openCrm} title="Open CRM Icares">
                        {t.companyName}
                      </button>
                    )}
                    {t.due && <span className={t.due < late ? 'hr-late' : ''}>{t.due < late ? `te laat: ${datum(t.due)}` : datum(t.due)}</span>}
                    {t.repeat && <span className="hr-repeat">↻ {HR_REPEAT_LABEL[t.repeat]}</span>}
                    {nieuw && t.assignedBy && <span>van {t.assignedBy.split(' ')[0]}</span>}
                  </span>
                </div>
                <button className="btn btn-sm btn-primary" onClick={() => void klaar(t)}>
                  Klaar
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <Empty>Geen open taken voor jou.</Empty>
      )}
    </section>
  )
}

/** Als je naam in het dashboard niet in de takenlijst staat: één keer kiezen wie je bent */
function WieBenJij() {
  const act = useAction()
  return (
    <div className="notice notice-warn home-wie">
      <span>Wie ben jij in de takenlijst? Dan staan de taken voor jou hier.</span>
      <select
        defaultValue=""
        aria-label="Wie ben jij in de takenlijst"
        onChange={(e) => void act(() => unwrap(api.homeNaam(e.target.value)), `Je taken staan nu op naam van ${e.target.value}.`).then(gewijzigd)}
      >
        <option value="" disabled>
          Kies…
        </option>
        {HR_STAFF.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
    </div>
  )
}

function SupportTaken({ home, openMail }: { home: HrHome; openMail: (v: MailVerzoek) => void }) {
  const act = useAction()
  const zet = async (t: HrTask, assignee: string): Promise<void> => {
    const r = await act(() => unwrap(api.highriseUpdateTask(t.id, { assignee })), assignee ? `Voor ${assignee}.` : 'Weer niet verdeeld.')
    if (r !== undefined) gewijzigd()
  }
  const klaar = async (t: HrTask): Promise<void> => {
    const r = await act(() => unwrap(api.highriseUpdateTask(t.id, { done: true })), 'Klaar.')
    if (r !== undefined) gewijzigd()
  }
  return (
    <section className="card home-card" aria-label="Support-mail">
      <h2>
        Support-mail {home.support.length > 0 && <span className="home-count">{home.support.length}</span>}
      </h2>
      <p className="muted small">Elke nieuwe mail op support@ wordt hier een taak. Verdeel hem, of pak hem zelf op.</p>
      {home.support.length ? (
        <ul className="home-list">
          {home.support.map((t) => (
            <li key={t.id} className="home-task home-support">
              <div className="home-task-main">
                <span className="home-task-text">{t.source?.subject || t.text}</span>
                <span className="home-meta">
                  <span>van {t.source?.from}</span>
                  {t.source?.date && <span>{datum(t.source.date, true)}</span>}
                  <button className="link-btn" onClick={() => t.source && openMail({ adres: t.source.mailbox, uid: t.source.uid, nr: Date.now() })}>
                    Mail openen
                  </button>
                </span>
              </div>
              <div className="home-actions">
                <select value={t.assignee} onChange={(e) => void zet(t, e.target.value)} aria-label={`Voor wie: ${t.source?.subject ?? t.text}`}>
                  <option value="">Nog niemand</option>
                  {HR_STAFF.map((s) => (
                    <option key={s} value={s}>
                      {s === home.staff ? `${s} (ik)` : s}
                    </option>
                  ))}
                </select>
                {home.staff && t.assignee !== home.staff && (
                  <button className="btn btn-sm" onClick={() => void zet(t, home.staff!)}>
                    Ik pak hem op
                  </button>
                )}
                <button className="btn btn-sm btn-primary" onClick={() => void klaar(t)}>
                  Klaar
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Geen open support-mails.</Empty>
      )}
    </section>
  )
}

/** "2026-12-09" + n dagen */
function plusDagen(dag: string, n: number): string {
  const d = new Date(`${dag}T12:00`)
  d.setDate(d.getDate() + n)
  return dayOf(d)
}

function dagNaam(dag: string): string {
  const vandaag = dayOf(new Date())
  if (dag === vandaag) return 'Vandaag'
  if (dag === plusDagen(vandaag, 1)) return 'Morgen'
  if (dag === plusDagen(vandaag, -1)) return 'Gisteren'
  return new Date(`${dag}T12:00`).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })
}

/** Je eigen to-do-lijst, per dag. Klik op een punt om hem door te strepen (nog eens klikken = terug). */
function Todo({ home }: { home: HrHome }) {
  const act = useAction()
  const vandaag = dayOf(new Date())
  const [dag, setDag] = useState(vandaag)
  const [tekst, setTekst] = useState('')
  const [bezig, setBezig] = useState(false)
  // Doorstrepen meteen laten zien, niet pas na het bewaren
  const [klaar, setKlaar] = useState<Record<string, boolean>>({})
  useEffect(() => setKlaar({}), [home])
  const voegToe = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!tekst.trim()) return
    setBezig(true)
    const r = await act(() => unwrap(api.todoAdd(tekst, dag)))
    setBezig(false)
    if (r === undefined) return
    setTekst('')
    gewijzigd()
  }
  const doe = async (fn: () => Promise<unknown>): Promise<void> => {
    if ((await act(fn)) !== undefined) gewijzigd()
  }
  const isKlaar = (t: HrTodo): boolean => klaar[t.id] ?? !!t.doneAt
  const wissel = (t: HrTodo): void => {
    const aan = !isKlaar(t)
    setKlaar((k) => ({ ...k, [t.id]: aan }))
    void doe(() => unwrap(api.todoUpdate(t.id, { done: aan })))
  }
  const vanDag = home.todos.filter((t) => t.day === dag)
  // Op vandaag ook wat er van eerdere dagen nog open staat
  const eerder = dag === vandaag ? home.todos.filter((t) => t.day < vandaag && !t.doneAt) : []
  const af = vanDag.filter((t) => isKlaar(t))
  const rij = (t: HrTodo, metDag = false) => (
    <li key={t.id} className={`home-todo ${isKlaar(t) ? 'done' : ''}`}>
      <button className="home-todo-tekst" onClick={() => wissel(t)} aria-pressed={isKlaar(t)} title={isKlaar(t) ? 'Klik om terug te zetten' : 'Klik om door te strepen'}>
        {t.text}
        {metDag && <span className="muted small"> · {dagNaam(t.day)}</span>}
      </button>
      <button className="icon-btn" onClick={() => void doe(() => unwrap(api.todoDelete(t.id)))} aria-label={`Verwijderen: ${t.text}`} title="Verwijderen">
        <Icon name="trash" />
      </button>
    </li>
  )
  return (
    <section className="card home-card" aria-label="Mijn to-do">
      <h2>Mijn to-do</h2>
      <div className="home-dag" aria-label="Dag">
        <button className="icon-btn" onClick={() => setDag(plusDagen(dag, -1))} aria-label="Vorige dag" title="Vorige dag">
          ‹
        </button>
        <span className="home-dag-naam">{dagNaam(dag)}</span>
        <button className="icon-btn" onClick={() => setDag(plusDagen(dag, 1))} aria-label="Volgende dag" title="Volgende dag">
          ›
        </button>
        <input type="date" value={dag} onChange={(e) => e.target.value && setDag(e.target.value)} aria-label="Kies een dag" />
        {dag !== vandaag && (
          <button className="link-btn small" onClick={() => setDag(vandaag)}>
            Vandaag
          </button>
        )}
      </div>
      <form className="home-todo-form" onSubmit={(e) => void voegToe(e)}>
        <input value={tekst} onChange={(e) => setTekst(e.target.value)} placeholder={`To-do voor ${dagNaam(dag).toLowerCase()}…`} aria-label="Nieuw punt op je to-do-lijst" maxLength={300} />
        <button className="btn btn-primary btn-sm" disabled={bezig || !tekst.trim()}>
          Toevoegen
        </button>
      </form>
      {vanDag.length ? <ul className="home-list home-todos">{vanDag.map((t) => rij(t))}</ul> : <Empty>Niets voor {dagNaam(dag).toLowerCase()}.</Empty>}
      {eerder.length > 0 && (
        <>
          <div className="home-sub">Nog open van eerder</div>
          <ul className="home-list home-todos">{eerder.map((t) => rij(t, true))}</ul>
        </>
      )}
      {af.length > 1 && (
        <button className="link-btn small" onClick={() => void doe(async () => Promise.all(af.map((t) => unwrap(api.todoDelete(t.id)))))}>
          Doorgestreepte opruimen ({af.length})
        </button>
      )}
      <p className="muted small">Alleen jij ziet je to-do-lijst.</p>
    </section>
  )
}

/** Menu-item Home met het aantal taken dat iemand anders aan jou gaf (weg als je op Klaar klikt) */
export function HomeNavKnop({ actief, onClick }: { actief: boolean; onClick: () => void }) {
  const { home } = useHome()
  const n = home?.badge ?? 0
  return (
    <button className={`nav-item ${actief ? 'active' : ''}`} onClick={onClick}>
      <Icon name="star" />
      Home
      {n > 0 && (
        <span className="nav-teller" title={`${n} ${n === 1 ? 'taak' : 'taken'} aan jou gegeven`} aria-label={`${n} nieuwe ${n === 1 ? 'taak' : 'taken'}`}>
          {n}
        </span>
      )}
    </button>
  )
}
