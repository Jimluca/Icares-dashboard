import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  HR_LIVE_MINUTES,
  HR_STAFF,
  staffName,
  type HrActivity,
  type HrActivityKind,
  type HrContact,
  type HrDetail,
  type HrFeed,
  type HrField,
  type HrKind,
  type HrListItem,
  type HrLive,
  type HrProgress,
  type HrQuery,
  type HrSearchResult,
  type HrStatus,
  type HrTask,
  type HrTaskPatch
} from '../../shared/highrise'
import { api, unwrap } from './api'
import { Mailbox } from './Mailbox'
import { Confirm, Empty, Icon, useAction, useToast } from './ui'

const nf = (n: number): string => n.toLocaleString('nl-NL')

/** "2015-06-01T10:51" -> "1 juni 2015, 10:51" */
function fmtDate(iso: string | undefined, time = false): string {
  if (!iso) return ''
  const d = new Date(iso.length === 10 ? `${iso}T00:00` : iso)
  if (Number.isNaN(d.getTime())) return iso
  const day = d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })
  return time && iso.length > 10 ? `${day}, ${d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}` : day
}

/** Vandaag als "2026-12-08" (lokale tijd) */
function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const initials = (name: string): string =>
  name
    .replace(/[^\p{L}\s-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase())
    .filter((c, i, all) => i === 0 || i === all.length - 1)
    .join('') || '•'

function Avatar({ kind, name, large }: { kind: HrKind; name: string; large?: boolean }) {
  return (
    <span className={`avatar hr-avatar hr-avatar-${kind} ${large ? 'avatar-lg' : ''}`} aria-hidden="true">
      {kind === 'company' ? <Icon name="building" /> : kind === 'person' ? initials(name) : <Icon name="doc" />}
    </span>
  )
}

const KIND_LABEL: Record<HrKind, string> = { company: 'Organisatie', person: 'Persoon', deal: 'Deal', case: 'Case' }
const ACT_LABEL: Record<HrActivityKind, string> = { note: 'Notitie', email: 'E-mail', task: 'Taak', comment: 'Reactie' }

/**
 * Highrise: organisaties, personen en notities uit de export van Highrise, plus nieuwe notities en taken.
 * Het dashboard haalt de export zelf uit de SharePoint-map "01 Marketing - Sales - Klanten" en zet hem klaar, op elke pc.
 */
export function Highrise() {
  const [status, setStatus] = useState<HrStatus | null>(null)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<HrProgress | null>(null)
  const [searching, setSearching] = useState(false)
  // Telt op als er via de Highrise-API iets binnenkwam: dan verversen de lijsten en de open pagina
  const [rev, setRev] = useState(0)

  const load = useCallback(async (rescan = false): Promise<void> => {
    const r = await api.highriseStatus(rescan)
    if (r.ok) {
      setStatus(r.value)
      setProgress(r.value.preparing ?? null)
      setError('')
    } else setError(r.error)
  }, [])

  useEffect(() => {
    void load()
    const offProgress = api.onHighriseProgress((p) => {
      if (p.stage === 'Klaar') void load()
      else setProgress(p)
    })
    const offUpdated = api.onHighriseUpdated((changed) => {
      if (changed) setRev((r) => r + 1)
      void load()
    })
    return () => {
      offProgress()
      offUpdated()
    }
  }, [load])

  const rescan = async (): Promise<void> => {
    setSearching(true)
    await load(true)
    setSearching(false)
  }

  if (!status && !error) return <div className="page muted">Highrise laden…</div>
  if (status?.imported && !progress) return <HrApp status={status} error={error} rev={rev} onStatus={setStatus} />
  return (
    <div className="page">
      <header className="pane-head">
        <h1>Highrise</h1>
      </header>
      {progress ? <PreparingCard progress={progress} /> : <NotFoundCard status={status} error={error} searching={searching} onRescan={() => void rescan()} />}
    </div>
  )
}

function PreparingCard({ progress }: { progress: HrProgress }) {
  return (
    <div className="card stack hr-import">
      <p className="lead">Highrise wordt klaargezet…</p>
      <p className="muted small">
        Dit gebeurt alleen de eerste keer op deze pc en als er een nieuwe export in de SharePoint-map staat. Dat duurt hooguit een halve minuut; daarna staat alles
        hier meteen open.
      </p>
      <div className="stack hr-progress" role="status">
        <span>
          {progress.stage}
          {progress.total > 1 ? ` (${nf(progress.done)} van ${nf(progress.total)})` : '…'}
        </span>
        <progress value={progress.done} max={Math.max(1, progress.total)} />
      </div>
    </div>
  )
}

function NotFoundCard({ status, error, searching, onRescan }: { status: HrStatus | null; error: string; searching: boolean; onRescan: () => void }) {
  const failed = status?.error
  return (
    <div className="card stack hr-import">
      <p className="lead">{failed ? 'De Highrise-export is gevonden, maar kon niet klaargezet worden.' : 'De Highrise-export is niet gevonden.'}</p>
      <p>
        Het dashboard haalt Highrise uit de SharePoint-map <strong>01 Marketing - Sales - Klanten</strong> (bibliotheek Personeel). Zorg dat die map met OneDrive
        gesynchroniseerd is en dat <code>contacts.csv</code> en de zip (<code>highrise-export-….zip</code>) erin staan. Daarna staat Highrise hier altijd open.
      </p>
      <p className="muted small">Staat de map op deze pc ergens anders? Stel hem in bij Deze pc, onder "Map sales".</p>
      {!!status?.searched?.length && (
        <details className="small">
          <summary>Waar is gezocht?</summary>
          <ul className="hr-searched">
            {status.searched.map((f) => (
              <li key={f}>
                <code>{f}</code> (en de mappen daarin)
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="muted small">De klaargezette gegevens staan alleen op deze pc, versleuteld met je Windows-account.</p>
      {(failed || error) && <div className="notice notice-danger">{failed || error}</div>}
      <div>
        <button className="btn btn-primary" onClick={onRescan} disabled={searching}>
          {searching ? 'Zoeken…' : 'Opnieuw zoeken'}
        </button>
      </div>
    </div>
  )
}

type View = 'feed' | 'contacts' | 'tasks' | 'mailbox' | 'about'

/** Highrise zoals in Highrise zelf: links het menu en "Recent bekeken", rechts wat je gekozen hebt. */
function HrApp({ status, error, rev, onStatus }: { status: HrStatus; error: string; rev: number; onStatus: (s: HrStatus) => void }) {
  const [view, setView] = useState<View>('feed')
  // Geopende contacten; met "Vorige" terug
  const [stack, setStack] = useState<string[]>([])
  const [recent, setRecent] = useState<HrListItem[]>([])
  const [tasks, setTasks] = useState<HrTask[]>([])
  // De mailbox blijft geladen als je naar iets anders kijkt (anders moet Outlook steeds opnieuw opstarten)
  const [mailSeen, setMailSeen] = useState(false)
  const current = stack[stack.length - 1] ?? null
  const me = staffName(status.user)

  const loadRecent = useCallback(() => void api.highriseRecent().then((r) => r.ok && setRecent(r.value)), [])
  const loadTasks = useCallback(() => void api.highriseTasks().then((r) => r.ok && setTasks(r.value)), [])
  useEffect(() => {
    loadRecent()
    loadTasks()
  }, [loadRecent, loadTasks])

  const open = useCallback((id: string) => setStack((s) => (s[s.length - 1] === id ? s : [...s, id])), [])
  const back = useCallback(() => setStack((s) => s.slice(0, -1)), [])
  const go = (v: View): void => {
    setView(v)
    setStack([])
    if (v === 'mailbox') setMailSeen(true)
    if (v === 'tasks') loadTasks()
  }

  // Terug met de muisknop "vorige" of Alt+←, zoals in een browser
  useEffect(() => {
    if (!stack.length) return
    const onMouse = (e: MouseEvent): void => {
      if (e.button === 3) {
        e.preventDefault()
        back()
      }
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault()
        back()
      }
    }
    window.addEventListener('mouseup', onMouse)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mouseup', onMouse)
      window.removeEventListener('keydown', onKey)
    }
  }, [stack.length, back])

  const today = todayIso()
  const late = tasks.filter((t) => !t.doneAt && t.due && t.due < today && (!me || t.assignee === me)).length
  const on = (v: View): boolean => !current && view === v

  return (
    <div className="hr-app">
      <aside className="hr-side" aria-label="Highrise">
        <div className="hr-side-title">Highrise</div>
        <LiveLine live={status.live} onClick={() => go('about')} />
        <nav className="hr-side-nav">
          <SideItem icon="clock" label="Laatste activiteit" on={on('feed')} onClick={() => go('feed')} />
          <SideItem icon="users" label="Contacten" on={on('contacts')} onClick={() => go('contacts')} />
          <SideItem icon="check" label="Taken" extra={late ? `${late} te laat` : undefined} on={on('tasks')} onClick={() => go('tasks')} />
          <SideItem icon="mail" label="Mailbox" on={on('mailbox')} onClick={() => go('mailbox')} />
        </nav>
        <div className="hr-side-head">Recent bekeken</div>
        <ul className="hr-recent" aria-label="Recent bekeken">
          {recent.map((it) => (
            <li key={it.id}>
              <button className={`hr-recent-row ${current === it.id ? 'on' : ''}`} onClick={() => open(it.id)}>
                <Avatar kind={it.kind} name={it.name} />
                <span className="entry-main">
                  <span className="entry-title">{it.name}</span>
                  {it.kind === 'person' && it.sub && <span className="entry-sub">{it.sub}</span>}
                </span>
              </button>
            </li>
          ))}
          {!recent.length && <li className="muted small hr-recent-empty">Nog niets bekeken.</li>}
        </ul>
        <button className={`link-btn hr-side-about ${on('about') ? 'on' : ''}`} onClick={() => go('about')}>
          Over deze gegevens
        </button>
      </aside>
      <section className="hr-main">
        {current && (
          <ContactPage key={current} id={current} me={me} rev={rev} onOpen={open} onBack={back} onViewed={loadRecent} onTasksChanged={loadTasks} />
        )}
        <div hidden={!on('feed')}>
          <FeedView active={on('feed')} rev={rev} onOpen={open} />
        </div>
        <div hidden={!on('contacts')}>
          <ContactsView status={status} active={on('contacts')} rev={rev} onOpen={open} />
        </div>
        {on('tasks') && <TasksView tasks={tasks} me={me} onOpen={open} onChanged={loadTasks} />}
        {mailSeen && <Mailbox hidden={!on('mailbox')} />}
        {on('about') && <Overview status={status} error={error} onStatus={onStatus} />}
      </section>
    </div>
  )
}

function SideItem({ icon, label, extra, on, onClick }: { icon: 'clock' | 'users' | 'check' | 'mail'; label: string; extra?: string; on: boolean; onClick: () => void }) {
  return (
    <button className={`hr-side-item ${on ? 'on' : ''}`} onClick={onClick} aria-current={on ? 'page' : undefined}>
      <Icon name={icon} />
      <span>{label}</span>
      {extra && <span className="hr-side-extra">{extra}</span>}
    </button>
  )
}

// ---------- Laatste activiteit ----------

const FEED_PAGE = 30

function FeedView({ active, rev, onOpen }: { active: boolean; rev: number; onOpen: (id: string) => void }) {
  const [feed, setFeed] = useState<HrFeed | null>(null)
  const [limit, setLimit] = useState(FEED_PAGE)
  const [error, setError] = useState('')
  // rev: opnieuw laden als er via de Highrise-API iets binnenkwam
  const load = useCallback(() => void api.highriseFeed(0, limit).then((r) => (r.ok ? (setFeed(r.value), setError('')) : setError(r.error))), [limit, rev])
  useEffect(() => {
    if (active) load()
  }, [active, load])
  return (
    <div className="hr-view hr-feed">
      <header className="hr-view-head">
        <h2>Laatste activiteit</h2>
        <span className="muted small">Notities en e-mails van iedereen, nieuwste eerst</span>
      </header>
      {error && <div className="notice notice-danger">{error}</div>}
      <div className="hr-items">
        {feed?.items.map((a) => (
          <Item key={`${a.contactId}-${a.kind}-${a.id}`} a={a} self="" onOpen={onOpen} onChanged={load} />
        ))}
      </div>
      {feed && feed.items.length === 0 && <Empty>Nog geen activiteit.</Empty>}
      {feed && feed.total > feed.items.length && (
        <button className="btn btn-sm hr-more" onClick={() => setLimit((l) => l + FEED_PAGE)}>
          Toon meer
        </button>
      )}
    </div>
  )
}

// ---------- Contacten ----------

const PAGE = 200

function ContactsView({ status, active, rev, onOpen }: { status: HrStatus; active: boolean; rev: number; onOpen: (id: string) => void }) {
  const [text, setText] = useState('')
  const [kind, setKind] = useState<HrQuery['kind']>('all')
  const [tag, setTag] = useState('')
  const [inNotes, setInNotes] = useState(false)
  const [sort, setSort] = useState<HrQuery['sort']>('name')
  const [limit, setLimit] = useState(PAGE)
  const [result, setResult] = useState<(HrSearchResult & { text: string }) | null>(null)
  const [busy, setBusy] = useState(false)
  const [listError, setListError] = useState('')

  useEffect(() => setLimit(PAGE), [text, kind, tag, inNotes, sort])
  useEffect(() => {
    if (!active && result) return
    let stop = false
    setBusy(true)
    const t = setTimeout(
      () => {
        void api.highriseSearch({ text, kind, ...(tag ? { tag } : {}), inNotes, sort, limit }).then((r) => {
          if (stop) return
          setBusy(false)
          if (r.ok) {
            setResult({ ...r.value, text })
            setListError('')
          } else setListError(r.error)
        })
      },
      text ? 150 : 0
    )
    return () => {
      stop = true
      clearTimeout(t)
    }
  }, [text, kind, tag, inNotes, sort, limit, active, rev])

  const c = status.counts!
  const kinds: { id: HrQuery['kind']; label: string; n?: number }[] = [
    { id: 'all', label: 'Alles' },
    { id: 'company', label: 'Organisaties', n: c.company },
    { id: 'person', label: 'Personen', n: c.person },
    ...(c.deal ? [{ id: 'deal' as const, label: 'Deals', n: c.deal }] : []),
    ...(c.case ? [{ id: 'case' as const, label: 'Cases', n: c.case }] : [])
  ]

  return (
    <div className="hr-view hr-list">
      <header className="hr-view-head">
        <h2>Contacten</h2>
      </header>
      <div className="search">
        <Icon name="search" />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Naam, organisatie, e-mail, plaats of tag" aria-label="Zoek in Highrise" autoFocus />
      </div>
      <div className="chips">
        {kinds.map((k) => (
          <button key={k.id} className={`chip ${kind === k.id ? 'on' : ''}`} onClick={() => setKind(k.id)}>
            {k.label}
            {k.n !== undefined && <span>{nf(k.n)}</span>}
          </button>
        ))}
      </div>
      <div className="hr-filters">
        <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Tag">
          <option value="">Alle tags</option>
          {status.tags?.map((t) => (
            <option key={t.tag} value={t.tag}>
              {t.tag} ({nf(t.count)})
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as HrQuery['sort'])} aria-label="Sorteren">
          <option value="name">Op naam</option>
          <option value="updated">Laatst bijgewerkt</option>
        </select>
        <label className="check small">
          <input type="checkbox" checked={inNotes} onChange={(e) => setInNotes(e.target.checked)} />
          Ook zoeken in notities, taken en e-mailonderwerpen
        </label>
      </div>
      {listError && <div className="notice notice-danger">{listError}</div>}
      <p className="muted small hr-count" aria-live="polite">
        {result ? `${nf(result.total)} gevonden` : ' '}
      </p>
      <ul className={`entry-list hr-results ${busy ? 'hr-busy' : ''}`} data-text={result?.text}>
        {result?.items.map((it) => (
          <li key={it.id}>
            <button className="entry-row" onClick={() => onOpen(it.id)}>
              <Avatar kind={it.kind} name={it.name} />
              <span className="entry-main">
                <span className="entry-title">{it.name}</span>
                {it.sub && <span className="entry-sub">{it.sub}</span>}
                {it.snippet && <span className="hr-snippet">{it.snippet}</span>}
              </span>
            </button>
          </li>
        ))}
        {result && result.total === 0 && <Empty>Niets gevonden{text.trim() ? ` voor "${text.trim()}"` : ''}.</Empty>}
      </ul>
      {result && result.total > result.items.length && (
        <button className="btn btn-sm btn-block" onClick={() => setLimit((l) => l + PAGE)}>
          Toon meer ({nf(result.items.length)} van {nf(result.total)})
        </button>
      )}
    </div>
  )
}

// ---------- Taken ----------

function TasksView({ tasks, me, onOpen, onChanged }: { tasks: HrTask[]; me?: string; onOpen: (id: string) => void; onChanged: () => void }) {
  const [who, setWho] = useState<string>(me ?? '')
  const [state, setState] = useState<'open' | 'done'>('open')
  const mine = tasks.filter((t) => !who || t.assignee === who)
  const open = mine.filter((t) => !t.doneAt)
  const done = mine.filter((t) => !!t.doneAt)
  const list = state === 'open' ? open : done
  return (
    <div className="hr-view hr-tasks-view">
      <header className="hr-view-head">
        <h2>Taken</h2>
      </header>
      <TaskForm me={me} onSaved={onChanged} />
      <div className="hr-task-filters">
        <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Taken van">
          <option value="">Iedereen</option>
          {HR_STAFF.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <div className="chips">
          <button className={`chip ${state === 'open' ? 'on' : ''}`} onClick={() => setState('open')}>
            Open <span>{nf(open.length)}</span>
          </button>
          <button className={`chip ${state === 'done' ? 'on' : ''}`} onClick={() => setState('done')}>
            Afgerond <span>{nf(done.length)}</span>
          </button>
        </div>
      </div>
      {list.length ? (
        <ul className="hr-task-list">
          {list.map((t) => (
            <TaskRow key={t.id} t={t} onOpen={onOpen} onChanged={onChanged} />
          ))}
        </ul>
      ) : (
        <Empty>{state === 'open' ? `Geen open taken${who ? ` voor ${who}` : ''}.` : 'Nog niets afgerond.'}</Empty>
      )}
    </div>
  )
}

function TaskForm({
  me,
  company,
  person,
  onSaved,
  onCancel
}: {
  me?: string
  company?: { id: string; name: string }
  person?: { id: string; name: string }
  onSaved: () => void
  onCancel?: () => void
}) {
  const [text, setText] = useState('')
  const [assignee, setAssignee] = useState(me ?? '')
  const [due, setDue] = useState('')
  const [org, setOrg] = useState<{ id: string; name: string } | null>(company ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!org) return setError('Kies de organisatie waar de taak over gaat.')
    if (!assignee) return setError('Kies voor wie de taak is.')
    setBusy(true)
    const r = await api.highriseAddTask({ text, assignee, companyId: org.id, ...(person ? { personId: person.id } : {}), ...(due ? { due } : {}) })
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setText('')
    setDue('')
    setError('')
    if (!company) setOrg(null)
    toast(`Taak voor ${r.value.assignee} toegevoegd.`)
    onSaved()
  }

  return (
    <form className="card hr-task-form" onSubmit={(e) => void save(e)}>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Wat moet er gebeuren?" aria-label="Nieuwe taak" maxLength={500} />
      <div className="hr-task-form-row">
        {company ? (
          <span className="hr-task-about">
            Over <strong>{person ? `${person.name} (${company.name})` : company.name}</strong>
          </span>
        ) : (
          <CompanyPicker value={org} onChange={setOrg} />
        )}
        <select value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Voor wie">
          <option value="" disabled>
            Voor wie?
          </option>
          {HR_STAFF.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Uiterlijk op" title="Uiterlijk op (mag leeg)" />
        <button className="btn btn-primary" disabled={busy || !text.trim()}>
          Taak toevoegen
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            Annuleren
          </button>
        )}
      </div>
      {error && <div className="notice notice-danger">{error}</div>}
    </form>
  )
}

/** Organisatie kiezen door te typen. */
function CompanyPicker({ value, onChange }: { value: { id: string; name: string } | null; onChange: (v: { id: string; name: string } | null) => void }) {
  const [q, setQ] = useState('')
  const [items, setItems] = useState<HrListItem[]>([])
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (!q.trim()) return setItems([])
    let stop = false
    const t = setTimeout(() => {
      void api.highriseSearch({ text: q, kind: 'company', inNotes: false, sort: 'name', limit: 8 }).then((r) => {
        if (!stop && r.ok) setItems(r.value.items)
      })
    }, 150)
    return () => {
      stop = true
      clearTimeout(t)
    }
  }, [q])

  if (value)
    return (
      <span className="hr-picked">
        <Icon name="building" />
        {value.name}
        <button type="button" className="link-btn" onClick={() => onChange(null)} aria-label="Andere organisatie kiezen">
          wijzigen
        </button>
      </span>
    )
  return (
    <div className="hr-picker">
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setShow(true)
        }}
        onFocus={() => setShow(true)}
        onBlur={() => setTimeout(() => setShow(false), 150)}
        placeholder="Organisatie…"
        aria-label="Organisatie"
      />
      {show && items.length > 0 && (
        <ul className="hr-picker-list" role="listbox" aria-label="Organisaties">
          {items.map((it) => (
            <li key={it.id}>
              <button
                type="button"
                role="option"
                aria-selected="false"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange({ id: it.id, name: it.name })
                  setQ('')
                  setShow(false)
                }}
              >
                <span>{it.name}</span>
                {it.sub && <span className="muted small">{it.sub}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function TaskRow({ t, onOpen, onChanged, withCompany = true }: { t: HrTask; onOpen: (id: string) => void; onChanged: () => void; withCompany?: boolean }) {
  const act = useAction()
  const [confirm, setConfirm] = useState(false)
  const late = !t.doneAt && !!t.due && t.due < todayIso()
  const update = async (patch: HrTaskPatch): Promise<void> => {
    if ((await act(() => unwrap(api.highriseUpdateTask(t.id, patch)))) !== undefined) onChanged()
  }
  return (
    <li className={`hr-task ${t.doneAt ? 'done' : ''}`}>
      <input type="checkbox" checked={!!t.doneAt} onChange={(e) => void update({ done: e.target.checked })} aria-label={`Afgerond: ${t.text}`} />
      <div className="hr-task-main">
        <span className="hr-task-text">{t.text}</span>
        <span className="hr-task-meta">
          {withCompany && (
            <button className="link-btn" onClick={() => onOpen(t.companyId)}>
              {t.companyName}
            </button>
          )}
          {t.personId && (
            <button className="link-btn" onClick={() => onOpen(t.personId!)}>
              {t.personName}
            </button>
          )}
          {t.due && <span className={late ? 'hr-late' : ''}>{`${late ? 'te laat: ' : 'uiterlijk '}${fmtDate(t.due)}`}</span>}
          <span>{t.doneAt ? `afgerond door ${t.doneBy} op ${fmtDate(t.doneAt)}` : `van ${t.createdBy}`}</span>
        </span>
      </div>
      <select className="hr-task-who" value={t.assignee} onChange={(e) => void update({ assignee: e.target.value })} aria-label={`Toegewezen aan (${t.text})`}>
        {HR_STAFF.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      <button className="icon-btn" onClick={() => setConfirm(true)} aria-label={`Taak verwijderen: ${t.text}`} title="Verwijderen">
        <Icon name="trash" />
      </button>
      {confirm && (
        <Confirm
          title="Taak verwijderen"
          text={`"${t.text}" wordt voor iedereen verwijderd.`}
          danger
          confirmLabel="Verwijderen"
          onConfirm={() => {
            setConfirm(false)
            void act(() => unwrap(api.highriseDeleteTask(t.id))).then(onChanged)
          }}
          onClose={() => setConfirm(false)}
        />
      )}
    </li>
  )
}

// ---------- Live bijwerken via de Highrise-API ----------

/** "10:32" (vandaag) of "8 dec., 10:32" */
function whenShort(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const time = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}, ${time}`
}

/** Onder "Highrise" in het menu: hoe actueel de gegevens zijn. */
function LiveLine({ live, onClick }: { live?: HrLive; onClick: () => void }) {
  if (!live) return null
  const [cls, text] = !live.configured
    ? ['off', 'Niet live (geen API-sleutel)']
    : live.running
      ? ['busy', 'Bijwerken…']
      : live.error
        ? ['err', 'Bijwerken lukt niet']
        : live.lastSync
          ? ['on', `Bijgewerkt ${whenShort(live.lastSync)}`]
          : ['off', 'Nog niet bijgewerkt']
  return (
    <button className={`link-btn hr-live hr-live-${cls}`} onClick={onClick} title="Over deze gegevens">
      <span className="dot" />
      {text}
    </button>
  )
}

function LiveSection({ live, onStatus }: { live?: HrLive; onStatus: (s: HrStatus) => void }) {
  const act = useAction()
  const [busy, setBusy] = useState(false)
  if (!live) return null
  if (!live.configured)
    return (
      <div className="notice notice-warn hr-live-setup">
        <p>
          <strong>Nog niet live.</strong> Het dashboard toont nu alleen de export. Om Highrise elke {HR_LIVE_MINUTES} minuten bij te werken is de API-sleutel
          uit Highrise nodig:
        </p>
        <ol>
          <li>
            In Highrise: rechtsboven je naam → <em>My Info</em> → tabblad <em>Integrations</em> → kopieer de <em>API token</em>.
          </li>
          <li>
            In het dashboard: <em>Wachtwoorden</em> → nieuwe vermelding met de titel <strong>Highrise API</strong> en de token in het wachtwoordveld, in een groep
            waar de collega's met Highrise bij kunnen.
          </li>
        </ol>
        <p className="small">Het dashboard ziet dan wat die Highrise-gebruiker ziet, en schrijft niets in Highrise.</p>
      </div>
    )
  const now = async (): Promise<void> => {
    setBusy(true)
    const st = await act(() => unwrap(api.highriseSyncNow()), 'Highrise is bijgewerkt.')
    setBusy(false)
    if (st) onStatus(st)
  }
  const ch = live.changes
  const running = busy || live.running
  return (
    <>
      <div className="fields">
        <Row label="Hoe">
          Elke {HR_LIVE_MINUTES} minuten vraagt het dashboard aan Highrise{live.account ? ` (${live.account})` : ''} wat er veranderd is, zolang je ingelogd bent.
        </Row>
        <Row label="Laatst bijgewerkt">{running ? 'Nu bezig…' : live.lastSync ? fmtDate(live.lastSync, true) : 'Nog niet'}</Row>
        {live.lastChange && <Row label="Laatst iets nieuws">{fmtDate(live.lastChange, true)}</Row>}
        {ch && (
          <Row label="Sinds de export">
            {[
              `${nf(ch.contacts)} ${ch.contacts === 1 ? 'contact' : 'contacten'} nieuw of gewijzigd`,
              `${nf(ch.activity)} ${ch.activity === 1 ? 'notitie of e-mail' : 'notities en e-mails'}`,
              `${nf(ch.deleted)} verwijderd`
            ].join(' · ')}
            {live.since && <span className="muted"> (vanaf {fmtDate(live.since)})</span>}
          </Row>
        )}
      </div>
      {live.error && <div className="notice notice-danger">{live.error}</div>}
      <div>
        <button className="btn btn-sm" onClick={() => void now()} disabled={running}>
          {running ? 'Bijwerken…' : 'Nu bijwerken'}
        </button>
      </div>
    </>
  )
}

// ---------- Over deze gegevens ----------

function Overview({ status, error, onStatus }: { status: HrStatus; error: string; onStatus: (s: HrStatus) => void }) {
  const c = status.counts!
  const stats: [string, string, number][] = [
    ['organisatie', 'organisaties', c.company],
    ['persoon', 'personen', c.person],
    ['notitie', 'notities', c.notes],
    ['e-mail', 'e-mails', c.emails],
    ['taak', 'taken', c.tasks],
    ...(c.deal + c.case ? ([['deal of case', 'deals en cases', c.deal + c.case]] as [string, string, number][]) : [])
  ]
  return (
    <div className="hr-view hr-overview">
      <header className="hr-view-head">
        <h2>Over deze gegevens</h2>
      </header>
      <div className="hr-stats">
        {stats.map(([one, many, n]) => (
          <div key={many} className="hr-stat">
            <b>{nf(n)}</b>
            <span>{n === 1 ? one : many}</span>
          </div>
        ))}
      </div>
      <h3>Live bijwerken</h3>
      <LiveSection live={status.live} onStatus={onStatus} />
      <h3>Herkomst</h3>
      <div className="fields">
        <Row label="Klaargezet">{fmtDate(status.importedAt, true)}</Row>
        <Row label="Export">
          {status.source?.map((f) => (
            <span key={f} className="hr-path">
              {f}
            </span>
          ))}
        </Row>
        <Row label="Opslag">Alleen op deze pc, versleuteld met je Windows-account</Row>
        <Row label="Nieuwe notities en taken">
          Gedeeld met collega's via de map "Highrise - notities en taken" in dezelfde SharePoint-map (niet in Highrise zelf)
        </Row>
        {!!status.skipped && (
          <Row label="Overgeslagen">
            {status.skipped === 1 ? '1 bestand uit de zip kon' : `${nf(status.skipped)} bestanden uit de zip konden`} niet gelezen worden
          </Row>
        )}
      </div>
      <p className="muted small">
        De basis is de Highrise-export in de SharePoint-map 01 Marketing - Sales - Klanten; wat daarna in Highrise verandert, haalt het dashboard op via de
        Highrise-API (zie Live bijwerken). Zet je een nieuwe export in de map, dan zet het dashboard die vanzelf klaar, ook op andere pc's.
      </p>
      {status.error && (
        <div className="notice notice-warn">De nieuwe export in de SharePoint-map kon niet klaargezet worden: {status.error} Je ziet nog de vorige gegevens.</div>
      )}
      {error && <div className="notice notice-danger">{error}</div>}
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="field-row block">
      <span className="field-label">{label}</span>
      <span className="field-value">
        <span>{children}</span>
      </span>
    </div>
  )
}

function FieldValue({ f }: { f: HrField }) {
  const act = useAction()
  if (!f.link) return <>{f.value}</>
  const urls = f.value.split(/,\s*/).filter(Boolean)
  return (
    <>
      {urls.map((u, i) => (
        <span key={u}>
          {i > 0 && ', '}
          <button className="link-btn hr-link" onClick={() => void act(() => unwrap(api.openUrl(u)))} title={`${u} openen in de browser`}>
            {u.replace(/^https?:\/\//i, '').replace(/\/$/, '')}
          </button>
        </span>
      ))}
    </>
  )
}

// ---------- Organisatie of persoon ----------

function ContactPage({
  id,
  me,
  rev,
  onOpen,
  onBack,
  onViewed,
  onTasksChanged
}: {
  id: string
  me?: string
  /** Telt op als er via de Highrise-API iets binnenkwam: dan opnieuw laden */
  rev: number
  onOpen: (id: string) => void
  onBack: () => void
  onViewed: () => void
  onTasksChanged: () => void
}) {
  const [d, setD] = useState<HrDetail | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'activity' | 'people'>('activity')
  const [adding, setAdding] = useState(false)
  const [showDone, setShowDone] = useState(false)

  const load = useCallback(
    () =>
      void api.highriseDetail(id).then((r) => {
        if (r.ok) {
          setD(r.value)
          setError('')
          onViewed()
        } else setError(r.error)
      }),
    [id, onViewed, rev]
  )
  useEffect(() => load(), [load])

  const nav = (
    <div className="hr-nav">
      <button className="btn btn-sm back-btn" onClick={onBack} title="Terug (Alt+←)">
        <Icon name="back" />
        Vorige
      </button>
    </div>
  )
  if (error)
    return (
      <div className="hr-view">
        {nav}
        <div className="notice notice-danger">{error}</div>
      </div>
    )
  if (!d) return <p className="muted hr-view">Laden…</p>
  const c = d.contact
  const place = [c.city, c.country].filter(Boolean).join(', ')
  const tasksChanged = (): void => {
    load()
    onTasksChanged()
  }
  const openTasks = d.tasks.filter((t) => !t.doneAt)
  const doneTasks = d.tasks.filter((t) => !!t.doneAt)
  const taskCompany = c.kind === 'company' ? { id: c.id, name: c.name } : d.company ? { id: d.company.id, name: d.company.name } : undefined

  return (
    <article className="hr-page">
      {nav}
      <header className="hr-page-head">
        <Avatar kind={c.kind} name={c.name} large />
        <div className="hr-title">
          <h2>{c.name}</h2>
          <div className="hr-head-sub">
            {c.kind === 'person' ? (
              <>
                {c.title}
                {c.title && (d.company || c.companyName) && ' bij '}
                {d.company ? (
                  <button className="link-btn hr-inline-link" onClick={() => onOpen(d.company!.id)}>
                    {d.company.name}
                  </button>
                ) : (
                  c.companyName
                )}
                {!c.title && !c.companyName && place}
              </>
            ) : c.kind === 'company' ? (
              [place, d.people.length ? `${d.people.length} ${d.people.length === 1 ? 'persoon' : 'personen'}` : ''].filter(Boolean).join(' · ')
            ) : (
              KIND_LABEL[c.kind]
            )}
          </div>
          {c.tags.length > 0 && (
            <div className="hr-tags">
              {c.tags.map((t) => (
                <span key={t} className="hr-tag">
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
      </header>

      <div className="hr-page-cols">
        <div className="hr-page-main">
          <NoteComposer contact={c} onAdded={load} />
          {c.kind === 'company' && (
            <div className="tabs hr-tabs" role="tablist">
              <button role="tab" aria-selected={tab === 'activity'} className={tab === 'activity' ? 'on' : ''} onClick={() => setTab('activity')}>
                Activiteit
              </button>
              <button role="tab" aria-selected={tab === 'people'} className={tab === 'people' ? 'on' : ''} onClick={() => setTab('people')}>
                {d.people.length === 1 ? '1 persoon' : `${nf(d.people.length)} personen`}
              </button>
            </div>
          )}
          {tab === 'people' && c.kind === 'company' ? (
            d.people.length ? (
              <ul className="entry-list hr-people">
                {d.people.map((p) => (
                  <li key={p.id}>
                    <button className="entry-row" onClick={() => onOpen(p.id)}>
                      <Avatar kind={p.kind} name={p.name} />
                      <span className="entry-main">
                        <span className="entry-title">{p.name}</span>
                        {p.sub && <span className="entry-sub">{p.sub}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Geen personen bij deze organisatie.</p>
            )
          ) : (
            <Timeline detail={d} onOpen={onOpen} onChanged={load} />
          )}
        </div>

        <aside className="hr-page-side">
          <section className="hr-box hr-box-tasks">
            <h4>Taken</h4>
            {openTasks.length > 0 && (
              <ul className="hr-task-list compact">
                {openTasks.map((t) => (
                  <TaskRow key={t.id} t={t} onOpen={onOpen} onChanged={tasksChanged} withCompany={false} />
                ))}
              </ul>
            )}
            {!openTasks.length && !adding && <p className="muted small">Geen open taken.</p>}
            {doneTasks.length > 0 && (
              <button className="link-btn" onClick={() => setShowDone((s) => !s)}>
                {showDone ? 'Afgeronde taken verbergen' : `${doneTasks.length} afgerond`}
              </button>
            )}
            {showDone && (
              <ul className="hr-task-list compact">
                {doneTasks.map((t) => (
                  <TaskRow key={t.id} t={t} onOpen={onOpen} onChanged={tasksChanged} withCompany={false} />
                ))}
              </ul>
            )}
            {adding ? (
              <TaskForm
                me={me}
                company={taskCompany}
                person={c.kind === 'person' ? { id: c.id, name: c.name } : undefined}
                onSaved={() => {
                  setAdding(false)
                  tasksChanged()
                }}
                onCancel={() => setAdding(false)}
              />
            ) : (
              <button className="link-btn hr-add-task" onClick={() => setAdding(true)}>
                + Taak toevoegen {c.kind === 'company' ? 'over deze organisatie' : 'over deze persoon'}
              </button>
            )}
          </section>

          {c.contact.length > 0 && (
            <section className="hr-box">
              <h4>Contactgegevens</h4>
              {c.contact.map((f, i) => (
                <div key={`${f.label}-${i}`} className="hr-box-field">
                  <span className="hr-box-label">{f.label}</span>
                  <span className="hr-box-value">
                    <FieldValue f={f} />
                  </span>
                </div>
              ))}
            </section>
          )}

          {c.background && (
            <section className="hr-box">
              <h4>Achtergrond</h4>
              <Fold text={c.background} />
            </section>
          )}

          <Details c={c} />
        </aside>
      </div>
    </article>
  )
}

/** Lange tekst ingeklapt, met "Meer lezen". */
function Fold({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const long = text.length > 280
  return (
    <>
      <div className="hr-box-text">{open || !long ? text : `${text.slice(0, 280).trimEnd()}…`}</div>
      {long && (
        <button className="link-btn" onClick={() => setOpen((o) => !o)}>
          {open ? 'Minder' : 'Meer lezen'}
        </button>
      )}
    </>
  )
}

function Details({ c }: { c: HrContact }) {
  const rows: HrField[] = [...c.details, ...(c.updated ? [{ label: 'Laatst bijgewerkt', value: fmtDate(c.updated) }] : [])]
  const added = c.addedBy || c.created ? `${c.addedBy ? `${c.addedBy} voegde dit contact toe` : 'Toegevoegd'}${c.created ? ` op ${fmtDate(c.created)}` : ''}` : ''
  if (!rows.length && !added) return null
  return (
    <section className="hr-box">
      <h4>Gegevens</h4>
      {rows.map((f, i) => (
        <div key={`${f.label}-${i}`} className="hr-box-field">
          <span className="hr-box-label">{f.label}</span>
          <span className="hr-box-value">{f.value}</span>
        </div>
      ))}
      {added && <p className="muted small hr-added">{added}</p>}
    </section>
  )
}

/** Nieuwe notitie; wordt gedeeld met collega's via de SharePoint-map. */
function NoteComposer({ contact, onAdded }: { contact: HrContact; onAdded: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()
  const save = async (): Promise<void> => {
    if (!text.trim() || busy) return
    setBusy(true)
    const r = await api.highriseAddNote(contact.id, text)
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setText('')
    setError('')
    toast('Notitie toegevoegd.')
    onAdded()
  }
  return (
    <div className="hr-composer">
      <label className="hr-composer-head" htmlFor={`note-${contact.id}`}>
        <Icon name="doc" />
        Notitie toevoegen over {contact.kind === 'company' ? 'deze organisatie' : contact.kind === 'person' ? 'deze persoon' : 'dit contact'}
      </label>
      <textarea
        id={`note-${contact.id}`}
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') void save()
        }}
        aria-label="Nieuwe notitie"
      />
      <div className="hr-composer-foot">
        <span className="muted small">Collega's zien hem ook. Ctrl+Enter voegt toe.</span>
        <button className="btn btn-primary" onClick={() => void save()} disabled={busy || !text.trim()}>
          Notitie toevoegen
        </button>
      </div>
      {error && <div className="notice notice-danger">{error}</div>}
    </div>
  )
}

const SHOW = 40

function Timeline({ detail, onOpen, onChanged }: { detail: HrDetail; onOpen: (id: string) => void; onChanged: () => void }) {
  const [filter, setFilter] = useState<'all' | 'note' | 'email' | 'task'>('all')
  const [withPeople, setWithPeople] = useState(true)
  const [shown, setShown] = useState(SHOW)
  const self = detail.contact.id
  const base = useMemo(() => (withPeople ? detail.activity : detail.activity.filter((a) => a.contactId === self)), [detail, withPeople, self])
  const count = (k: 'note' | 'email' | 'task'): number => base.filter((a) => (k === 'note' ? a.kind === 'note' || a.kind === 'comment' : a.kind === k)).length
  const list = filter === 'all' ? base : base.filter((a) => (filter === 'note' ? a.kind === 'note' || a.kind === 'comment' : a.kind === filter))
  useEffect(() => setShown(SHOW), [filter, withPeople])
  const fromPeople = detail.activity.some((a) => a.contactId !== self)

  if (detail.activity.length === 0) return <p className="muted">Nog geen notities, e-mails of taken.</p>
  return (
    <>
      <div className="chips hr-timeline-filter">
        {(
          [
            ['all', 'Alles', base.length],
            ['note', 'Notities', count('note')],
            ['email', 'E-mails', count('email')],
            ['task', 'Taken', count('task')]
          ] as const
        ).map(([k, label, n]) => (
          <button key={k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)} disabled={n === 0 && k !== 'all'}>
            {label} <span>{nf(n)}</span>
          </button>
        ))}
        {fromPeople && (
          <label className="check small hr-with-people">
            <input type="checkbox" checked={withPeople} onChange={(e) => setWithPeople(e.target.checked)} />
            Ook van de personen
          </label>
        )}
      </div>
      <div className="hr-items">
        {list.slice(0, shown).map((a) => (
          <Item key={`${a.contactId}-${a.kind}-${a.id}`} a={a} self={self} onOpen={onOpen} onChanged={onChanged} />
        ))}
      </div>
      {list.length > shown && (
        <button className="btn btn-sm hr-more" onClick={() => setShown((s) => s + SHOW)}>
          Toon meer ({nf(shown)} van {nf(list.length)})
        </button>
      )}
    </>
  )
}

/** Zo veel tekens zie je direct; de rest na "Meer tonen". */
const FOLD = 700

function Item({ a, self, onOpen, onChanged }: { a: HrActivity; self: string; onOpen: (id: string) => void; onChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const [full, setFull] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const act = useAction()
  const body = full ?? a.body
  const long = body.length > FOLD || !!a.truncated
  const text = open ? body : body.length > FOLD ? `${body.slice(0, FOLD).trimEnd()}…` : body

  const expand = async (): Promise<void> => {
    setOpen(true)
    if (a.truncated && full === null) {
      setLoading(true)
      const body = await act(() => unwrap(api.highriseBody(a.contactId, a.id)))
      setLoading(false)
      if (body !== undefined) setFull(body)
    }
  }

  return (
    <article className={`hr-item ${a.team ? 'hr-item-team' : ''}`}>
      <div className="hr-item-head">
        <span className={`hr-kind hr-kind-${a.kind}`}>{ACT_LABEL[a.kind]}</span>
        {a.author && <strong>{a.author}</strong>}
        {a.contactId !== self && (
          <span>
            {a.kind === 'email' ? 'aan/van' : 'over'}{' '}
            <button className="link-btn hr-inline-link" onClick={() => onOpen(a.contactId)}>
              {a.contactName}
            </button>
          </span>
        )}
        <span className="hr-item-date">{fmtDate(a.written, true)}</span>
      </div>
      {a.subject && <div className="hr-subject">{a.subject}</div>}
      {text && (
        // Lege regels tussen alinea's als kleine witruimte: Highrise-e-mails hebben er vaak één na elke regel
        <div className="hr-body">
          {text.split(/\n{2,}/).map((part, i) => (
            <p key={i}>{part}</p>
          ))}
        </div>
      )}
      <div className="hr-item-foot">
        {long && (
          <button className="link-btn" onClick={() => (open ? setOpen(false) : void expand())} disabled={loading}>
            {loading ? 'Laden…' : open ? 'Minder tonen' : 'Meer tonen'}
          </button>
        )}
        {a.mine && (
          <button className="link-btn hr-danger-link" onClick={() => setConfirm(true)}>
            Verwijderen
          </button>
        )}
      </div>
      {confirm && (
        <Confirm
          title="Notitie verwijderen"
          text="Deze notitie wordt voor iedereen verwijderd."
          danger
          confirmLabel="Verwijderen"
          onConfirm={() => {
            setConfirm(false)
            void act(() => unwrap(api.highriseDeleteNote(a.id))).then(onChanged)
          }}
          onClose={() => setConfirm(false)}
        />
      )}
    </article>
  )
}
