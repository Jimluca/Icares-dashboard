import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { maakDocument, type DocumentOpdracht } from '../src/main/documenten/service'
import { INGEBOUWDE_PRIJZEN as T } from '../src/shared/prijzen/catalogus'
import { alinea, docxTekst, miniDocx } from './helpers/mini-docx'

let sales: string
const sjablonen = () => path.join(sales, '04 Offertes en contracten', 'Dashboard-sjablonen')
const geenPdf = async () => ({ ok: false as const, reden: 'test: geen PDF' })

beforeEach(() => {
  sales = fs.mkdtempSync(path.join(os.tmpdir(), 'sales-'))
  fs.mkdirSync(sjablonen(), { recursive: true })
  fs.mkdirSync(path.join(sales, '01 Klanten', 'Icares Professional', '01 Marktgerichte versie', 'Arbotaal'), { recursive: true })
  fs.writeFileSync(path.join(sjablonen(), 'licentie-ip-standaard.docx'), miniDocx(alinea('Aan: «Aan» («Klant»)') + alinea('Basispakket €«P_Basis»') + alinea('Totaal € «Totaal»')))
})
afterEach(() => fs.rmSync(sales, { recursive: true, force: true }))

const opdracht: DocumentOpdracht = {
  soort: 'licentie',
  keuze: { jaar: 2027, product: 'ip-standaard', pakket: 'basis' },
  klant: { naam: 'arbotaal', aan: 'Jan Jansen', adres: '', postcode: '', plaats: '', telefoon: '', email: '' },
  datum: '2026-12-01',
  ingangsdatum: '2027-01-01'
}

describe('document maken', () => {
  it('vult het sjabloon en zet het in de bestaande klantmap', async () => {
    const r = await maakDocument(sales, T, opdracht, 'Test', geenPdf)
    expect(r.docx).toBe(path.join(sales, '01 Klanten', 'Icares Professional', '01 Marktgerichte versie', 'Arbotaal', 'Licentieovk_IPStandaard_arbotaal_1-12-2026.docx'))
    expect(docxTekst(fs.readFileSync(r.docx))).toEqual(['Aan: Jan Jansen (arbotaal)', 'Basispakket €2200', 'Totaal € 2.200,00'])
    expect(r.pdf).toBeUndefined()
    expect(r.waarschuwing).toMatch(/PDF/)
    expect(r.klantmapNieuw).toBe(false)
  })

  it('overschrijft niets: de tweede keer krijgt " (2)"', async () => {
    await maakDocument(sales, T, opdracht, 'Test', geenPdf)
    const r = await maakDocument(sales, T, opdracht, 'Test', geenPdf)
    expect(path.basename(r.docx)).toBe('Licentieovk_IPStandaard_arbotaal_1-12-2026 (2).docx')
  })

  it('geeft een duidelijke fout als het sjabloon of de sales-map ontbreekt', async () => {
    await expect(maakDocument(sales, T, { ...opdracht, keuze: { jaar: 2027, product: 'ip-light', pakket: 'basis' } }, 'Test', geenPdf)).rejects.toThrow(/licentie-ip-light\.docx.*ontbreekt/)
    await expect(maakDocument(path.join(sales, 'bestaat-niet'), T, opdracht, 'Test', geenPdf)).rejects.toThrow(/niet gevonden/)
    await expect(maakDocument(sales, T, { ...opdracht, soort: 'licentie', keuze: { jaar: 2026, product: 'study', niveau: 'HBO', opleidingen: 5 } }, 'Test', geenPdf)).rejects.toThrow(/Maak een offerte/)
  })

  it('weigert als de berekening niet lukt, zonder iets te schrijven', async () => {
    await expect(maakDocument(sales, T, { ...opdracht, keuze: { jaar: 2027, product: 'quest', leerlingen: 5 } }, 'Test', geenPdf)).rejects.toThrow(/2027/)
    expect(fs.readdirSync(path.join(sales, '01 Klanten', 'Icares Professional', '01 Marktgerichte versie', 'Arbotaal'))).toEqual([])
  })

  it('met PDF: geeft het PDF-pad terug', async () => {
    const r = await maakDocument(sales, T, opdracht, 'Test', async (docx) => {
      const pdf = docx.replace(/\.docx$/, '.pdf')
      fs.writeFileSync(pdf, '%PDF')
      return { ok: true, pdf }
    })
    expect(r.pdf).toBe(r.docx.replace(/\.docx$/, '.pdf'))
    expect(r.waarschuwing).toBeUndefined()
  })

  it('passend maken: referentie is het sjabloon met lege velden, alleen langere vakken, meldingen terug', async () => {
    let referentieTekst: string[] = []
    let namenTekst: string[] = []
    let referentiePad = ''
    const r = await maakDocument(sales, T, opdracht, 'Test', async (docx, opties) => {
      referentiePad = opties.referentie!
      referentieTekst = docxTekst(fs.readFileSync(referentiePad))
      namenTekst = docxTekst(fs.readFileSync(opties.referentieNamen!))
      expect(opties.vakken).toEqual([]) // het mini-sjabloon heeft geen tekstvakken
      fs.writeFileSync(docx.replace(/\.docx$/, '.pdf'), '%PDF')
      return { ok: true, pdf: docx.replace(/\.docx$/, '.pdf'), passend: ['TextBox 5'], klein: ['Aan: Jan'], pastNiet: ['Organisatie naam: X'] }
    })
    expect(referentieTekst).toEqual(['Aan:  ()', 'Basispakket €', 'Totaal € '])
    expect(namenTekst).toEqual(['Aan: «Aan» («Klant»)', 'Basispakket €«P_Basis»', 'Totaal € «Totaal»'])
    expect(fs.existsSync(referentiePad)).toBe(false) // tijdelijke referentie opgeruimd
    expect(r.passend).toBe(1)
    expect(r.waarschuwing).toMatch(/Past niet goed in het vak.*Organisatie naam: X.*Flink verkleind.*Aan: Jan/)
  })
})
