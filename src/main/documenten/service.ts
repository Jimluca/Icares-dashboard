// Een offerte of licentie maken: berekenen (opnieuw, in het hoofdproces), sjabloon vullen, opslaan in de klantmap
// en met Word een PDF ernaast zetten.
import fs from 'node:fs'
import path from 'node:path'
import { bereken } from '../../shared/prijzen/bereken'
import { productInfo } from '../../shared/prijzen/catalogus'
import {
  documentData,
  geenSjabloonReden,
  SJABLOON_MAP,
  sjabloonVoor,
  type DocumentOpdracht,
  type DocumentResultaat,
  type Klantgegevens
} from '../../shared/prijzen/document'
import type { Prijstabel } from '../../shared/prijzen/types'
import { bestandsnaam, klantmapVoor, vrijeNaam } from './klantmap'
import { naarPdf, type PdfUitkomst } from './pdf'
import { vulSjabloon } from './vullen'

export type { DocumentOpdracht, DocumentResultaat }

const OFFERTEMAP = '04 Offertes en contracten'

export function sjabloonPad(salesRoot: string, naam: string): string {
  return path.join(salesRoot, OFFERTEMAP, SJABLOON_MAP, naam)
}

function datumUit(s: string | undefined, wat: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? '')
  if (!m) throw new Error(`Vul een geldige ${wat} in.`)
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

export async function maakDocument(
  salesRoot: string,
  tabel: Prijstabel,
  o: DocumentOpdracht,
  medewerker: string,
  pdf: (docx: string) => Promise<PdfUitkomst> = naarPdf
): Promise<DocumentResultaat> {
  if (!fs.existsSync(salesRoot)) throw new Error(`De sales-map is niet gevonden (${salesRoot}). Staat "Personeel - Documenten" gesynchroniseerd? Stel de map in bij Deze pc.`)
  const naam = sjabloonVoor(o.keuze, o.soort)
  if (!naam) throw new Error(geenSjabloonReden(o.keuze, o.soort)!)
  const u = bereken(o.keuze, tabel)
  if (u.fout) throw new Error(u.fout)
  const sjabloon = sjabloonPad(salesRoot, naam)
  if (!fs.existsSync(sjabloon)) throw new Error(`Het sjabloon ${naam} ontbreekt in ${path.dirname(sjabloon)}.`)
  const klant: Klantgegevens = { ...o.klant, naam: o.klant.naam.trim(), aan: o.klant.aan.trim() }
  const datum = datumUit(o.datum, 'datum')
  const data = documentData(o.keuze, u, tabel, klant, { datum, ingangsdatum: datumUit(o.ingangsdatum, 'ingangsdatum'), geldigTot: o.geldigTot ? datumUit(o.geldigTot, 'geldig-tot-datum') : undefined }, medewerker)
  const gevuld = vulSjabloon(fs.readFileSync(sjabloon), data) // eerst vullen: bij een fout wordt er niets weggeschreven

  const map = klantmapVoor(salesRoot, o.keuze.product, klant.naam)
  fs.mkdirSync(map.map, { recursive: true })
  const docx = path.join(map.map, vrijeNaam(map.map, bestandsnaam(o.soort, productInfo(o.keuze.product).code, klant.naam, datum)))
  fs.writeFileSync(docx, gevuld, { flag: 'wx' })

  const p = await pdf(docx)
  return p.ok
    ? { docx, pdf: p.pdf, klantmapNieuw: map.nieuw }
    : { docx, klantmapNieuw: map.nieuw, waarschuwing: `De PDF kon niet gemaakt worden (${p.reden}). Het Word-bestand staat klaar; sla het in Word op als PDF.` }
}
