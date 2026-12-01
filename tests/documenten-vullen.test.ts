import { describe, expect, it } from 'vitest'
import { sjabloonVelden, vulSjabloon } from '../src/main/documenten/vullen'
import { alinea, docxTekst, miniDocx } from './helpers/mini-docx'

describe('Word-sjabloon vullen', () => {
  it('vult velden, ook als Word een veld over twee stukjes tekst heeft verdeeld', () => {
    const sjabloon = miniDocx(`${alinea('Aan: «Aan»')}<w:p><w:r><w:t>Klant: «Kl</w:t></w:r><w:r><w:t>ant»</w:t></w:r></w:p>`)
    expect(docxTekst(vulSjabloon(sjabloon, { Aan: 'Jan Jansen', Klant: 'Arbotaal B.V.' }))).toEqual(['Aan: Jan Jansen', 'Klant: Arbotaal B.V.'])
  })

  it('vult velden in tekstvakken (ook de dubbele kopie voor oudere Word-versies)', () => {
    const tekstvak = (t: string) => `<w:p><w:r><w:pict><v:shape><v:textbox><w:txbxContent>${alinea(t)}</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>`
    const sjabloon = miniDocx(tekstvak('Datum: «Datum»') + tekstvak('Datum: «Datum»'))
    expect(docxTekst(vulSjabloon(sjabloon, { Datum: '1-12-2026' })).filter((t) => t.includes('1-12-2026'))).toHaveLength(2)
  })

  it('voorwaarden en herhalingen', () => {
    const sjabloon = miniDocx(
      alinea('«#skillsmatch»') + alinea('Skills Match: «Prijs_SM»') + alinea('«/skillsmatch»') + alinea('«#regels»') + alinea('«Omschrijving»: «Bedrag»') + alinea('«/regels»')
    )
    const met = docxTekst(vulSjabloon(sjabloon, { skillsmatch: true, Prijs_SM: '€ 450,00', regels: [{ Omschrijving: 'Basispakket', Bedrag: '€ 2.150,00' }, { Omschrijving: 'Extra instrument', Bedrag: '€ 330,00' }] }))
    expect(met).toEqual(['Skills Match: € 450,00', 'Basispakket: € 2.150,00', 'Extra instrument: € 330,00'])
    const zonder = docxTekst(vulSjabloon(sjabloon, { skillsmatch: false, regels: [] }))
    expect(zonder).toEqual([])
  })

  it('een onbekend veld geeft een duidelijke fout', () => {
    const sjabloon = miniDocx(alinea('«Bestaatniet»'))
    expect(() => vulSjabloon(sjabloon, {})).toThrow(/«Bestaatniet»/)
  })

  it('een kapot veld (zonder sluitteken) geeft een duidelijke fout', () => {
    const sjabloon = miniDocx(alinea('Klant: «Klant'))
    expect(() => vulSjabloon(sjabloon, { Klant: 'x' })).toThrow(/sjabloon/i)
  })

  it('somt de velden van een sjabloon op', () => {
    const sjabloon = miniDocx(alinea('«Aan» «Datum»') + alinea('«#regels»«Omschrijving»«/regels»'))
    expect(sjabloonVelden(sjabloon)).toEqual(['Aan', 'Datum', 'Omschrijving', 'regels'])
  })
})
