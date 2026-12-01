import { useCallback, useEffect, useRef, useState } from 'react'
import { TYPE_FILTERS, type DocItem, type DocRef, type FileKind, type Library } from '../../shared/m365'
import type { Result } from '../../shared/types'
import { api, unwrap } from './api'
import { isReconnect, KindBadge, M365Gate, useM365Status, when } from './m365'
import { Empty, Icon, useAction, useToast } from './ui'

/** Documenten uit Company, MT en Personeel: zoeken, bladeren, recent en vastgepind. */
export function Documenten() {
  const { status } = useM365Status()
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    if (status?.connected) setExpired(false)
  }, [status])
  // Stabiel houden: de lijsten laden opnieuw als deze functie verandert.
  const onExpired = useCallback(() => setExpired(true), [])
  return (
    <div className="page">
      <header className="pane-head">
        <h1>Documenten</h1>
      </header>
      <M365Gate status={status} expired={expired} what="zoeken in de documenten van Icares">
        <DocsHome onExpired={onExpired} />
      </M365Gate>
    </div>
  )
}

type Load<T> = { state: 'laden' } | { state: 'klaar'; value: T } | { state: 'fout'; error: string }

function useLoad<T>(fn: () => Promise<Result<T>>, onExpired: () => void): [Load<T>, () => void, (v: T) => void] {
  const [load, setLoad] = useState<Load<T>>({ state: 'laden' })
  const run = useCallback(() => {
    setLoad({ state: 'laden' })
    void fn().then((r) => {
      if (r.ok) setLoad({ state: 'klaar', value: r.value })
      else if (isReconnect(r.error)) onExpired()
      else setLoad({ state: 'fout', error: r.error })
    })
  }, [fn, onExpired])
  useEffect(run, [run])
  return [load, run, (value: T) => setLoad({ state: 'klaar', value })]
}

const sameRef = (a: DocRef, b: DocRef): boolean => a.driveId === b.driveId && a.itemId === b.itemId

function DocsHome({ onExpired }: { onExpired: () => void }) {
  const [libraries, reloadLibraries] = useLoad(api.docsLibraries, onExpired)
  const [recent] = useLoad(api.docsRecent, onExpired)
  const [changed] = useLoad(api.docsChanged, onExpired)
  const [pinned, , setPinned] = useLoad(api.docsPinned, onExpired)
  const [text, setText] = useState('')
  const [libs, setLibs] = useState<string[]>([])
  const [kinds, setKinds] = useState<FileKind[]>([])
  const [results, setResults] = useState<Load<DocItem[]> | null>(null)
  const [browse, setBrowse] = useState<{ library: Library; trail: { itemId: string | null; name: string }[] } | null>(null)
  const act = useAction()
  const toast = useToast()

  // Zoeken 300 ms na de laatste toetsaanslag; alleen het antwoord op de laatste zoekopdracht telt.
  const seq = useRef(0)
  useEffect(() => {
    const q = text.trim()
    if (!q) {
      setResults(null)
      return
    }
    const mine = ++seq.current
    const t = setTimeout(() => {
      setResults({ state: 'laden' })
      void api.docsSearch({ text: q, libraries: libs, kinds }).then((r) => {
        if (mine !== seq.current) return
        if (r.ok) setResults({ state: 'klaar', value: r.value })
        else if (isReconnect(r.error)) onExpired()
        else setResults({ state: 'fout', error: r.error })
      })
    }, 300)
    return () => clearTimeout(t)
  }, [text, libs, kinds, onExpired])

  const pinnedList = pinned.state === 'klaar' ? pinned.value : []
  const isPinned = (d: DocRef): boolean => pinnedList.some((p) => sameRef(p, d))

  const actions: RowActions = {
    open: (d) => void act(() => unwrap(api.docsOpen(d)).then((how) => toast(how === 'lokaal' ? `${d.name} geopend.` : `${d.name} geopend in je browser.`))),
    openFolder: (d) => void act(() => unwrap(api.docsOpenFolder(d))),
    togglePin: (d) =>
      void act(async () => {
        const list = await unwrap(isPinned(d) ? api.docsUnpin(d) : api.docsPin(d))
        setPinned(list)
      }),
    isPinned
  }

  const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

  if (browse) return <Browser library={browse.library} trail={browse.trail} setTrail={(trail) => setBrowse({ ...browse, trail })} onClose={() => setBrowse(null)} actions={actions} onExpired={onExpired} />

  const libList = libraries.state === 'klaar' ? libraries.value : []

  return (
    <div className="docs">
      <div className="search search-lg">
        <Icon name="search" />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Zoek in ${libList.length ? libList.map((l) => l.name).join(', ') : 'de documenten'}…`}
          aria-label="Zoek in documenten"
          autoFocus
        />
        {text && (
          <button className="icon-btn" onClick={() => setText('')} aria-label="Zoekopdracht wissen">
            ×
          </button>
        )}
      </div>
      <div className="chips" role="group" aria-label="Filters">
        <button className={`chip ${libs.length === 0 ? 'on' : ''}`} onClick={() => setLibs([])}>
          Alles
        </button>
        {libList.map((l) => (
          <button key={l.id} className={`chip ${libs.includes(l.id) ? 'on' : ''}`} onClick={() => setLibs(toggle(libs, l.id))} aria-pressed={libs.includes(l.id)}>
            {l.name}
          </button>
        ))}
        <span className="chip-sep" />
        {TYPE_FILTERS.map((f) => (
          <button key={f.kind} className={`chip ${kinds.includes(f.kind) ? 'on' : ''}`} onClick={() => setKinds(toggle(kinds, f.kind))} aria-pressed={kinds.includes(f.kind)}>
            {f.label}
          </button>
        ))}
      </div>

      {results ? (
        <section className="card doc-list" aria-label="Zoekresultaten">
          {results.state === 'laden' && <p className="muted pad">Zoeken…</p>}
          {results.state === 'fout' && <p className="form-error pad">{results.error}</p>}
          {results.state === 'klaar' && results.value.length === 0 && <Empty>Niets gevonden voor "{text.trim()}". Probeer een ander woord of zet een filter uit.</Empty>}
          {results.state === 'klaar' && results.value.map((d) => <DocRow key={`${d.driveId}/${d.itemId}`} doc={d} actions={actions} />)}
        </section>
      ) : (
        <>
          {pinnedList.length > 0 && (
            <>
              <h3>Vastgepind</h3>
              <section className="card doc-list">
                {pinnedList.map((d) => (
                  <DocRow key={`${d.driveId}/${d.itemId}`} doc={d} actions={actions} />
                ))}
              </section>
            </>
          )}

          <h3>Mappen</h3>
          {libraries.state === 'laden' && <p className="muted">Mappen laden…</p>}
          {libraries.state === 'fout' && <Failed error={libraries.error} retry={reloadLibraries} />}
          {libraries.state === 'klaar' && libraries.value.length === 0 && (
            <div className="notice notice-warn">Er zijn nog geen SharePoint-mappen gevonden waar je toegang toe hebt. Kijk bij Deze pc → Microsoft 365.</div>
          )}
          <div className="lib-tiles">
            {libList.map((l) => (
              <button key={l.id} className="lib-tile" onClick={() => setBrowse({ library: l, trail: [{ itemId: null, name: l.name }] })}>
                <span className="lib-icon">
                  <Icon name="folder" />
                </span>
                <span className="lib-name">{l.name}</span>
                <span className="muted small">Map openen</span>
              </button>
            ))}
          </div>

          <div className="docs-cols">
            <section>
              <h3>Mijn recente bestanden</h3>
              <LoadedList load={recent} empty="Nog geen recente bestanden in deze mappen." actions={actions} />
            </section>
            <section>
              <h3>Pas gewijzigd in de mappen</h3>
              <LoadedList load={changed} empty="Nog geen wijzigingen gevonden." actions={actions} />
            </section>
          </div>
        </>
      )}
    </div>
  )
}

type RowActions = {
  open: (d: DocItem) => void
  openFolder: (d: DocItem) => void
  togglePin: (d: DocItem) => void
  isPinned: (d: DocRef) => boolean
}

function Failed({ error, retry }: { error: string; retry?: () => void }) {
  return (
    <div className="notice notice-danger row-between">
      <span>{error}</span>
      {retry && (
        <button className="btn btn-sm" onClick={retry}>
          Opnieuw proberen
        </button>
      )}
    </div>
  )
}

function LoadedList({ load, empty, actions }: { load: Load<DocItem[]>; empty: string; actions: RowActions }) {
  if (load.state === 'laden') return <p className="muted">Laden…</p>
  if (load.state === 'fout') return <Failed error={load.error} />
  if (!load.value.length) return <p className="muted">{empty}</p>
  return (
    <div className="card doc-list compact">
      {load.value.map((d) => (
        <DocRow key={`${d.driveId}/${d.itemId}`} doc={d} actions={actions} compact />
      ))}
    </div>
  )
}

function DocRow({ doc, actions, compact, onFolder }: { doc: DocItem; actions: RowActions; compact?: boolean; onFolder?: (d: DocItem) => void }) {
  const pinned = actions.isPinned(doc)
  const main = (): void => (doc.isFolder && onFolder ? onFolder(doc) : actions.open(doc))
  return (
    <div className="doc-row">
      <button className="doc-main" onClick={main} title={doc.isFolder ? `Map ${doc.name} openen` : `${doc.name} openen`}>
        <KindBadge kind={doc.kind} />
        <span className="doc-text">
          <span className="doc-name">{doc.name}</span>
          {!compact && doc.snippet && (
            <span className="doc-snippet">
              {doc.snippet.map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
            </span>
          )}
          <span className="doc-meta">
            {doc.location}
            {doc.modified && (
              <>
                {' · '}
                {when(doc.modified)}
                {doc.modifiedBy && !compact ? ` door ${doc.modifiedBy}` : ''}
              </>
            )}
          </span>
        </span>
      </button>
      <div className="doc-actions">
        {!compact && !doc.isFolder && (
          <button className="btn btn-sm" onClick={() => actions.openFolder(doc)} title="De map openen waarin dit bestand staat">
            Map
          </button>
        )}
        {!doc.isFolder && (
          <button className={`icon-btn pin ${pinned ? 'on' : ''}`} onClick={() => actions.togglePin(doc)} aria-label={pinned ? `${doc.name} losmaken` : `${doc.name} vastpinnen`} aria-pressed={pinned}>
            <Icon name="star" />
          </button>
        )}
      </div>
    </div>
  )
}

function Browser({
  library,
  trail,
  setTrail,
  onClose,
  actions,
  onExpired
}: {
  library: Library
  trail: { itemId: string | null; name: string }[]
  setTrail: (t: { itemId: string | null; name: string }[]) => void
  onClose: () => void
  actions: RowActions
  onExpired: () => void
}) {
  const here = trail[trail.length - 1]
  const fetchFolder = useCallback(() => api.docsList(library.id, here.itemId), [library.id, here.itemId])
  const [items, reload] = useLoad(fetchFolder, onExpired)
  return (
    <div className="docs">
      <nav className="crumbs" aria-label="Kruimelpad">
        <button className="link-btn" onClick={onClose}>
          Documenten
        </button>
        {trail.map((t, i) => (
          <span key={`${t.itemId}-${i}`} className="crumb">
            <span className="muted">›</span>
            {i === trail.length - 1 ? (
              <strong>{t.name}</strong>
            ) : (
              <button className="link-btn" onClick={() => setTrail(trail.slice(0, i + 1))}>
                {t.name}
              </button>
            )}
          </span>
        ))}
      </nav>
      <section className="card doc-list">
        {items.state === 'laden' && <p className="muted pad">Map laden…</p>}
        {items.state === 'fout' && <Failed error={items.error} retry={reload} />}
        {items.state === 'klaar' && items.value.length === 0 && <Empty>Deze map is leeg.</Empty>}
        {items.state === 'klaar' &&
          items.value.map((d) => (
            <DocRow key={d.itemId} doc={d} actions={actions} onFolder={(f) => setTrail([...trail, { itemId: f.itemId, name: f.name }])} />
          ))}
      </section>
    </div>
  )
}
