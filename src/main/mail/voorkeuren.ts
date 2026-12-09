// Mailvoorkeuren per dashboardgebruiker op deze pc: laatst gekozen mailbox, handtekeningen en de zelf gekoppelde
// mailboxen. Het wachtwoord van een gekoppelde mailbox staat er alleen versleuteld in, met de eigen sleutel van de
// gebruiker uit de kluis (VaultSession.sealForSelf): alleen die gebruiker kan het openen, ook de super admin niet.
// Apart van settings.json, zodat "Deze pc" opslaan er niets aan verandert.
import fs from 'node:fs'
import path from 'node:path'
import type { SealedBox } from '../vault/crypto'
import { settingsPath } from '../paths'

export interface Koppeling {
  adres: string
  /** Het mailwachtwoord, versleuteld voor deze gebruiker */
  geheim: SealedBox
  /** Wanneer gekoppeld (ISO) */
  op: string
}

interface Voorkeuren {
  /** userId → id van de mailbox */
  laatsteVan: Record<string, string>
  /** userId → mailboxadres → handtekening */
  handtekeningen: Record<string, Record<string, string>>
  /** userId → zelf gekoppelde mailboxen */
  koppelingen: Record<string, Koppeling[]>
  /** userId → mailboxadres → tot waar de inbox al gezien is (voor meldingen van nieuwe mail) */
  gezien: Record<string, Record<string, { uidValidity: string; uid: number }>>
  /** userId → meldingen bij nieuwe mail aan (standaard aan) */
  meldingen: Record<string, boolean>
  /** userId → mailboxadres → tot waar de map Verzonden al in CRM Icares staat */
  verzonden: Record<string, Record<string, { uidValidity: string; uid: number }>>
}

export const voorkeurenPad = (): string => path.join(path.dirname(settingsPath()), 'mail.json')

function lees(bestand: string): Voorkeuren {
  try {
    const v = JSON.parse(fs.readFileSync(bestand, 'utf8')) as Partial<Voorkeuren>
    return {
      laatsteVan: { ...(v.laatsteVan ?? {}) },
      handtekeningen: { ...(v.handtekeningen ?? {}) },
      koppelingen: { ...(v.koppelingen ?? {}) },
      gezien: { ...(v.gezien ?? {}) },
      meldingen: { ...(v.meldingen ?? {}) },
      verzonden: { ...(v.verzonden ?? {}) }
    }
  } catch {
    return { laatsteVan: {}, handtekeningen: {}, koppelingen: {}, gezien: {}, meldingen: {}, verzonden: {} }
  }
}

function schrijf(bestand: string, v: Voorkeuren): void {
  fs.mkdirSync(path.dirname(bestand), { recursive: true })
  const tmp = `${bestand}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2), 'utf8')
  fs.renameSync(tmp, bestand)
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

export function koppelingenVan(userId: string, bestand = voorkeurenPad()): Koppeling[] {
  return [...(lees(bestand).koppelingen[userId] ?? [])]
}

/** Koppelt (of vervangt) een eigen mailbox van deze gebruiker. */
export function bewaarKoppeling(userId: string, adres: string, geheim: SealedBox, bestand = voorkeurenPad()): void {
  const v = lees(bestand)
  const a = adres.trim().toLowerCase()
  const lijst = (v.koppelingen[userId] ?? []).filter((k) => k.adres !== a)
  lijst.push({ adres: a, geheim, op: new Date().toISOString() })
  v.koppelingen[userId] = lijst.sort((x, y) => x.adres.localeCompare(y.adres))
  schrijf(bestand, v)
}

export function gezienVan(userId: string, adres: string, bestand = voorkeurenPad()): { uidValidity: string; uid: number } | undefined {
  return lees(bestand).gezien[userId]?.[adres.trim().toLowerCase()]
}

export function bewaarGezien(userId: string, adres: string, g: { uidValidity: string; uid: number }, bestand = voorkeurenPad()): void {
  const v = lees(bestand)
  v.gezien[userId] = { ...(v.gezien[userId] ?? {}), [adres.trim().toLowerCase()]: { uidValidity: String(g.uidValidity), uid: Math.max(0, Math.floor(g.uid)) } }
  schrijf(bestand, v)
}

export function meldingenAan(userId: string, bestand = voorkeurenPad()): boolean {
  return lees(bestand).meldingen[userId] !== false
}

export function zetMeldingen(userId: string, aan: boolean, bestand = voorkeurenPad()): void {
  const v = lees(bestand)
  v.meldingen[userId] = !!aan
  schrijf(bestand, v)
}

export function verwijderKoppeling(userId: string, adres: string, bestand = voorkeurenPad()): void {
  const v = lees(bestand)
  const a = adres.trim().toLowerCase()
  v.koppelingen[userId] = (v.koppelingen[userId] ?? []).filter((k) => k.adres !== a)
  schrijf(bestand, v)
}

/** Tot waar de map Verzonden van deze mailbox al in CRM Icares staat (voor deze gebruiker op deze pc) */
export function verzondenVan(userId: string, adres: string, bestand = voorkeurenPad()): { uidValidity: string; uid: number } | undefined {
  return lees(bestand).verzonden[userId]?.[adres]
}

export function bewaarVerzonden(userId: string, adres: string, stand: { uidValidity: string; uid: number }, bestand = voorkeurenPad()): void {
  const v = lees(bestand)
  v.verzonden[userId] = { ...(v.verzonden[userId] ?? {}), [adres]: stand }
  schrijf(bestand, v)
}
