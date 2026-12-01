// De gedeelde prijstabel: één bestand in de gesynchroniseerde SharePoint-map "02 Prijslijsten",
// zodat alle collega's dezelfde prijzen zien. Zonder bestand gelden de ingebouwde prijzen.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { INGEBOUWDE_PRIJZEN } from '../../shared/prijzen/catalogus'
import { samenvoegen } from '../../shared/prijzen/jaar'
import type { Prijstabel } from '../../shared/prijzen/types'

export const PRIJS_MAP = '02 Prijslijsten'
export const PRIJS_BESTAND = 'dashboard-prijzen.json'

export function prijsBestand(salesRoot: string): string {
  return path.join(salesRoot, PRIJS_MAP, PRIJS_BESTAND)
}

/** Versie van het bestand op schijf (hash van de inhoud), om gelijktijdige wijzigingen te herkennen. */
function versieVan(file: string): string {
  try {
    return createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16)
  } catch {
    return 'geen'
  }
}

export interface GeladenPrijzen {
  tabel: Prijstabel
  versie: string
  bron: 'ingebouwd' | 'gedeeld'
  bestand: string
  waarschuwing?: string
}

export function laadPrijzen(salesRoot: string): GeladenPrijzen {
  const bestand = prijsBestand(salesRoot)
  const versie = versieVan(bestand)
  if (versie === 'geen') return { tabel: samenvoegen(INGEBOUWDE_PRIJZEN, null), versie, bron: 'ingebouwd', bestand }
  try {
    const gedeeld = JSON.parse(fs.readFileSync(bestand, 'utf8')) as Prijstabel
    if (!Array.isArray(gedeeld.jaren)) throw new Error('geen jaren')
    return { tabel: samenvoegen(INGEBOUWDE_PRIJZEN, gedeeld), versie, bron: 'gedeeld', bestand }
  } catch {
    return {
      tabel: samenvoegen(INGEBOUWDE_PRIJZEN, null),
      versie,
      bron: 'ingebouwd',
      bestand,
      waarschuwing: `Het gedeelde prijsbestand kon niet gelezen worden (${bestand}). De ingebouwde prijzen worden gebruikt.`
    }
  }
}

export function slaPrijzenOp(salesRoot: string, tabel: Prijstabel, versie: string, door: string): void {
  const map = path.join(salesRoot, PRIJS_MAP)
  if (!fs.existsSync(map)) throw new Error(`De map "${PRIJS_MAP}" is niet gevonden in ${salesRoot}. Staat SharePoint gesynchroniseerd? Stel de map in bij Deze pc.`)
  const bestand = prijsBestand(salesRoot)
  if (versieVan(bestand) !== versie) throw new Error('De prijzen zijn intussen door iemand anders gewijzigd. Laad ze opnieuw en voer je wijziging nog eens in.')
  const inhoud: Prijstabel = { ...tabel, bijgewerkt: { door, op: new Date().toISOString() } }
  const tmp = `${bestand}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(inhoud, null, 2), 'utf8')
  if (fs.existsSync(bestand)) fs.copyFileSync(bestand, `${bestand}.bak`)
  fs.renameSync(tmp, bestand)
}
