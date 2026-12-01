// Gedeeld voor Documenten, Wie is wie, Deze pc en de zijbalk: de koppeling met Microsoft 365.
import { useCallback, useEffect, useState } from 'react'
import { RECONNECT_MESSAGE, type FileKind, type M365Status } from '../../shared/m365'
import { api, unwrap } from './api'
import { Icon, useAction } from './ui'

type Listener = (s: M365Status) => void
const listeners = new Set<Listener>()

/** Laat alle onderdelen weten dat de koppeling is veranderd. */
export function announceM365(s: M365Status): void {
  for (const l of listeners) l(s)
}

/** De koppelstatus; `null` zolang die nog geladen wordt. */
export function useM365Status(): { status: M365Status | null; error: string; reload: () => void } {
  const [status, setStatus] = useState<M365Status | null>(null)
  const [error, setError] = useState('')
  const reload = useCallback(() => {
    void api.m365Status().then((r) => {
      if (r.ok) {
        setError('')
        announceM365(r.value)
      } else setError(r.error)
    })
  }, [])
  useEffect(() => {
    listeners.add(setStatus)
    reload()
    return () => {
      listeners.delete(setStatus)
    }
  }, [reload])
  return { status, error, reload }
}

export const isReconnect = (error: string): boolean => error === RECONNECT_MESSAGE

/** Toont wat er nodig is als Microsoft 365 nog niet klaar is; anders de inhoud. */
export function M365Gate({ status, expired, children, what }: { status: M365Status | null; expired?: boolean; children: React.ReactNode; what: string }) {
  const act = useAction()
  const [busy, setBusy] = useState(false)
  if (!status) return <p className="muted">Koppeling met Microsoft 365 controleren…</p>
  if (!status.configured)
    return (
      <div className="m365-card">
        <span className="brand-mark" aria-hidden="true" />
        <h2>Microsoft 365 is nog niet ingesteld</h2>
        <p className="muted">De beheerder vult de koppeling één keer in bij <strong>Deze pc → Microsoft 365</strong>. Daarna kan iedereen hier {what}.</p>
      </div>
    )
  if (!status.connected || expired) {
    const connect = async (): Promise<void> => {
      setBusy(true)
      const s = await act(() => unwrap(api.m365Connect()), 'Gekoppeld met Microsoft 365.')
      setBusy(false)
      if (s) announceM365(s)
    }
    return (
      <div className="m365-card">
        <span className="brand-mark" aria-hidden="true" />
        <h2>{expired ? 'Koppel opnieuw met Microsoft 365' : 'Koppel met Microsoft 365'}</h2>
        <p className="muted">
          {expired
            ? 'Je koppeling is verlopen. Log opnieuw in met je werkaccount.'
            : `Log één keer in met je werkaccount. Daarna kun je hier ${what}. Je ziet alleen wat je in SharePoint ook mag zien.`}
        </p>
        <button className="btn btn-primary" onClick={() => void connect()} disabled={busy}>
          {busy ? 'Wachten op inloggen in je browser…' : 'Koppelen met Microsoft 365'}
        </button>
        {busy && <p className="muted small">Je browser is geopend. Log daar in en kom daarna hier terug.</p>}
      </div>
    )
  }
  return <>{children}</>
}

/** Gekleurd vlakje per bestandstype, zoals in Office. */
export function KindBadge({ kind }: { kind: FileKind }) {
  if (kind === 'folder')
    return (
      <span className="kind-badge kind-folder" aria-label="Map">
        <Icon name="folder" />
      </span>
    )
  const label: Record<Exclude<FileKind, 'folder'>, string> = { word: 'W', excel: 'X', powerpoint: 'P', pdf: 'PDF', image: 'IMG', other: '•' }
  const name: Record<Exclude<FileKind, 'folder'>, string> = { word: 'Word', excel: 'Excel', powerpoint: 'PowerPoint', pdf: 'PDF', image: 'Afbeelding', other: 'Bestand' }
  return (
    <span className={`kind-badge kind-${kind}`} aria-label={name[kind]}>
      {label[kind]}
    </span>
  )
}

/** "vandaag 14:05", "gisteren", "3 dec" of "3 dec 2025". */
export function when(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  const day = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(now) - day(d)) / 86_400_000)
  if (diff === 0) return `vandaag ${d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}`
  if (diff === 1) return 'gisteren'
  return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })
}
