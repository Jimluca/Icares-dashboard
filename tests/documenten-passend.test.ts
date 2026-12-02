import { describe, expect, it } from 'vitest'
import { langereVakken, leegData, naamData } from '../src/main/documenten/passend'
import { vulSjabloon } from '../src/main/documenten/vullen'
import { miniDocx } from './helpers/mini-docx'

// Een tekstvak zoals Word het opslaat: los (naam in wp:docPr) of in een groep (naam in wps:cNvPr)
const los = (naam: string, tekst: string) =>
  `<w:p><w:r><w:drawing><wp:anchor><wp:docPr id="1" name="${naam}"/><a:graphic><a:graphicData><wps:wsp><wps:cNvSpPr txBox="1"/><wps:txbx><w:txbxContent><w:p><w:r><w:t>${tekst}</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`
const inGroep = (naam: string, tekst: string) =>
  `<w:p><w:r><w:drawing><wp:anchor><wp:docPr id="2" name="Groep 1"/><a:graphic><a:graphicData><wpg:wgp><wps:wsp><wps:cNvPr id="3" name="${naam}"/><wps:txbx><w:txbxContent><w:p><w:r><w:t>${tekst}</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`

describe('langere tekstvakken', () => {
  it('noemt alleen de vakken waarvan de tekst langer is geworden', () => {
    const sjabloon = miniDocx(los('TextBox 5', 'Aan: «Aan»') + inGroep('TextBox 11', 'Organisatie naam: «Klant»') + los('TextBox 20', 'Prijs €«P_Basis»'))
    const gevuld = vulSjabloon(sjabloon, { Aan: 'Jan', Klant: 'Stichting Samenwerkingsverband Passend Onderwijs', P_Basis: '2200' })
    expect(langereVakken(sjabloon, gevuld)).toEqual(['Groep 1>TextBox 11'])
  })

  it('dubbele namen krijgen het aantal erbij', () => {
    const sjabloon = miniDocx(los('TextBox 11', 'Naam: «Klant»') + los('TextBox 11', 'Adres: «Adres»'))
    const gevuld = vulSjabloon(sjabloon, { Klant: 'Stichting Samenwerkingsverband', Adres: 'Kerkstraat 1' })
    expect(langereVakken(sjabloon, gevuld)).toEqual(['TextBox 11*2'])
  })

  it('geen langere vakken: lege lijst', () => {
    const sjabloon = miniDocx(los('TextBox 5', 'Aan: «Aan»'))
    expect(langereVakken(sjabloon, vulSjabloon(sjabloon, { Aan: 'Jan' }))).toEqual([])
  })

  it('andere opbouw: niet te vergelijken (null)', () => {
    expect(langereVakken(miniDocx(los('A', 'x')), miniDocx(los('A', 'x') + los('B', 'y')))).toBeNull()
  })
})

describe('lege gegevens voor de referentie', () => {
  it('maakt teksten en getallen leeg, houdt voorwaarden en het aantal regels in lijsten', () => {
    expect(leegData({ Aan: 'Jan', Aantal: 3, vrijgesteld: true, regels: [{ Omschrijving: 'A', Bedrag: '€ 1' }, { Omschrijving: 'B', Bedrag: '€ 2' }] })).toEqual({
      Aan: '',
      Aantal: '',
      vrijgesteld: true,
      regels: [
        { Omschrijving: '', Bedrag: '' },
        { Omschrijving: '', Bedrag: '' }
      ]
    })
  })

  it('veldnamen als tekst, ook in lijsten; voorwaarden blijven', () => {
    expect(naamData({ Aan: 'Jan', vrijgesteld: false, regels: [{ Bedrag: '€ 1' }] })).toEqual({ Aan: '«Aan»', vrijgesteld: false, regels: [{ Bedrag: '«Bedrag»' }] })
  })
})
