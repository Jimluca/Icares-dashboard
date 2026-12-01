// Documenten: zoeken, bladeren, recent, pas gewijzigd en openen (lokaal als het kan, anders in de browser).
import fs from 'node:fs'
import path from 'node:path'
import type { DocItem, DocRef, DocSearchQuery, Library } from '../../shared/m365'
import type { GraphClient } from './graph'
import { localLibraryRoot } from './libraries'
import { buildSearchRequest, folderSegments, parseResourceId, searchHits, snippetParts, sortForBrowsing, toDocItem, type GraphDriveItem } from './mapping'

const ITEM_FIELDS = 'id,name,webUrl,lastModifiedDateTime,lastModifiedBy,parentReference,file,folder'
const LIST_LIMIT = 10

const key = (r: DocRef): string => `${r.driveId}/${r.itemId}`

function libraryFor(libraries: Library[], driveId: string): Library {
  const lib = libraries.find((l) => l.id === driveId)
  if (!lib) throw new Error('Deze map hoort niet bij de bibliotheken van het dashboard, of je hebt er geen toegang toe.')
  return lib
}

/** Haalt items in groepjes van 20 op via /$batch, zodat we het pad en de wijziginfo hebben. */
export async function fetchItems(graph: GraphClient, refs: DocRef[]): Promise<Map<string, GraphDriveItem>> {
  const out = new Map<string, GraphDriveItem>()
  const unique = [...new Map(refs.map((r) => [key(r), r])).values()]
  for (let i = 0; i < unique.length; i += 20) {
    const chunk = unique.slice(i, i + 20)
    const r = await graph.post<{ responses?: { id: string; status: number; body?: GraphDriveItem }[] }>('/$batch', {
      requests: chunk.map((ref, n) => ({ id: String(n), method: 'GET', url: `/drives/${ref.driveId}/items/${ref.itemId}?$select=${ITEM_FIELDS}` }))
    })
    for (const res of r.responses ?? []) {
      const ref = chunk[Number(res.id)]
      if (ref && res.status >= 200 && res.status < 300 && res.body) out.set(key(ref), res.body)
    }
  }
  return out
}

function hitToItem(hit: GraphDriveItem, libraries: Library[]): (DocRef & { lib: Library }) | null {
  const driveId = hit.parentReference?.driveId
  const lib = libraries.find((l) => l.id === driveId)
  return lib ? { driveId: lib.id, itemId: hit.id, lib } : null
}

export async function search(graph: GraphClient, libraries: Library[], query: DocSearchQuery): Promise<DocItem[]> {
  if (!query.text.trim() || !libraries.length) return []
  const hits = searchHits(await graph.post('/search/query', buildSearchRequest(query, libraries)))
  const matched = hits.flatMap((h) => {
    const m = hitToItem(h.resource, libraries)
    return m ? [{ ...m, hit: h }] : []
  })
  const full = await fetchItems(graph, matched)
  return matched.map((m) => ({ ...toDocItem(full.get(key(m)) ?? m.hit.resource, m.lib), snippet: snippetParts(m.hit.summary) }))
}

export async function changed(graph: GraphClient, libraries: Library[]): Promise<DocItem[]> {
  if (!libraries.length) return []
  const hits = searchHits(await graph.post('/search/query', buildSearchRequest({ text: '', libraries: [], kinds: [] }, libraries, { size: 30, newestFirst: true })))
  const matched = hits
    .filter((h) => !h.resource.folder)
    .flatMap((h) => {
      const m = hitToItem(h.resource, libraries)
      return m ? [m] : []
    })
    .slice(0, LIST_LIMIT)
  const full = await fetchItems(graph, matched)
  return matched.map((m) => toDocItem(full.get(key(m)) ?? { id: m.itemId }, m.lib)).filter((d) => d.name)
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
