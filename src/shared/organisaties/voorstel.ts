// Voorstel voor het product en het afgenomen aantal cliënten van een organisatie. Zuivere code.
// De gebruiker kan elk voorstel corrigeren; die correcties staan in het gedeelde bestand.
import type { CorrectieInvoer, OrgGroep, OrgProduct, OrgRij } from './types'

/**
 * Product op grond van het licentietype uit het platform.
 * 'hints' = gewone licentie (normal/standaard/leeg): kijk verder naar naam, notities en klantmap.
 * null = onbekend licentietype: Nog indelen.
 */
export function productUitLicentietype(type: string | null): OrgProduct | null | 'hints' {
  const t = (type ?? '').trim().toLowerCase()
  if (!t || ['normal', 'standard', 'standaard', 'default'].includes(t)) return 'hints'
  if (/solo|zzp/.test(t)) return 'ip-solo'
  if (/vijf|five/.test(t)) return 'ip-vijf'
  if (/light/.test(t)) return 'ip-light'
  if (/mee/.test(t)) return 'ip-mee'
  if (/educ|onderwijs|school/.test(t)) return 'ip-onderwijs'
  if (/ipi|individual/.test(t)) return 'ipi'
  if (/skills/.test(t)) return 'skills-match'
  if (/demo|intern|test/.test(t)) return 'intern'
  return null
}

/** Kleine letters, zonder accenten, spaties en leestekens. */
export function compact(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

/** Past de naam bij een van de klantmappen? De ene naam moet de andere bevatten (beide minstens 5 tekens). */
export function pastBijKlantmap(naam: string, mappen: string[]): boolean {
  const n = compact(naam)
  if (n.length < 5) return false
  return mappen.some((m) => {
    const c = compact(m)
    return c.length >= 5 && (n.includes(c) || c.includes(n))
  })
}

/** Voorstel voor het product; null = Nog indelen. `onderwijsMappen` = mapnamen in "02 Onderwijsversie". */
/**
 * Eigen organisaties van Icares (bijv. "Icares Marktscan"), demo's, tests en opschoonbakken
 * (bijv. "GEBLOKKEERDE EN OPGESCHOONDE CLIENTEN") tellen nooit mee, wat het licentietype ook is.
 */
export function isIntern(org: Pick<OrgRij, 'id' | 'naam'>): boolean {
  return org.id === 1 || /icares|demo|geblokkeerd|opgeschoond/i.test(org.naam) || /(^|[^\p{L}\p{N}])test($|[^\p{L}\p{N}])/iu.test(org.naam)
}

export function voorstelProduct(org: OrgRij, onderwijsMappen: string[]): OrgProduct | null {
  if (isIntern(org)) return 'intern'
  const opType = productUitLicentietype(org.licentietype)
  if (opType !== 'hints') return opType
  if (org.ipiPrijs) return 'ipi'
  if (/(^|[^\p{L}\p{N}])mee($|[^\p{L}\p{N}])/iu.test(org.naam)) return 'ip-mee'
  if (pastBijKlantmap(org.naam, onderwijsMappen)) return 'ip-onderwijs'
  return 'ip-standaard'
}

/** Voorstel voor het afgenomen aantal cliënten; null = geen voorstel (zelf invullen of niet van toepassing). */
export function voorstelAfgenomen(product: OrgProduct | null, professionals: number): number | null {
  switch (product) {
    case 'ip-standaard':
    case 'ip-onderwijs':
    case 'ip-mee':
      return professionals * 100
    case 'ip-light':
      return professionals * 10
    case 'ip-vijf':
      return 5
    default:
      return null
  }
}

export function groepVan(product: OrgProduct | null): OrgGroep {
  if (product === 'ip-onderwijs') return 'onderwijs'
  if (product === null || product === 'intern') return 'overig'
  return 'professional'
}

/**
 * De correctie om een organisatie naar Onderwijs of Professional te verplaatsen; andere aanpassingen blijven staan.
 * Naar Onderwijs = IP Onderwijs. Naar Professional = het voorgestelde product als dat een professional-product is,
 * anders IP Standaard. Is het nieuwe product gelijk aan het voorstel, dan hoeft het product niet als correctie.
 */
export function naarGroep(huidig: CorrectieInvoer | null, voorstel: OrgProduct | null, doel: 'onderwijs' | 'professional'): CorrectieInvoer | null {
  const product: OrgProduct = doel === 'onderwijs' ? 'ip-onderwijs' : voorstel && groepVan(voorstel) === 'professional' ? voorstel : 'ip-standaard'
  const uit: CorrectieInvoer = {}
  if (huidig?.afgenomen !== undefined) uit.afgenomen = huidig.afgenomen
  if (huidig?.pakket !== undefined) uit.pakket = huidig.pakket
  if (huidig?.instrumenten !== undefined) uit.instrumenten = huidig.instrumenten
  if (huidig?.licentieStart !== undefined) uit.licentieStart = huidig.licentieStart
  if (product !== voorstel) uit.product = product
  return Object.keys(uit).length ? uit : null
}
