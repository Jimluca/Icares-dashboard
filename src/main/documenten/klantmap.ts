// Waar offertes en licenties komen: de klantmap onder "01 Klanten" in de sales-map, met dezelfde
// bestandsnamen als collega's nu met de hand maken. Er wordt nooit iets overschreven.
import fs from 'node:fs'
import path from 'node:path'
import type { ProductId } from '../../shared/prijzen/types'

export type Soort = 'offerte' | 'licentie'

const IP = ['01 Klanten', 'Icares Professional']

export function productMap(product: ProductId): string[] {
  switch (product) {
    case 'ip-onderwijs':
      return [...IP, '02 Onderwijsversie']
    case 'ip-vijf':
      return [...IP, '03 Vijf IP']
    case 'ipi':
      return [...IP, '04 IPIndividual']
    case 'skills-match':
      return [...IP, '05 Icares Skills Match']
    case 'quest':
      return ['01 Klanten', 'Icares Quest']
    case 'study':
      return ['01 Klanten', 'Icares Study', '01 Gouden organisaties algemeen']
    default:
      return [...IP, '01 Marktgerichte versie']
  }
}

/** Haalt tekens weg die niet in een Windows-bestandsnaam mogen. */
export function veiligeNaam(s: string): string {
  return s
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '')
}

const vergelijk = (s: string): string => s.toLowerCase().replace(/[\s_-]+/g, '')

/** Bestaande klantmap (hoofdletters, spaties, - en _ tellen niet), anders een nieuwe naam. */
export function klantmapVoor(salesRoot: string, product: ProductId, klant: string): { map: string; nieuw: boolean } {
  const ouder = path.join(salesRoot, ...productMap(product))
  if (!fs.existsSync(ouder)) throw new Error(`De map "${productMap(product).join('\\')}" is niet gevonden in ${salesRoot}. Staat "Personeel - Documenten" gesynchroniseerd? Stel de sales-map in bij Deze pc.`)
  const naam = veiligeNaam(klant)
  if (!naam) throw new Error('Vul de naam van de klant in.')
  const gevonden = fs
    .readdirSync(ouder, { withFileTypes: true })
    .find((d) => d.isDirectory() && vergelijk(d.name) === vergelijk(naam))
  return gevonden ? { map: path.join(ouder, gevonden.name), nieuw: false } : { map: path.join(ouder, naam), nieuw: true }
}

const dmj = (d: Date): string => `${d.getDate()}-${d.getMonth() + 1}-${d.getFullYear()}`

export function bestandsnaam(soort: Soort, productCode: string, klant: string, datum: Date): string {
  // Midden in een bestandsnaam mag een punt wel ("Arbotaal B.V._1-12-2026"); alleen verboden tekens eruit.
  const deel = klant.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim()
  return `${soort === 'offerte' ? 'Offerte' : 'Licentieovk'}_${productCode}_${deel}_${dmj(datum)}.docx`
}

/** Een naam die nog niet bestaat (ook niet als PDF), met " (2)", " (3)" … erachter. */
export function vrijeNaam(map: string, naam: string): string {
  const basis = naam.replace(/\.docx$/i, '')
  const bezet = (n: string): boolean => fs.existsSync(path.join(map, `${n}.docx`)) || fs.existsSync(path.join(map, `${n}.pdf`))
  if (!bezet(basis)) return naam
  for (let i = 2; ; i++) if (!bezet(`${basis} (${i})`)) return `${basis} (${i}).docx`
}
