// Pure omzettingen tussen Microsoft Graph en het dashboard. Geen netwerk, dus goed te testen.
import path from 'node:path'
import type { Colleague, DocItem, DocSearchQuery, FileKind, Library, SnippetPart } from '../../shared/m365'

/** Het deel van een Graph-driveItem dat we gebruiken. */
export interface GraphDriveItem {
  id: string
  name?: string
  webUrl?: string
  lastModifiedDateTime?: string
  lastModifiedBy?: { user?: { displayName?: string } }
  parentReference?: { driveId?: string; id?: string; path?: string }
  file?: unknown
  folder?: unknown
}

export interface GraphUser {
  id: string
  displayName?: string | null
  jobTitle?: string | null
  department?: string | null
  mail?: string | null
  businessPhones?: string[] | null
  mobilePhone?: string | null
}

const EXT: Record<string, FileKind> = {
  doc: 'word', docx: 'word', docm: 'word', dotx: 'word', rtf: 'word', odt: 'word',
  xls: 'excel', xlsx: 'excel', xlsm: 'excel', csv: 'excel', ods: 'excel',
  ppt: 'powerpoint', pptx: 'powerpoint', ppsx: 'powerpoint', odp: 'powerpoint',
  pdf: 'pdf',
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image'
}

/** De extensies per filter, voor de zoekopdracht. */
export const KIND_EXTENSIONS: Record<FileKind, string[]> = {
  word: ['docx', 'doc', 'docm', 'dotx', 'rtf'],
  excel: ['xlsx', 'xls', 'xlsm', 'csv'],
  powerpoint: ['pptx', 'ppt', 'ppsx'],
  pdf: ['pdf'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'],
  folder: [],
  other: []
}

export function fileKind(name: string, isFolder: boolean): FileKind {
  if (isFolder) return 'folder'
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''
  return EXT[ext] ?? 'other'
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/**
 * De mappen tussen de bibliotheek en het item, uit parentReference.path
 * ("/drives/{id}/root:/Notulen/2026" → ["Notulen", "2026"]). Leeg als het item in de hoofdmap staat;
 * null als Graph geen pad meegaf (zoekresultaten).
 */
export function folderSegments(parentPath: string | undefined): string[] | null {
  if (parentPath === undefined) return null
  const i = parentPath.indexOf('root:')
  if (i < 0) return []
  return parentPath
    .slice(i + 'root:'.length)
    .split('/')
    .filter(Boolean)
    .map(safeDecode)
}

export function toDocItem(item: GraphDriveItem, library: Library): DocItem {
  const isFolder = !!item.folder
  const name = item.name ?? ''
  const segments = folderSegments(item.parentReference?.path)
  return {
    driveId: item.parentReference?.driveId ?? library.id,
    itemId: item.id,
    name,
    kind: fileKind(name, isFolder),
    isFolder,
    library: library.name,
    location: [library.name, ...(segments ?? [])].join(' › '),
    webUrl: item.webUrl ?? '',
    modified: item.lastModifiedDateTime ?? null,
    modifiedBy: item.lastModifiedBy?.user?.displayName ?? null
  }
}

/** Mappen eerst, daarna op naam (zoals Verkenner). */
export function sortForBrowsing(items: DocItem[]): DocItem[] {
  return [...items].sort((a, b) => (a.isFolder === b.isFolder ? a.name.localeCompare(b.name, 'nl', { numeric: true }) : a.isFolder ? -1 : 1))
}

/** Waar het bestand op deze pc staat als de bibliotheek gesynchroniseerd is. Null als het pad onbekend is. */
export function localPathFor(library: Library, parentPath: string | undefined, name: string, home: string): string | null {
  const segments = folderSegments(parentPath)
  if (segments === null) return null
  return path.join(home, 'Icares B.V', library.localFolder, ...segments, name)
}

/**
 * Microsofts samenvatting van een zoekresultaat ("…de <c0>offerte</c0> voor<ddd/>") als stukjes tekst,
 * met het zoekwoord gemarkeerd. Andere opmaak valt weg.
 */
export function snippetParts(summary: string | undefined): SnippetPart[] | undefined {
  if (!summary) return undefined
  const parts: SnippetPart[] = []
  const re = /<c0>(.*?)<\/c0>/gs
  let last = 0
  const plain = (s: string): string =>
    s
      .replace(/<ddd\/>/g, '…')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
  for (const m of summary.matchAll(re)) {
    if (m.index > last) parts.push({ text: plain(summary.slice(last, m.index)), hit: false })
    parts.push({ text: plain(m[1]), hit: true })
    last = m.index + m[0].length
  }
  if (last < summary.length) parts.push({ text: plain(summary.slice(last)), hit: false })
  const clean = parts.filter((p) => p.text.length > 0)
  return clean.length ? clean : undefined
}

/** Zoektekst die geen KQL-syntaxfouten kan veroorzaken. */
export function cleanSearchText(text: string): string {
  return text.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * De KQL-zoekopdracht: de zoektekst, beperkt tot de sites van de gekozen bibliotheken en eventueel tot bestandstypen.
 * We beperken op de site (die heeft geen spaties in de URL) en filteren daarna op drive-id.
 */
export function buildQueryString(text: string, libraries: Library[], kinds: FileKind[]): string {
  const sites = [...new Set(libraries.map((l) => l.siteUrl))]
  const parts = [text || 'IsDocument:true']
  if (sites.length) parts.push(`(${sites.map((s) => `path:"${s}"`).join(' OR ')})`)
  const exts = kinds.flatMap((k) => KIND_EXTENSIONS[k])
  if (exts.length) parts.push(`(${exts.map((e) => `filetype:${e}`).join(' OR ')})`)
  return parts.join(' ')
}

/** De aanvraag voor POST /search/query. */
export function buildSearchRequest(query: DocSearchQuery, libraries: Library[], options: { size?: number; newestFirst?: boolean } = {}) {
  const chosen = query.libraries.length ? libraries.filter((l) => query.libraries.includes(l.id)) : libraries
  return {
    requests: [
      {
        entityTypes: ['driveItem'],
        query: { queryString: buildQueryString(cleanSearchText(query.text), chosen, query.kinds) },
        from: 0,
        size: options.size ?? 25,
        ...(options.newestFirst ? { sortProperties: [{ name: 'lastModifiedDateTime', isDescending: true }] } : {})
      }
    ]
  }
}

export interface SearchHit {
  summary?: string
  resource: GraphDriveItem
}

/** De hits uit een /search/query-antwoord. */
export function searchHits(response: unknown): SearchHit[] {
  const r = response as { value?: { hitsContainers?: { hits?: SearchHit[] }[] }[] }
  return (r.value ?? []).flatMap((v) => (v.hitsContainers ?? []).flatMap((c) => c.hits ?? []))
}

/** "drives/{driveId}/items/{itemId}" uit /me/insights/used → losse id's. */
export function parseResourceId(id: string | undefined): { driveId: string; itemId: string } | null {
  const m = /^\/?drives\/([^/]+)\/items\/([^/]+)$/.exec(id ?? '')
  return m ? { driveId: m[1], itemId: m[2] } : null
}

/** Alleen echte collega's: met een e-mailadres en een naam. */
export function toColleague(u: GraphUser): Colleague | null {
  if (!u.mail || !u.displayName) return null
  return {
    id: u.id,
    name: u.displayName,
    jobTitle: u.jobTitle ?? '',
    department: u.department ?? '',
    mail: u.mail,
    phone: u.mobilePhone || u.businessPhones?.[0] || ''
  }
}

/** Het webadres voor een Teams-chat met iemand. */
export function teamsChatUrl(mail: string): string {
  return `https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(mail)}`
}
