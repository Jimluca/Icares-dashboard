// Mailvoorkeuren per dashboardgebruiker op deze pc (geen geheimen): laatst gekozen mailbox en handtekeningen.
// Apart van settings.json, zodat "Deze pc" opslaan er niets aan verandert.
import fs from 'node:fs'
import path from 'node:path'
import { settingsPath } from '../paths'

interface Voorkeuren {
  /** userId → id van de mailbox (kluisvermelding) */
  laatsteVan: Record<string, string>
  /** userId → mailboxadres → handtekening */
  handtekeningen: Record<string, Record<string, string>>
}

export const voorkeurenPad = (): string => path.join(path.dirname(settingsPath()), 'mail.json')

function lees(bestand: string): Voorkeuren {
  try {
    const v = JSON.parse(fs.readFileSync(bestand, 'utf8')) as Partial<Voorkeuren>
    return { laatsteVan: { ...(v.laatsteVan ?? {}) }, handtekeningen: { ...(v.handtekeningen ?? {}) } }
  } catch {
    return { laatsteVan: {}, handtekeningen: {} }
  }
}

function schrijf(bestand: string, v: Voorkeuren): void {
  fs.mkdirSync(path.dirname(bestand), { recursive: true })
  fs.writeFileSync(bestand, JSON.stringify(v, null, 2), 'utf8')
}

export function voorkeurenVan(userId: string, bestand = voorkeurenPad()): { laatsteVan?: string; handtekeningen: Record<string, string> } {
  const v = lees(bestand)
  return { laatsteVan: v.laatsteVan[userId], handtekeningen: { ...(v.handtekeningen[userId] ?? {}) } }
}

export function bewaarLaatsteVan(userId: string, mailboxId: string, bestand = voorkeurenPad()): void {
  const v = lees(bestand)
  if (v.laatsteVan[userId] === mailboxId) return
  v.laatsteVan[userId] = mailboxId
  schrijf(bestand, v)
}

export function bewaarHandtekening(userId: string, adres: string, tekst: string, bestand = voorkeurenPad()): void {
  const v = lees(bestand)
  const eigen = { ...(v.handtekeningen[userId] ?? {}) }
  const a = adres.trim().toLowerCase()
  if (tekst.trim()) eigen[a] = tekst.replace(/\s+$/, '').slice(0, 4000)
  else delete eigen[a]
  v.handtekeningen[userId] = eigen
  schrijf(bestand, v)
}
