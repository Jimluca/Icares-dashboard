import { useCallback, useEffect, useRef, useState } from 'react'
import { TYPE_FILTERS, type DocItem, type DocRef, type FileKind, type Library } from '../../shared/m365'
import type { Result } from '../../shared/types'
import { api, unwrap } from './api'
import { isReconnect, KindBadge, M365Gate, useM365Status, when } from './m365'
import { Empty, Icon, useAction, useToast } from './ui'

/** Documenten uit Company, MT en Personeel: zoeken, bladeren, recent en favorieten. */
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

type Crumb = { itemId: string | null; name: string }
/** Een scherm binnen Documenten: het overzicht, een map in een bibliotheek, of de favorieten. */
type View = { kind: 'home' } | { kind: 'map'; library: Library; trail: Crumb[] } | { kind: 'favorieten' }

function DocsHome({ onExpired }: { onExpired: () => void }) {
  const [libraries, reloadLibraries] = useLoad(api.docsLibraries, onExpired)
  const [recent] = useLoad(api.docsRecent, onExpired)
  const [changed] = useLoad(api.docsChanged, onExpired)
  const [pinned, , setPinned] = useLoad(api.docsPinned, onExpired)
  const [text, setText] = useState('')
  const [libs, setLibs] = useState<string[]>([])
  const [kinds, setKinds] = useState<FileKind[]>([])
  const [results, setResults] = useState<Load<DocItem[]> | null>(null)
  const [searching, setSearching] = useState(false)
  const act = useAction()
  const toast = useToast()

  // Waar je bent, met de weg ernaartoe: "Vorige" (of de terugknop van de muis, of Alt+←) gaat één stap terug.
  const [views, setViews] = useState<View[]>([{ kind: 'home' }])
  const view = views[views.length - 1]
  const go = useCallback((v: View) => setViews((vs) => [...vs, v]), [])
  const back = useCallback(() => setViews((vs) => (vs.length > 1 ? vs.slice(0, -1) : vs)), [])
  const home = useCallback(() => setViews([{ kind: 'home' }]), [])
  const canGoBack = views.length > 1
  useEffect(() => {
    if (!canGoBack) return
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
  }, [canGoBack, back])
  // Al geopende mappen meteen tonen bij teruggaan (en op de achtergrond verversen).
  const folderCache = useRef(new Map<string, DocItem[]>())

  // Zoeken 200 ms na de laatste toetsaanslag; alleen het antwoord op de laatste zoekopdracht telt.
  // De vorige resultaten blijven staan tot de nieuwe er zijn.
  const seq = useRef(0)
  useEffect(() => {
    const q = text.trim()
    const mine = ++seq.current
    if (!q) {
      setResults(null)
      setSearching(false)
      return
    }
    const t = setTimeout(() => {
      setSearching(true)
      setResults((prev) => (prev && prev.state === 'klaar' ? prev : { state: 'laden' }))
      void api.docsSearch({ text: q, libraries: libs, kinds }).then((r) => {
        if (mine !== seq.current) return
        setSearching(false)
        if (r.ok) setResults({ state: 'klaar', value: r.value })
        else if (isReconnect(r.error)) onExpired()
        else setResults({ state: 'fout', error: r.error })
      })
    }, 200)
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

  if (view.kind === 'map')
    return (
      <Browser
        library={view.library}
        trail={view.trail}
        go={(trail) => go({ ...view, trail })}
        onBack={back}
        onHome={home}
        cache={folderCache.current}
        actions={actions}
        onExpired={onExpired}
      />
    )
  if (view.kind === 'favorieten') return <Favorites load={pinned} onBack={back} onHome={home} actions={actions} />

  const libList = libraries.state === 'klaar' ? libraries.value : []

  return (
    <div className="docs">
      <div className="search search-lg">
        <Icon name="search" />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Zoek op naam of tekst in ${libList.length ? libList.map((l) => l.name).join(', ') : 'de documenten'}…`}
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
        <>
        <p className="search-status" aria-live="polite">
          {searching ? 'Zoeken…' : results.state === 'klaar' && results.value.length ? `${results.value.length} gevonden in naam en tekst` : ''}
        </p>
        <section className={`card doc-list ${searching && results.state === 'klaar' ? 'busy' : ''}`} aria-label="Zoekresultaten" aria-busy={searching}>
          {results.state === 'laden' && <p className="muted pad">Zoeken…</p>}
          {results.state === 'fout' && <p className="form-error pad">{results.error}</p>}
          {results.state === 'klaar' && results.value.length === 0 && <Empty>Niets gevonden voor "{text.trim()}". Probeer een ander woord of zet een filter uit.</Empty>}
          {results.state === 'klaar' && results.value.map((d) => <DocRow key={`${d.driveId}/${d.itemId}`} doc={d} actions={actions} />)}
        </section>
        </>
      ) : (
        <>
          <h3>Mappen</h3>
          {libraries.state === 'laden' && <p className="muted">Mappen laden…</p>}
          {libraries.state === 'fout' && <Failed error={libraries.error} retry={reloadLibraries} />}
          {libraries.state === 'klaar' && libraries.value.length === 0 && (
            <div className="notice notice-warn">
              Er zijn nog geen SharePoint-mappen gevonden waar je toegang toe hebt. Gekoppeld met een ander account dan je eigen werkaccount? Ontkoppel bij Deze pc → Microsoft 365 en koppel opnieuw.
            </div>
          )}
          <div className="lib-tiles">
            <button className="lib-tile fav-tile" onClick={() => go({ kind: 'favorieten' })}>
              <span className="lib-icon">
                <Icon name="star" />
              </span>
              <span className="lib-name">Favorieten</span>
              <span className="muted small">{pinnedList.length ? `${pinnedList.length} ${pinnedList.length === 1 ? 'document' : 'documenten'}` : 'Nog leeg'}</span>
            </button>
            {libList.map((l) => (
              <button key={l.id} className="lib-tile" onClick={() => go({ kind: 'map', library: l, trail: [{ itemId: null, name: l.name }] })}>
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

/** Gevonden in de tekst: het gemarkeerde zoekwoord staat niet in de bestandsnaam. */
function foundInText(doc: DocItem): boolean {
  const hits = (doc.snippet ?? []).filter((p) => p.hit).map((p) => p.text.trim().toLowerCase())
  const name = doc.name.toLowerCase()
  return hits.length > 0 && hits.every((h) => !name.includes(h))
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
            {!compact && foundInText(doc) && <span className="doc-tag">in de tekst</span>}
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
          <button
            className={`icon-btn pin ${pinned ? 'on' : ''}`}
            onClick={() => actions.togglePin(doc)}
            aria-label={pinned ? `${doc.name} uit favorieten halen` : `${doc.name} aan favorieten toevoegen`}
            title={pinned ? 'Uit favorieten halen' : 'Aan favorieten toevoegen'}
            aria-pressed={pinned}
          >
            <Icon name="star" />
          </button>
        )}
      </div>
    </div>
  )
}

/** De map Favorieten: alle documenten met een ster, op naam. */
function Favorites({ load, onBack, onHome, actions }: { load: Load<DocItem[]>; onBack: () => void; onHome: () => void; actions: RowActions }) {
  const items = load.state === 'klaar' ? [...load.value].sort((a, b) => a.name.localeCompare(b.name, 'nl', { numeric: true })) : []
  return (
    <div className="docs">
      <DocsNav onBack={onBack} onHome={onHome} trail={['Favorieten']} />
      <section className="card doc-list" aria-label="Favorieten">
        {load.state === 'laden' && <p className="muted pad">Favorieten laden…</p>}
        {load.state === 'fout' && <Failed error={load.error} />}
        {load.state === 'klaar' && items.length === 0 && <Empty>Nog geen favorieten. Klik op de ster achter een document om het hier te bewaren.</Empty>}
        {items.map((d) => (
          <DocRow key={`${d.driveId}/${d.itemId}`} doc={d} actions={actions} />
        ))}
      </section>
    </div>
  )
}

/** "Vorige" en het kruimelpad boven een map of de favorieten. */
function DocsNav({ onBack, onHome, trail, onCrumb }: { onBack: () => void; onHome: () => void; trail: string[]; onCrumb?: (i: number) => void }) {
  return (
    <div className="docs-nav">
      <button className="btn btn-sm back-btn" onClick={onBack} title="Terug naar de vorige pagina (Alt+←)">
        <Icon name="back" />
        Vorige
      </button>
      <nav className="crumbs" aria-label="Kruimelpad">
        <button className="link-btn" onClick={onHome}>
          Documenten
        </button>
        {trail.map((name, i) => (
          <span key={i} className="crumb">
            <span className="muted">›</span>
            {i === trail.length - 1 || !onCrumb ? (
              <strong>{name}</strong>
            ) : (
              <button className="link-btn" onClick={() => onCrumb(i)}>
                {name}
              </button>
            )}
          </span>
        ))}
      </nav>
    </div>
  )
}

function Browser({
  library,
  trail,
  go,
  onBack,
  onHome,
  cache,
  actions,
  onExpired
}: {
  library: Library
  trail: Crumb[]
  go: (t: Crumb[]) => void
  onBack: () => void
  onHome: () => void
  cache: Map<string, DocItem[]>
  actions: RowActions
  onExpired: () => void
}) {
  const here = trail[trail.length - 1]
  const cacheKey = `${library.id}/${here.itemId ?? ''}`
  const [items, setItems] = useState<Load<DocItem[]>>({ state: 'laden' })
  const load = useCallback(() => {
    const cached = cache.get(cacheKey)
    setItems(cached ? { state: 'klaar', value: cached } : { state: 'laden' })
    let live = true
    void api.docsList(library.id, here.itemId).then((r) => {
      if (!live) return
      if (r.ok) {
        cache.set(cacheKey, r.value)
        setItems({ state: 'klaar', value: r.value })
      } else if (isReconnect(r.error)) onExpired()
      else if (!cached) setItems({ state: 'fout', error: r.error })
    })
    return () => {
      live = false
    }
  }, [cache, cacheKey, library.id, here.itemId, onExpired])
  useEffect(load, [load])
  return (
    <div className="docs">
      <DocsNav onBack={onBack} onHome={onHome} trail={trail.map((t) => t.name)} onCrumb={(i) => go(trail.slice(0, i + 1))} />
      <section className="card doc-list">
        {items.state === 'laden' && <p className="muted pad">Map laden…</p>}
        {items.state === 'fout' && <Failed error={items.error} retry={load} />}
        {items.state === 'klaar' && items.value.length === 0 && <Empty>Deze map is leeg.</Empty>}
        {items.state === 'klaar' &&
          items.value.map((d) => <DocRow key={d.itemId} doc={d} actions={actions} onFolder={(f) => go([...trail, { itemId: f.itemId, name: f.name }])} />)}
      </section>
    </div>
  )
}
