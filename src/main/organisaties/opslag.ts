// Correcties van product en afgenomen aantal: één gedeeld bestand in de gesynchroniseerde SharePoint-map
// "01 Klanten\Icares Professional", zodat alle collega's hetzelfde zien. Opslaan gaat per organisatie.
import fs from 'node:fs'
import path from 'node:path'
import { PAKKET_KEUZES } from '../../shared/organisaties/instrumenten'
import { isDag } from '../../shared/organisaties/periode'
import { ORG_PRODUCTEN, PAKKET_NAMEN, type CorrectieInvoer, type OrgCorrectie, type OrgPakket, type OrgProduct } from '../../shared/organisaties/types'

export const KLANTEN_MAP = path.join('01 Klanten', 'Icares Professional')
export const CORRECTIE_BESTAND = 'dashboard-organisaties.json'

export function correctieBestand(salesRoot: string): string {
  return path.join(salesRoot, KLANTEN_MAP, CORRECTIE_BESTAND)
}

interface Bestand {
  organisaties: Record<string, OrgCorrectie>
}

const MAX_AANTAL = 1_000_000

function isProduct(p: unknown): p is OrgProduct {
  return typeof p === 'string' && (ORG_PRODUCTEN as string[]).includes(p)
}

function isAantal(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MAX_AANTAL
}

function isPakket(p: unknown): p is OrgPakket {
  return typeof p === 'string' && p in PAKKET_NAMEN
}

const leeg = (v: unknown): boolean => v === undefined || v === null || v === ''

/** Controleert een correctie (van het scherm of uit het bestand). Geeft null als er niets is aangepast. */
export function controleerInvoer(c: unknown): CorrectieInvoer | null {
  if (c === null || c === undefined) return null
  const x = c as { product?: unknown; afgenomen?: unknown; pakket?: unknown; instrumenten?: unknown; licentieStart?: unknown }
  const uit: CorrectieInvoer = {}
  if (!leeg(x.product)) {
    if (!isProduct(x.product)) throw new Error('Kies een geldig product.')
    uit.product = x.product
  }
  if (!leeg(x.afgenomen)) {
    if (!isAantal(x.afgenomen)) throw new Error('Het afgenomen aantal moet een heel getal zijn van 0 of meer.')
    uit.afgenomen = x.afgenomen
  }
  if (!leeg(x.pakket)) {
    if (!isPakket(x.pakket)) throw new Error('Kies een geldig pakket.')
    uit.pakket = x.pakket
  }
  if (!leeg(x.instrumenten)) {
    if (!Array.isArray(x.instrumenten) || x.instrumenten.some((i) => typeof i !== 'string' || !PAKKET_KEUZES.includes(i))) {
      throw new Error('Onbekend instrument of onbekende module.')
    }
    // Instrumenten horen alleen bij een Basispakket
    if (uit.pakket === 'basis' && x.instrumenten.length) uit.instrumenten = PAKKET_KEUZES.filter((k) => (x.instrumenten as string[]).includes(k))
  }
  if (!leeg(x.licentieStart)) {
    if (!isDag(x.licentieStart)) throw new Error('Vul een geldige begindatum van de licentie in.')
    uit.licentieStart = x.licentieStart
  }
  return Object.keys(uit).length ? uit : null
}

function geldig(c: unknown): c is OrgCorrectie {
  const x = c as Partial<OrgCorrectie> | null
  if (!x || typeof x.door !== 'string' || typeof x.op !== 'string') return false
  try {
    return controleerInvoer(x) !== null
  } catch {
    return false
  }
}

export function laadCorrecties(salesRoot: string): { correcties: Record<number, OrgCorrectie>; waarschuwing?: string } {
  const bestand = correctieBestand(salesRoot)
  if (!fs.existsSync(bestand)) return { correcties: {} }
  try {
    const inhoud = JSON.parse(fs.readFileSync(bestand, 'utf8')) as Partial<Bestand>
    if (!inhoud.organisaties || typeof inhoud.organisaties !== 'object') throw new Error('geen organisaties')
    const correcties: Record<number, OrgCorrectie> = {}
    for (const [id, c] of Object.entries(inhoud.organisaties)) {
      if (/^\d+$/.test(id) && geldig(c)) correcties[Number(id)] = { ...controleerInvoer(c)!, door: c.door, op: c.op }
    }
    return { correcties }
  } catch {
    return { correcties: {}, waarschuwing: `Het correctiebestand kon niet gelezen worden (${bestand}). Je ziet alleen de voorstellen.` }
  }
}

/**
 * Slaat de correctie van één organisatie op (null = weghalen, terug naar voorstel).
 * `vorigeOp` is de `op` van de correctie zoals het scherm die kende; is die intussen anders, dan weigeren.
 */
export function slaCorrectieOp(
  salesRoot: string,
  orgId: number,
  nieuw: CorrectieInvoer | null,
  vorigeOp: string | null,
  door: string,
  nu = new Date()
): OrgCorrectie | null {
  const map = path.join(salesRoot, KLANTEN_MAP)
  if (!fs.existsSync(map)) {
    throw new Error(`De map "${KLANTEN_MAP}" is niet gevonden in ${salesRoot}. Staat SharePoint gesynchroniseerd? Stel de map in bij Deze pc.`)
  }
  const invoer = controleerInvoer(nieuw)
  const bestand = correctieBestand(salesRoot)
  let inhoud: Bestand = { organisaties: {} }
  if (fs.existsSync(bestand)) {
    try {
      inhoud = JSON.parse(fs.readFileSync(bestand, 'utf8')) as Bestand
      if (!inhoud.organisaties || typeof inhoud.organisaties !== 'object') throw new Error('geen organisaties')
    } catch {
      throw new Error(`Het correctiebestand is beschadigd (${bestand}). Zet de reservekopie (.bak) terug of vraag de super admin om hulp.`)
    }
  }
  const sleutel = String(orgId)
  const huidigOp = inhoud.organisaties[sleutel]?.op ?? null
  if (huidigOp !== vorigeOp) throw new Error('Een collega heeft deze organisatie intussen aangepast. Vernieuw en probeer het opnieuw.')

  let uit: OrgCorrectie | null = null
  if (invoer) {
    uit = { ...invoer, door, op: nu.toISOString() }
    inhoud.organisaties[sleutel] = uit
  } else {
    delete inhoud.organisaties[sleutel]
  }
  const tmp = `${bestand}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(inhoud, null, 2), 'utf8')
  if (fs.existsSync(bestand)) fs.copyFileSync(bestand, `${bestand}.bak`)
  fs.renameSync(tmp, bestand)
  return uit
}
