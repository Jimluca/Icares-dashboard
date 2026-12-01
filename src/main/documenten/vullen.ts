// Vult een Word-sjabloon (.docx) met velden tussen « en ».
//   «Klant»                     tekstveld
//   «#skillsmatch» … «/skillsmatch»   alleen als skillsmatch waar is
//   «#regels» … «/regels»       herhaling per regel
// Opmaak, logo's en tekstvakken blijven zoals ze in het sjabloon staan.
import Docxtemplater from 'docxtemplater'
import PizZip from 'pizzip'

export class SjabloonFout extends Error {}

const OPTIES = { paragraphLoop: true, linebreaks: true, delimiters: { start: '«', end: '»' } }

function vertaal(e: unknown): Error {
  const fouten = (e as { properties?: { errors?: { properties?: { explanation?: string; xtag?: string; id?: string } }[] } }).properties?.errors
  if (fouten?.length) {
    const delen = fouten.slice(0, 5).map((f) => {
      const tag = f.properties?.xtag ? `«${f.properties.xtag}»` : ''
      return `${tag} ${f.properties?.explanation ?? f.properties?.id ?? ''}`.trim()
    })
    return new SjabloonFout(`Het Word-sjabloon klopt niet: ${delen.join('; ')}`)
  }
  return e instanceof Error ? e : new Error(String(e))
}

export function vulSjabloon(sjabloon: Buffer, data: Record<string, unknown>): Buffer {
  let doc: Docxtemplater
  try {
    doc = new Docxtemplater(new PizZip(sjabloon), {
      ...OPTIES,
      nullGetter(part) {
        // Een voorwaarde of herhaling zonder waarde = niet tonen; een gewoon veld zonder waarde = fout in het sjabloon.
        if (part.module) return false
        throw new SjabloonFout(`Het sjabloon gebruikt het onbekende veld «${part.value}». Controleer de schrijfwijze (zie LEESMIJ - velden).`)
      }
    })
  } catch (e) {
    throw vertaal(e)
  }
  try {
    doc.render(data)
  } catch (e) {
    if (e instanceof SjabloonFout) throw e
    const binnen = (e as { properties?: { errors?: { properties?: { rootError?: unknown } }[] } }).properties?.errors?.[0]?.properties?.rootError
    if (binnen instanceof SjabloonFout) throw binnen
    throw vertaal(e)
  }
  return doc.getZip().generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer
}

/** Alle veldnamen in een sjabloon (gesorteerd), voor controle en de LEESMIJ. */
export function sjabloonVelden(sjabloon: Buffer): string[] {
  const xml = Object.values(new PizZip(sjabloon).files)
    .filter((f) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(f.name))
    .map((f) => f.asText().replace(/<[^>]+>/g, ''))
    .join('')
  return [...new Set([...xml.matchAll(/«[#/^]?([^«»]+)»/g)].map((m) => m[1].trim()))].sort()
}
