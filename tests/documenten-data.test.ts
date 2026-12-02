import { describe, expect, it } from 'vitest'
import { bereken } from '../src/shared/prijzen/bereken'
import { INGEBOUWDE_PRIJZEN as T } from '../src/shared/prijzen/catalogus'
import { documentData, geenSjabloonReden, prijsTekst, sjabloonVoor, type Klantgegevens } from '../src/shared/prijzen/document'
import type { Keuze } from '../src/shared/prijzen/types'

const klant: Klantgegevens = { naam: 'Arbotaal B.V.', aan: 'Jan Jansen', adres: 'Kerkstraat 1', postcode: '5611 AA', plaats: 'Eindhoven', telefoon: '040-1234567', email: 'factuur@arbotaal.nl' }
const datums = { datum: new Date(2026, 11, 1), ingangsdatum: new Date(2027, 0, 1) }
const data = (k: Keuze) => documentData(k, bereken(k, T), T, klant, datums, 'Test medewerker')

describe('sjabloonkeuze', () => {
  it('kiest per product en soort het juiste sjabloon', () => {
    expect(sjabloonVoor({ jaar: 2026, product: 'ip-standaard' }, 'licentie')).toBe('licentie-ip-standaard.docx')
    expect(sjabloonVoor({ jaar: 2026, product: 'ip-standaard' }, 'offerte')).toBe('algemeen-offerte.docx')
    expect(sjabloonVoor({ jaar: 2026, product: 'ip-solo' }, 'offerte')).toBe('offerte-ip-solo.docx')
    expect(sjabloonVoor({ jaar: 2026, product: 'skills-match', bundel: 'combi-mini' }, 'licentie')).toBe('licentie-skills-match-combi.docx')
    expect(sjabloonVoor({ jaar: 2026, product: 'skills-match', bundel: 'mini' }, 'offerte')).toBe('offerte-skills-match.docx')
    expect(sjabloonVoor({ jaar: 2026, product: 'study' }, 'licentie')).toBeNull()
    expect(geenSjabloonReden({ jaar: 2026, product: 'training' }, 'licentie')).toMatch(/Maak een offerte/)
  })
})

describe('documentgegevens', () => {
  it('IP Standaard Basis: klant, datums, prijzen en totaal', () => {
    const d = data({ jaar: 2026, product: 'ip-standaard', pakket: 'basis', instrumenten: ['CUBE8', 'OASE-Z', 'Enneagram', 'TaCo’s'], extraProfessionals: 2 })
    expect(d).toMatchObject({
      Klant: 'Arbotaal B.V.',
      Aan: 'Jan Jansen',
      Datum: '1 december 2026',
      Ingangsdatum: '1 januari 2027',
      Einddatum: '31 december 2027',
      GeldigTot: '1 januari 2027',
      Pakket: 'basispakket',
      P_Basis: '2150',
      P_Groot: '3350',
      P_ExtraProfessional: '250',
      N_ExtraProfessional: '2',
      Totaal: '2.815,00',
      BTW_tekst: '21% BTW'
    })
    expect((d.regels as unknown[]).length).toBe(3)
  })

  it('Solo: alle staffelprijzen; Skills Match combi: de twee delen', () => {
    const solo = data({ jaar: 2027, product: 'ip-solo', staffel: 25, pakket: 'groot' })
    expect(solo).toMatchObject({ P12_Basis: '505', P25_Groot: '1625', P50_SkillsMatch: '400', Staffel: '25' })
    const combi = data({ jaar: 2026, product: 'skills-match', bundel: 'combi-mini' })
    expect(combi).toMatchObject({ P_DeelSM: '500', P_DeelBT: '500', Clienten: '20', Totaal_incl: '1.210,00' })
  })

  it('Quest: schooljaar, einddatum en vrijstelling', () => {
    const d = documentData({ jaar: 2026, product: 'quest', leerlingen: 300 }, bereken({ jaar: 2026, product: 'quest', leerlingen: 300 }, T), T, klant, { datum: new Date(2026, 5, 15), ingangsdatum: new Date(2026, 7, 1) }, 'x')
    expect(d).toMatchObject({ Schooljaar: '2026/2027', Ingangsdatum: '1 augustus 2026', Einddatum: '31 juli 2027', Leerlingen: '300', Totaal: '2.400,00', BTW_tekst: 'Vrijgesteld van BTW i.v.m. CRKBO-registratie' })
  })

  it('prijzen zonder Groot pakket zijn "n.v.t."; kleine bedragen met centen', () => {
    expect(data({ jaar: 2026, product: 'ip-onderwijs', variant: 'nieuw', pakket: 'basis' }).P_Groot).toBe('n.v.t.')
    expect(prijsTekst(50)).toBe('0,50')
    expect(data({ jaar: 2027, product: 'training', training: 'locatie', km: 40 })).toMatchObject({ P_PerKm: '0,75', B_Km: '30' })
  })

  it('een tweede t.a.v.-persoon komt bij "Aan"', () => {
    const k: Keuze = { jaar: 2026, product: 'ip-standaard', pakket: 'basis' }
    const d = documentData(k, bereken(k, T), T, { ...klant, aan2: ' Piet de Vries ' }, datums, 'x')
    expect(d).toMatchObject({ Aan: 'Jan Jansen en Piet de Vries', Aan1: 'Jan Jansen', Aan2: 'Piet de Vries' })
    expect(data(k)).toMatchObject({ Aan: 'Jan Jansen', Aan2: '' })
  })

  it('BTW-tekst en -label volgen de gekozen BTW-soort', () => {
    expect(data({ jaar: 2026, product: 'ip-standaard', pakket: 'basis', btw: 'eu' })).toMatchObject({ BTW_tekst: 'BTW verlegd (0%, verkoop binnen de EU)', BTW_label: 'BTW verlegd', BTW_bedrag: '0,00' })
    expect(data({ jaar: 2026, product: 'ip-standaard', pakket: 'basis', btw: 'buiten-eu' })).toMatchObject({ BTW_tekst: '0% BTW (verkoop buiten de EU)', vrijgesteld: false })
    expect(data({ jaar: 2026, product: 'ip-standaard', pakket: 'basis' })).toMatchObject({ BTW_tekst: '21% BTW', BTW_label: 'BTW 21%' })
  })

  it('weigert als er niet gerekend kan worden', () => {
    expect(() => data({ jaar: 2027, product: 'quest', leerlingen: 10 })).toThrow(/2027/)
  })
})
