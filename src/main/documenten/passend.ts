// Welke tekstvakken zijn door het invullen langer geworden? Alleen die hoeft Word te controleren op overlopen.
// Werkt op de Word-XML (snel): de tekstvakken staan in de referentie en het ingevulde document in dezelfde volgorde.
import PizZip from 'pizzip'

const VAK = /<wps:wsp\b[\s\S]*?<\/wps:wsp>/g
const TEKST = /<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g
const NAAM_KIND = /<wps:cNvPr\b[^>]*\bname="([^"]*)"/
const DOCPR = /<wp:docPr\b[^>]*\bname="([^"]*)"/g

interface Vak {
  /** "Groep 2>TextBox 16" voor een vak in een groep, anders de naam van het vak */
  pad: string
  tekst: string
}

function vakken(docx: Buffer): Vak[] {
  const xml = new PizZip(docx).file('word/document.xml')?.asText() ?? ''
  // Namen van tekeningen die direct in de tekst staan (wp:docPr vóór het vak): een los tekstvak of een groep
  const docPrs = [...xml.matchAll(DOCPR)].map((m) => ({ pos: m.index!, naam: m[1] }))
  const uit: Vak[] = []
  for (const m of xml.matchAll(VAK)) {
    const blok = m[0]
    if (!blok.includes('<wps:txbx>')) continue
    const kind = NAAM_KIND.exec(blok)
    const tekening = [...docPrs].reverse().find((d) => d.pos < m.index!)?.naam ?? ''
    const pad = kind ? `${tekening}>${kind[1]}` : tekening
    const tekst = [...blok.matchAll(TEKST)].map((t) => t[1]).join('')
    uit.push({ pad, tekst })
  }
  return uit
}

/**
 * Dezelfde gegevens met lege teksten en getallen. Het sjabloon gevuld met lege velden is de referentie voor het
 * passend maken: dat is de opmaak zoals ontworpen (de veldnamen zelf zijn soms langer dan de voorbeeldtekst
 * waarvoor het vak getekend is). Voorwaarden (ja/nee) en het aantal regels in lijsten blijven gelijk, zodat de
 * referentie dezelfde alinea's heeft als het ingevulde document.
 */
export function leegData<T>(v: T): T {
  if (Array.isArray(v)) return v.map(leegData) as T
  if (typeof v === 'boolean') return v
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    return Object.fromEntries(Object.entries(v).map(([k, w]) => [k, leegData(w)])) as T
  }
  return '' as T
}

/**
 * Dezelfde gegevens met als tekst de veldnaam («Klant», «Ingangsdatum»): het sjabloon zoals het ontworpen is, maar met
 * dezelfde voorwaarden en lijsten als het ingevulde document. Tweede referentie voor het passend maken: tekst die in het
 * ontwerp over meer regels loopt, mag dat blijven doen.
 */
export function naamData<T>(v: T, sleutel = ''): T {
  if (Array.isArray(v)) return v.map((w) => naamData(w, sleutel)) as T
  if (typeof v === 'boolean') return v
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    return Object.fromEntries(Object.entries(v).map(([k, w]) => [k, naamData(w, k)])) as T
  }
  return `«${sleutel}»` as T
}

/**
 * Namen van de tekstvakken waarvan de tekst langer is dan in de referentie (het sjabloon met lege velden, zie
 * leegData); null als de documenten niet te vergelijken zijn.
 */
export function langereVakken(referentie: Buffer, gevuld: Buffer): string[] | null {
  const a = vakken(referentie)
  const b = vakken(gevuld)
  if (a.length !== b.length) return null
  const paden = new Set<string>()
  b.forEach((v, i) => {
    if (v.pad && !v.pad.endsWith('>') && v.tekst.length > a[i].tekst.length) paden.add(v.pad)
  })
  // Word zoekt een vak op met de groep erbij ("Groep 2>TextBox 16"): veel sneller dan alle vormen langslopen.
  // Komt hetzelfde pad vaker voor, dan staat het aantal erachter ("TextBox 11*2"): alleen dan zoekt Word verder.
  return [...paden].map((p) => {
    const aantal = b.filter((v) => v.pad === p).length
    return aantal > 1 ? `${p}*${aantal}` : p
  })
}
