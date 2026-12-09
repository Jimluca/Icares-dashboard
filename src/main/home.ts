// Homescreen-voorkeuren per dashboardgebruiker op deze pc: wie je bent in de takenlijst (Jim, Hans, ...), voor als
// dat niet uit je naam in het dashboard af te leiden is. Apart van settings.json.
import fs from 'node:fs'
import path from 'node:path'
import { HR_STAFF } from '../shared/highrise'
import { settingsPath } from './paths'

const bestand = (): string => path.join(path.dirname(settingsPath()), 'home.json')

function lees(): Record<string, string> {
  try {
    const v = JSON.parse(fs.readFileSync(bestand(), 'utf8')) as { takenNaam?: Record<string, string> }
    return { ...(v.takenNaam ?? {}) }
  } catch {
    return {}
  }
}

/** De gekozen naam in de takenlijst voor deze gebruiker (leeg = uit de naam afleiden) */
export function takenNaamVan(userId: string): string | undefined {
  const n = lees()[userId]
  return n && (HR_STAFF as readonly string[]).includes(n) ? n : undefined
}

export function bewaarTakenNaam(userId: string, naam: string): void {
  if (naam && !(HR_STAFF as readonly string[]).includes(naam)) throw new Error(`Kies een van: ${HR_STAFF.join(', ')}.`)
  const v = lees()
  if (naam) v[userId] = naam
  else delete v[userId]
  fs.mkdirSync(path.dirname(bestand()), { recursive: true })
  fs.writeFileSync(`${bestand()}.tmp`, JSON.stringify({ takenNaam: v }, null, 2))
  fs.renameSync(`${bestand()}.tmp`, bestand())
}
