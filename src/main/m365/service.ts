// Alles wat de schermen over Microsoft 365 kunnen vragen. Elke aanroep komt via index.ts, ná need().
import fs from 'node:fs'
import { app, shell } from 'electron'
import type { Colleague, ContactWay, DocItem, DocRef, DocSearchQuery, Library, M365Status } from '../../shared/m365'
import { loadSettings, updateM365 } from '../settings'
import * as auth from './auth'
import { colleaguePhoto, forgetColleagues, listColleagues } from './colleagues'
import * as docs from './documents'
import { createGraph, isTestMode, type GraphClient } from './graph'
import { accessibleLibraries, DEFAULT_SITES, discoverLibraries, forgetAccess, mergeLibraries } from './libraries'
import { teamsChatUrl, toDocItem, type GraphDriveItem } from './mapping'

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_PINNED = 200

function config(): auth.M365Config {
  const m = loadSettings().m365
  return { clientId: m.clientId, tenantId: m.tenantId }
}

const graph: GraphClient = createGraph(() => auth.token(config()))

// ---------- openen ----------

/** In tests schrijven we op wat er geopend zou worden, in plaats van echt iets te openen. */
function testLog(line: string): boolean {
  const log = process.env.ICARES_OPEN_LOG
  if (!isTestMode() || !log) return false
  fs.appendFileSync(log, `${line}\n`)
  return true
}

async function openLocal(p: string): Promise<void> {
  if (testLog(`lokaal ${p}`)) return
  const error = await shell.openPath(p)
  if (error) throw new Error(`Openen lukte niet: ${error}`)
}

async function openWeb(url: string): Promise<void> {
  const u = new URL(url)
  const allowed = (u.protocol === 'https:' && u.hostname.endsWith('.sharepoint.com')) || (isTestMode() && u.hostname === '127.0.0.1')
  if (!allowed) throw new Error('Dit adres hoort niet bij SharePoint en wordt niet geopend.')
  if (testLog(`browser ${url}`)) return
  await shell.openExternal(u.toString())
}

// ---------- koppeling ----------

export async function status(): Promise<M365Status> {
  const cfg = config()
  const configured = !!cfg.clientId && !!cfg.tenantId
  const account = configured ? await auth.currentAccount(cfg).catch(() => null) : null
  return { configured, connected: !!account, account: account ?? undefined, clientId: cfg.clientId, tenantId: cfg.tenantId }
}

export async function configure(clientId: string, tenantId: string): Promise<M365Status> {
  const c = clientId.trim()
  const t = tenantId.trim()
  if (!GUID.test(c) || !GUID.test(t)) throw new Error('Vul de toepassings-id (client) en de map-id (tenant) in zoals Entra ze toont: 8-4-4-4-12 tekens.')
  const old = config()
  if (old.clientId !== c || old.tenantId !== t) {
    if (old.clientId && old.tenantId) await auth.disconnect(old).catch(() => undefined)
    auth.resetClient()
    forgetAccess()
    forgetColleagues()
    forgetSearches()
    updateM365((m) => ({ ...m, clientId: c, tenantId: t, libraries: [] }))
  }
  return status()
}

export async function connect(): Promise<M365Status> {
  const cfg = config()
  if (!cfg.clientId || !cfg.tenantId) throw new Error('Microsoft 365 is nog niet ingesteld. Vul eerst de twee ID\'s in bij Deze pc.')
  await auth.connect(cfg)
  forgetAccess()
  forgetColleagues()
  forgetSearches()
  // Bij elke koppeling opnieuw zoeken: de standaardsites én de sites die al in de lijst stonden (bijv. Directie).
  const current = loadSettings().m365.libraries
  const names = [...new Set([...DEFAULT_SITES, ...current.map((l) => l.name)])]
  const found = await discoverLibraries(graph, names)
  updateM365((m) => ({ ...m, libraries: mergeLibraries(m.libraries, found) }))
  return status()
}

export async function disconnect(): Promise<M365Status> {
  await auth.disconnect(config())
  forgetAccess()
  forgetColleagues()
  forgetSearches()
  return status()
}

// ---------- bibliotheken ----------

async function libraries(): Promise<Library[]> {
  const cfg = config()
  return accessibleLibraries(graph, loadSettings().m365.libraries, await auth.accountKey(cfg))
}

export async function listLibraries(): Promise<Library[]> {
  return libraries()
}

/** Alle ingestelde bibliotheken, ook die waar deze medewerker geen toegang toe heeft (voor Deze pc). */
export function configuredLibraries(): Library[] {
  return loadSettings().m365.libraries
}

export async function addLibrary(siteName: string): Promise<Library[]> {
  const found = await discoverLibraries(graph, [siteName])
  if (!found.length) throw new Error(`Geen SharePoint-site "${siteName.trim()}" gevonden, of je hebt er geen toegang toe.`)
  forgetAccess()
  return updateM365((m) => ({ ...m, libraries: mergeLibraries(m.libraries, found) })).libraries
}

export function removeLibrary(driveId: string): Library[] {
  forgetAccess()
  return updateM365((m) => ({ ...m, libraries: m.libraries.filter((l) => l.id !== driveId) })).libraries
}

// ---------- documenten ----------

// Recente zoekopdrachten 2 minuten onthouden: terug-typen of een filter weer uitzetten is dan direct klaar.
const SEARCH_TTL_MS = 2 * 60 * 1000
const SEARCH_CACHE_MAX = 50
const searchCache = new Map<string, { at: number; items: DocItem[] }>()

function forgetSearches(): void {
  searchCache.clear()
}

export async function search(query: DocSearchQuery): Promise<DocItem[]> {
  const started = Date.now()
  const clean: DocSearchQuery = {
    text: String(query.text ?? '').slice(0, 200),
    libraries: Array.isArray(query.libraries) ? query.libraries.map(String) : [],
    kinds: Array.isArray(query.kinds) ? query.kinds : []
  }
  const libs = await libraries()
  const cacheKey = JSON.stringify([await auth.accountKey(config()), libs.map((l) => l.id), clean.text.trim().toLowerCase(), [...clean.libraries].sort(), [...clean.kinds].sort()])
  const cached = searchCache.get(cacheKey)
  if (cached && Date.now() - cached.at < SEARCH_TTL_MS) return cached.items
  const stats: docs.SearchStats = { hits: 0, fetched: 0 }
  const items = await docs.search(graph, libs, clean, stats)
  searchCache.delete(cacheKey)
  searchCache.set(cacheKey, { at: Date.now(), items })
  if (searchCache.size > SEARCH_CACHE_MAX) searchCache.delete(searchCache.keys().next().value!)
  // Alleen tijdens ontwikkelen: hoe snel was het (geen bestandsnamen of zoekwoorden)
  if (!app.isPackaged) console.log(`[zoeken] ${Date.now() - started} ms, ${stats.hits} resultaten, ${stats.fetched} via $batch`)
  return items
}

export async function list(driveId: string, itemId: string | null): Promise<DocItem[]> {
  const item = itemId ? String(itemId) : null
  // Komt in een Graph-adres terecht: alleen de tekens die Microsoft in id's gebruikt.
  if (item !== null && !/^[\w!.-]+$/.test(item)) throw new Error('Onbekende map.')
  return docs.list(graph, await libraries(), String(driveId), item)
}

export async function recent(): Promise<DocItem[]> {
  return docs.recent(graph, await libraries())
}

export async function changed(): Promise<DocItem[]> {
  return docs.changed(graph, await libraries())
}

export async function open(ref: DocRef): Promise<'lokaal' | 'browser'> {
  const { item, lib } = await docs.getItem(graph, await libraries(), ref)
  const local = docs.localFileFor(lib, item)
  if (local) {
    await openLocal(local)
    return 'lokaal'
  }
  if (!item.webUrl) throw new Error('Microsoft gaf geen adres voor dit bestand.')
  await openWeb(item.webUrl)
  return 'browser'
}

export async function openFolder(ref: DocRef): Promise<'lokaal' | 'browser'> {
  const libs = await libraries()
  const { item, lib } = await docs.getItem(graph, libs, ref)
  const local = docs.localFolderFor(lib, item)
  if (local) {
    await openLocal(local)
    return 'lokaal'
  }
  const parentId = item.parentReference?.id
  const parent = parentId ? (await docs.getItem(graph, libs, { driveId: ref.driveId, itemId: parentId })).item : null
  await openWeb(parent?.webUrl ?? lib.webUrl)
  return 'browser'
}

// ---------- favorieten (in de instellingen heet dit nog "pinned") ----------

async function pinnedKey(): Promise<string> {
  return auth.accountKey(config())
}

function storedFavorites(k: string, libs: Library[]): DocItem[] {
  const ids = new Set(libs.map((l) => l.id))
  return (loadSettings().m365.pinned[k] ?? []).filter((d) => ids.has(d.driveId))
}

/** De favorieten, bijgewerkt met de huidige naam, plek en wijzigdatum. Verwijderde bestanden vallen weg. */
export async function pinned(): Promise<DocItem[]> {
  const libs = await libraries()
  const k = await pinnedKey()
  const stored = storedFavorites(k, libs)
  if (!stored.length) return []
  const missing = new Set<string>()
  let full: Map<string, GraphDriveItem>
  try {
    full = await docs.fetchItems(graph, stored, missing)
  } catch {
    return stored // geen verbinding: dan de bewaarde gegevens
  }
  const fresh = new Map<string, DocItem>()
  for (const d of stored) {
    const item = full.get(docs.key(d))
    const lib = libs.find((l) => l.id === d.driveId)
    if (item && lib && !item.folder) fresh.set(docs.key(d), toDocItem(item, lib))
  }
  updateM365((m) => ({
    ...m,
    pinned: { ...m.pinned, [k]: (m.pinned[k] ?? []).flatMap((d) => (missing.has(docs.key(d)) ? [] : [fresh.get(docs.key(d)) ?? d])) }
  }))
  return stored.flatMap((d) => (missing.has(docs.key(d)) ? [] : [fresh.get(docs.key(d)) ?? d]))
}

export async function pin(ref: DocRef): Promise<DocItem[]> {
  const { item, lib } = await docs.getItem(graph, await libraries(), ref)
  const doc = toDocItem(item, lib)
  const k = await pinnedKey()
  updateM365((m) => {
    const rest = (m.pinned[k] ?? []).filter((d) => !(d.driveId === doc.driveId && d.itemId === doc.itemId))
    return { ...m, pinned: { ...m.pinned, [k]: [doc, ...rest].slice(0, MAX_PINNED) } }
  })
  return storedFavorites(k, await libraries())
}

export async function unpin(ref: DocRef): Promise<DocItem[]> {
  const k = await pinnedKey()
  updateM365((m) => ({ ...m, pinned: { ...m.pinned, [k]: (m.pinned[k] ?? []).filter((d) => !(d.driveId === ref.driveId && d.itemId === ref.itemId)) } }))
  return storedFavorites(k, await libraries())
}

// ---------- wie is wie ----------

export async function colleagues(): Promise<Colleague[]> {
  return listColleagues(graph, await auth.accountKey(config()))
}

export async function photo(id: string): Promise<string | null> {
  return colleaguePhoto(graph, String(id))
}

/** Mailen, bellen of chatten. De gegevens komen uit het adresboek, niet uit het scherm. */
export async function contact(id: string, way: ContactWay): Promise<void> {
  const c = (await colleagues()).find((x) => x.id === id)
  if (!c) throw new Error('Onbekende collega.')
  let url: string
  if (way === 'mail') url = `mailto:${c.mail}`
  else if (way === 'call') {
    const phone = c.phone.replace(/[^\d+]/g, '')
    if (!phone) throw new Error(`Van ${c.name} is geen telefoonnummer bekend.`)
    url = `tel:${phone}`
  } else url = teamsChatUrl(c.mail)
  if (testLog(`${way} ${url}`)) return
  await shell.openExternal(url)
}
