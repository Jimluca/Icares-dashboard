import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Colleague, ContactWay } from '../../shared/m365'
import { api, unwrap } from './api'
import { isReconnect, M365Gate, useM365Status } from './m365'
import { Empty, Icon, useAction } from './ui'

/** Wie is wie: alle collega's uit Microsoft 365. */
export function WieIsWie() {
  const { status } = useM365Status()
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    if (status?.connected) setExpired(false)
  }, [status])
  const onExpired = useCallback(() => setExpired(true), [])
  return (
    <div className="page">
      <header className="pane-head">
        <h1>Wie is wie</h1>
      </header>
      <M365Gate status={status} expired={expired} what="je collega's vinden">
        <Directory onExpired={onExpired} />
      </M365Gate>
    </div>
  )
}

const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter((w) => w && w[0] === w[0].toUpperCase())
    .map((w) => w[0])
    .slice(0, 2)
    .join('')

function Directory({ onExpired }: { onExpired: () => void }) {
  const [people, setPeople] = useState<Colleague[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [photos, setPhotos] = useState<Record<string, string | null>>({})
  const act = useAction()

  const load = useCallback(() => {
    setError('')
    setPeople(null)
    void api.colleaguesList().then((r) => {
      if (r.ok) setPeople(r.value)
      else if (isReconnect(r.error)) onExpired()
      else setError(r.error)
    })
  }, [onExpired])
  useEffect(load, [load])

  // Foto's vier tegelijk ophalen, zodat het scherm direct bruikbaar is en de foto's daarna verschijnen.
  useEffect(() => {
    if (!people) return
    let stop = false
    const queue = people.map((p) => p.id)
    const worker = async (): Promise<void> => {
      while (!stop && queue.length) {
        const id = queue.shift()!
        const r = await api.colleaguePhoto(id)
        if (!stop) setPhotos((prev) => ({ ...prev, [id]: r.ok ? r.value : null }))
      }
    }
    void Promise.all([worker(), worker(), worker(), worker()])
    return () => {
      stop = true
    }
  }, [people])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!people) return []
    return s ? people.filter((p) => `${p.name} ${p.jobTitle} ${p.department}`.toLowerCase().includes(s)) : people
  }, [people, q])

  const contact = (p: Colleague, way: ContactWay): void => void act(() => unwrap(api.colleagueContact(p.id, way)))

  if (error)
    return (
      <div className="notice notice-danger row-between">
        <span>{error}</span>
        <button className="btn btn-sm" onClick={load}>
          Opnieuw proberen
        </button>
      </div>
    )
  if (!people) return <p className="muted">Collega's laden…</p>

  return (
    <>
      <div className="search search-lg">
        <Icon name="search" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zoek op naam, functie of afdeling…" aria-label="Zoek een collega" autoFocus />
      </div>
      <p className="muted small">
        {shown.length === people.length ? `${people.length} collega's` : `${shown.length} van ${people.length} collega's`}
      </p>
      {shown.length === 0 ? (
        <Empty>Niemand gevonden voor "{q.trim()}".</Empty>
      ) : (
        <div className="people-grid">
          {shown.map((p) => (
            <article key={p.id} className="person-card">
              {photos[p.id] ? (
                <img className="person-photo" src={photos[p.id]!} alt="" />
              ) : (
                <span className="person-photo person-initials" aria-hidden="true">
                  {initials(p.name)}
                </span>
              )}
              <div className="person-text">
                <div className="person-name">{p.name}</div>
                {p.jobTitle && <div className="person-job">{p.jobTitle}</div>}
                {p.department && <div className="muted small">{p.department}</div>}
              </div>
              <div className="person-actions">
                <button className="icon-btn" onClick={() => contact(p, 'mail')} aria-label={`Mail ${p.name}`} title={p.mail}>
                  <Icon name="mail" />
                </button>
                {p.phone && (
                  <button className="icon-btn" onClick={() => contact(p, 'call')} aria-label={`Bel ${p.name}`} title={p.phone}>
                    <Icon name="phone" />
                  </button>
                )}
                <button className="icon-btn" onClick={() => contact(p, 'chat')} aria-label={`Chat in Teams met ${p.name}`} title="Chatten in Teams">
                  <Icon name="chat" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  )
}
