// Verstuurde mails bij de juiste contacten in CRM Icares zetten (zoals vroeger de bcc naar Highrise).
// Per ontvanger: eerst op e-mailadres (persoon of organisatie), dan op het domein (website of e-mail van een organisatie,
// of een collega bij die organisatie). Onbekend: een nieuw contact met als naam het deel vóór de @ (bijv. "Info") bij een
// nieuwe organisatie met als naam het domein; bij gmail, hotmail e.d. zonder organisatie.
// Alleen het uitzoeken staat hier (zonder bestanden of mail), zodat het goed te testen is.
import type { HrContact } from '../../shared/highrise'

/** Onze eigen adressen: daar hoort een mail niet bij een klant */
export const EIGEN_DOMEINEN = ['icares.nl', 'icares.com', 'icares.be']

/** Gratis mailboxen: daar is het domein geen organisatie */
const VRIJE_DOMEINEN = new Set([
  'gmail.com',
  'googlemail.com',
  'hotmail.com',
  'hotmail.nl',
  'hotmail.be',
  'outlook.com',
  'outlook.nl',
  'live.com',
  'live.nl',
  'live.be',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'yahoo.com',
  'yahoo.nl',
  'ymail.com',
  'aol.com',
  'gmx.com',
  'gmx.net',
  'gmx.de',
  'proton.me',
  'protonmail.com',
  'kpnmail.nl',
  'kpnplanet.nl',
  'planet.nl',
  'home.nl',
  'hetnet.nl',
  'ziggo.nl',
  'casema.nl',
  'chello.nl',
  'upcmail.nl',
  'xs4all.nl',
  'telfort.nl',
  'tele2.nl',
  'online.nl',
  'zeelandnet.nl',
  'quicknet.nl',
  'telenet.be',
  'skynet.be',
  'web.de',
  't-online.de'
])

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i

export const domeinVan = (adres: string): string => adres.slice(adres.lastIndexOf('@') + 1).toLowerCase()
export const isVrijDomein = (domein: string): boolean => VRIJE_DOMEINEN.has(domein)
const isEigen = (adres: string): boolean => {
  const d = domeinVan(adres)
  return EIGEN_DOMEINEN.some((e) => d === e || d.endsWith(`.${e}`)) || /(^|\.)highrisehq\.com$/.test(d)
}

/** "jan.de.vries@x.nl" -> "Jan De Vries", "info@x.nl" -> "Info" */
export function naamVanAdres(adres: string): string {
  const lokaal = adres.slice(0, adres.lastIndexOf('@')).replace(/\+.*$/, '')
  const woorden = lokaal.split(/[._-]+/).filter(Boolean)
  return woorden.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') || adres
}

/** De ontvangers buiten Icares (aan, cc en bcc), zonder dubbele. */
export function externeOntvangers(m: { aan: string[]; cc: string[]; bcc: string[] }): string[] {
  const uit: string[] = []
  for (const a of [...m.aan, ...m.cc, ...m.bcc]) {
    const x = a.trim().toLowerCase()
    if (EMAIL.test(x) && !isEigen(x) && !uit.includes(x)) uit.push(x)
  }
  return uit
}

/** "https://www.summa.nl/contact" -> "summa.nl" */
export function domeinVanWebsite(url: string): string {
  const s = url.trim().toLowerCase()
  if (!s) return ''
  try {
    return new URL(/^[a-z]+:\/\//.test(s) ? s : `https://${s}`).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

const adressenIn = (c: HrContact): string[] =>
  c.contact
    .filter((f) => f.label.startsWith('E-mail'))
    .flatMap((f) => f.value.split(/[,;\s]+/))
    .map((a) => a.trim().toLowerCase())
    .filter((a) => EMAIL.test(a))

export interface Zoeker {
  /** e-mailadres -> contact (een persoon gaat voor een organisatie) */
  perAdres: Map<string, HrContact>
  /** domein -> organisatie */
  orgPerDomein: Map<string, HrContact>
}

export function maakZoeker(contacts: HrContact[]): Zoeker {
  const perAdres = new Map<string, HrContact>()
  const orgPerDomein = new Map<string, HrContact>()
  const byId = new Map(contacts.map((c) => [c.id, c]))
  const zetDomein = (d: string, org: HrContact): void => {
    if (d && !isVrijDomein(d) && !EIGEN_DOMEINEN.includes(d) && !orgPerDomein.has(d)) orgPerDomein.set(d, org)
  }
  for (const c of contacts) {
    if (c.kind !== 'company' && c.kind !== 'person') continue
    for (const a of adressenIn(c)) {
      const bestaand = perAdres.get(a)
      if (!bestaand || (bestaand.kind === 'company' && c.kind === 'person')) perAdres.set(a, c)
    }
  }
  // Domeinen: eerst de websites en adressen van organisaties zelf, daarna die van hun personen
  for (const c of contacts) {
    if (c.kind !== 'company') continue
    for (const f of c.contact) if (f.label.startsWith('Website')) for (const u of f.value.split(/[,\s]+/)) zetDomein(domeinVanWebsite(u), c)
    for (const a of adressenIn(c)) zetDomein(domeinVan(a), c)
  }
  for (const c of contacts) {
    if (c.kind !== 'person' || !c.companyId) continue
    const org = byId.get(c.companyId)
    if (org) for (const a of adressenIn(c)) zetDomein(domeinVan(a), org)
  }
  return { perAdres, orgPerDomein }
}

export interface Stap {
  adres: string
  /** Dit contact bestaat al */
  bestaand?: string
  /** Of: een nieuwe persoon (vaste ID, zodat twee pc's niet twee keer hetzelfde contact maken) */
  persoon?: {
    id: string
    naam: string
    /** Bij een bestaande organisatie */
    orgId?: string
    /** Of bij een nieuwe organisatie met de naam van het domein */
    orgNieuw?: { id: string; naam: string; domein: string }
  }
}

/** Vaste ID's voor automatisch gemaakte contacten */
export const persoonId = (adres: string): string => `crm-mail-${adres.toLowerCase()}`
export const domeinOrgId = (domein: string): string => `crm-dom-${domein.toLowerCase()}`

/** Bij welke contacten een mail aan deze ontvangers hoort, en welke contacten er nog gemaakt moeten worden. */
export function planVoor(ontvangers: string[], z: Zoeker): Stap[] {
  return ontvangers.map((adres) => {
    const c = z.perAdres.get(adres)
    if (c) return { adres, bestaand: c.id }
    const domein = domeinVan(adres)
    const naam = naamVanAdres(adres)
    if (isVrijDomein(domein)) return { adres, persoon: { id: persoonId(adres), naam } }
    const org = z.orgPerDomein.get(domein)
    if (org) return { adres, persoon: { id: persoonId(adres), naam, orgId: org.id } }
    return { adres, persoon: { id: persoonId(adres), naam, orgNieuw: { id: domeinOrgId(domein), naam: domein, domein } } }
  })
}
