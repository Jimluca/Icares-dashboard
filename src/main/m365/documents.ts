// Documenten: zoeken, bladeren, recent, pas gewijzigd en openen (lokaal als het kan, anders in de browser).
import fs from 'node:fs'
import path from 'node:path'
import type { DocItem, DocRef, DocSearchQuery, Library } from '../../shared/m365'
import type { GraphClient } from './graph'
import { localLibraryRoot } from './libraries'
import { buildSearchRequest, completeFromHit, folderSegments, parseResourceId, searchHits, snippetParts, sortForBrowsing, toDocItem, type GraphDriveItem } from './mapping'

const ITEM_FIELDS = 'id,name,webUrl,lastModifiedDateTime,lastModifiedBy,parentReference,file,folder'
const LIST_LIMIT = 10

export const key = (r: DocRef): string => `${r.driveId}/${r.itemId}`

function libraryFor(libraries: Library[], driveId: string): Library {
  const lib = libraries.find((l) => l.id === driveId)
  if (!lib) throw new Error('Deze map hoort niet bij de bibliotheken van het dashboard, of je hebt er geen toegang toe.')
  return lib
}

/**
 * Haalt items in groepjes van 20 op via /$batch (de groepjes tegelijk), zodat we het pad en de wijziginfo hebben.
 * Items die niet meer bestaan (404) komen in `missing`.
 */
export async function fetchItems(graph: GraphClient, refs: DocRef[], missing?: Set<string>): Promise<Map<string, GraphDriveItem>> {
  const out = new Map<string, GraphDriveItem>()
  const unique = [...new Map(refs.map((r) => [key(r), r])).values()]
  const chunks: DocRef[][] = []
  for (let i = 0; i < unique.length; i += 20) chunks.push(unique.slice(i, i + 20))
  await Promise.all(
    chunks.map(async (chunk) => {
      const r = await graph.post<{ responses?: { id: string; status: number; body?: GraphDriveItem }[] }>('/$batch', {
        requests: chunk.map((ref, n) => ({ id: String(n), method: 'GET', url: `/drives/${ref.driveId}/items/${ref.itemId}?$select=${ITEM_FIELDS}` }))
      })
      for (const res of r.responses ?? []) {
        const ref = chunk[Number(res.id)]
        if (ref && res.status >= 200 && res.status < 300 && res.body) out.set(key(ref), res.body)
        else if (ref && res.status === 404) missing?.add(key(ref))
      }
    })
  )
  return out
}

/** Zoekresultaten compleet maken: meestal volgt alles uit het resultaat zelf, alleen de rest via /$batch. */
async function completeHits<T extends DocRef & { lib: Library; resource: GraphDriveItem }>(
  graph: GraphClient,
  matched: T[]
): Promise<{ item: (m: T) => GraphDriveItem; fetched: number }> {
  const direct = new Map<string, GraphDriveItem>()
  for (const m of matched) {
    const item = completeFromHit(m.resource, m.lib)
    if (item) direct.set(key(m), item)
  }
  const rest = matched.filter((m) => !direct.has(key(m)))
  const full = rest.length ? await fetchItems(graph, rest) : new Map<string, GraphDriveItem>()
  return { item: (m) => direct.get(key(m)) ?? full.get(key(m)) ?? m.resource, fetched: rest.length }
}

function hitToItem(hit: GraphDriveItem, libraries: Library[]): (DocRef & { lib: Library }) | null {
  const driveId = hit.parentReference?.driveId
  const lib = libraries.find((l) => l.id === driveId)
  return lib ? { driveId: lib.id, itemId: hit.id, lib } : null
}

export interface SearchStats {
  hits: number
  /** Hoeveel resultaten nog via /$batch moesten */
  fetched: number
}

export async function search(graph: GraphClient, libraries: Library[], query: DocSearchQuery, stats?: SearchStats): Promise<DocItem[]> {
  if (!query.text.trim() || !libraries.length) return []
  const hits = searchHits(await graph.post('/search/query', buildSearchRequest(query, libraries)))
  const matched = hits.flatMap((h) => {
    const m = hitToItem(h.resource, libraries)
    return m ? [{ ...m, resource: h.resource, summary: h.summary }] : []
  })
  const { item, fetched } = await completeHits(graph, matched)
  if (stats) Object.assign(stats, { hits: matched.length, fetched })
  return matched.map((m) => ({ ...toDocItem(item(m), m.lib), snippet: snippetParts(m.summary) }))
}

export async function changed(graph: GraphClient, libraries: Library[]): Promise<DocItem[]> {
  if (!libraries.length) return []
  const hits = searchHits(await graph.post('/search/query', buildSearchRequest({ text: '', libraries: [], kinds: [] }, libraries, { size: 30, newestFirst: true })))
  const matched = hits
    .filter((h) => !h.resource.folder)
    .flatMap((h) => {
      const m = hitToItem(h.resource, libraries)
      return m ? [{ ...m, resource: h.resource }] : []
    })
    .slice(0, LIST_LIMIT)
  const { item } = await completeHits(graph, matched)
  return matched.map((m) => toDocItem(item(m), m.lib)).filter((d) => d.name && !d.isFolder)
}

interface InsightUsed {
  resourceReference?: { id?: string }
  lastUsed?: { lastAccessedDateTime?: string }
}

export async function recent(graph: GraphClient, libraries: Library[]): Promise<DocItem[]> {
  if (!libraries.length) return []
  const r = await graph.get<{ value?: InsightUsed[] }>('/me/insights/used?$top=50')
  const refs: (DocRef & { lib: Library })[] = []
  for (const u of r.value ?? []) {
    const ref = parseResourceId(u.resourceReference?.id)
    const lib = ref && libraries.find((l) => l.id === ref.driveId)
    if (ref && lib && !refs.some((x) => key(x) === key(ref))) refs.push({ ...ref, lib })
    if (refs.length >= LIST_LIMIT) break
  }
  const full = await fetchItems(graph, refs)
  return refs.flatMap((r) => {
    const item = full.get(key(r))
    return item ? [toDocItem(item, r.lib)] : []
  })
}

export async function list(graph: GraphClient, libraries: Library[], driveId: string, itemId: string | null): Promise<DocItem[]> {
  const lib = libraryFor(libraries, driveId)
  const base = itemId ? `/drives/${driveId}/items/${itemId}/children` : `/drives/${driveId}/root/children`
  let url: string | undefined = `${base}?$select=${ITEM_FIELDS}&$top=200`
  const items: DocItem[] = []
  while (url && items.length < 1000) {
    const page: { value?: GraphDriveItem[]; '@odata.nextLink'?: string } = await graph.get(url)
    items.push(...(page.value ?? []).map((i) => toDocItem(i, lib)))
    url = page['@odata.nextLink']
  }
  return sortForBrowsing(items)
}

/** Eén item opnieuw ophalen (nooit vertrouwen op wat het scherm meestuurt). */
export async function getItem(graph: GraphClient, libraries: Library[], ref: DocRef): Promise<{ item: GraphDriveItem; lib: Library }> {
  const lib = libraryFor(libraries, ref.driveId)
  const item = await graph.get<GraphDriveItem>(`/drives/${ref.driveId}/items/${ref.itemId}?$select=${ITEM_FIELDS}`)
  return { item, lib }
}

/** Het bestand op deze pc, als de bibliotheek gesynchroniseerd is en het bestand er staat. */
export function localFileFor(lib: Library, item: GraphDriveItem): string | null {
  const root = localLibraryRoot(lib)
  const segments = folderSegments(item.parentReference?.path)
  if (!root || segments === null || !item.name) return null
  const full = path.join(root, ...segments, item.name)
  return fs.existsSync(full) ? full : null
}

/** De map op deze pc waarin het item staat, als die bestaat. */
export function localFolderFor(lib: Library, item: GraphDriveItem): string | null {
  const root = localLibraryRoot(lib)
  const segments = folderSegments(item.parentReference?.path)
  if (!root || segments === null) return null
  const full = path.join(root, ...segments)
  return fs.existsSync(full) ? full : null
}
