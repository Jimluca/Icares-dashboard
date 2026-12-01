// De SharePoint-bibliotheken die het dashboard doorzoekt: vinden, controleren op toegang en lokaal terugvinden.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Library } from '../../shared/m365'
import { GraphError, type GraphClient } from './graph'

/** De sites die standaard meedoen. Directie kan via Deze pc worden toegevoegd. */
export const DEFAULT_SITES = ['Company', 'MT', 'Personeel']

interface GraphSite {
  id: string
  displayName?: string
  name?: string
  webUrl: string
}

interface GraphDrive {
  id: string
  name: string
  webUrl: string
}

/**
 * De vaste adressen van de sites bij Icares (naam op de site ≠ adres, bijv. Company = /sites/companysharepoint).
 * Rechtstreeks opvragen werkt ook als de zoekindex van Microsoft een site (nog) niet vindt.
 */
export const KNOWN_SITES: Record<string, string> = {
  company: 'icaresbvehv.sharepoint.com:/sites/companysharepoint',
  mt: 'icaresbvehv.sharepoint.com:/sites/mtsharepoint',
  personeel: 'icaresbvehv.sharepoint.com:/sites/personeelsharepoint',
  directie: 'icaresbvehv.sharepoint.com:/sites/directiesharepoint'
}

const SITE_FIELDS = '$select=id,displayName,name,webUrl'

const noAccess = (e: unknown): boolean => e instanceof GraphError && (e.code === 'forbidden' || e.code === 'notfound')

async function knownSite(graph: GraphClient, wanted: string): Promise<GraphSite | null> {
  const address = KNOWN_SITES[wanted]
  if (!address) return null
  try {
    return await graph.get<GraphSite>(`/sites/${address}?${SITE_FIELDS}`)
  } catch (e) {
    if (noAccess(e)) return null
    throw e
  }
}

async function searchSite(graph: GraphClient, name: string, wanted: string): Promise<GraphSite | null> {
  const r = await graph.get<{ value?: GraphSite[] }>(`/sites?search=${encodeURIComponent(name)}&${SITE_FIELDS}`)
  const sites = r.value ?? []
  return (
    sites.find((s) => (s.displayName ?? s.name ?? '').toLowerCase() === wanted) ??
    sites.find((s) => s.webUrl.toLowerCase().replace(/\/$/, '').endsWith(`/sites/${wanted}`)) ??
    null
  )
}

/** Zoekt sites (eerst op hun vaste adres, anders op naam) en geeft hun documentenbibliotheek. Sites zonder toegang vallen weg. */
export async function discoverLibraries(graph: GraphClient, names: string[]): Promise<Library[]> {
  const found: Library[] = []
  for (const name of names) {
    const wanted = name.trim().toLowerCase()
    if (!wanted) continue
    const site = (await knownSite(graph, wanted)) ?? (await searchSite(graph, name.trim(), wanted))
    if (!site) continue
    try {
      const drive = await graph.get<GraphDrive>(`/sites/${site.id}/drive?$select=id,name,webUrl`)
      const title = site.displayName ?? site.name ?? name.trim()
      found.push({ id: drive.id, name: title, siteUrl: site.webUrl.replace(/\/$/, ''), webUrl: drive.webUrl, localFolder: `${title} - ${drive.name}` })
    } catch (e) {
      if (noAccess(e)) continue
      throw e
    }
  }
  return found
}

/** Voegt gevonden bibliotheken toe aan de bestaande lijst (zelfde drive-id = bijwerken). */
export function mergeLibraries(current: Library[], found: Library[]): Library[] {
  const byId = new Map(current.map((l) => [l.id, l]))
  for (const l of found) byId.set(l.id, l)
  return [...byId.values()]
}

let accessCache: { key: string; at: number; libraries: Library[] } | null = null
const ACCESS_TTL_MS = 5 * 60 * 1000

/** De bibliotheken waar de ingelogde medewerker nu toegang toe heeft (5 minuten onthouden). */
export async function accessibleLibraries(graph: GraphClient, all: Library[], account: string): Promise<Library[]> {
  const key = `${account}|${all.map((l) => l.id).join(',')}`
  if (accessCache && accessCache.key === key && Date.now() - accessCache.at < ACCESS_TTL_MS) return accessCache.libraries
  const checks = await Promise.all(
    all.map(async (l) => {
      try {
        await graph.get(`/drives/${l.id}?$select=id`)
        return l
      } catch (e) {
        if (e instanceof GraphError && (e.code === 'forbidden' || e.code === 'notfound')) return null
        throw e
      }
    })
  )
  const libraries = checks.filter((l): l is Library => l !== null)
  accessCache = { key, at: Date.now(), libraries }
  return libraries
}

export function forgetAccess(): void {
  accessCache = null
}

function syncRoot(): string {
  return process.env.ICARES_SYNC_ROOT ?? path.join(os.homedir(), 'Icares B.V')
}

/**
 * De gesynchroniseerde map van een bibliotheek op deze pc, of null als die er niet is.
 * Valt terug op een map die begint met "<naam> - " (OneDrive gebruikt de taal van de site, bijv. "Documenten").
 */
export function localLibraryRoot(library: Library): string | null {
  const root = syncRoot()
  const exact = path.join(root, library.localFolder)
  if (fs.existsSync(exact)) return exact
  try {
    const match = fs.readdirSync(root).find((d) => d.toLowerCase().startsWith(`${library.name.toLowerCase()} - `))
    return match ? path.join(root, match) : null
  } catch {
    return null
  }
}
