import { describe, expect, it } from 'vitest'
import { instrumentInfo } from '../src/shared/organisaties/instrumenten'
import type { OrgRij } from '../src/shared/organisaties/types'
import { compact, groepVan, naarGroep, pastBijKlantmap, productUitLicentietype, voorstelAfgenomen, voorstelProduct } from '../src/shared/organisaties/voorstel'

const org = (p: Partial<OrgRij>): OrgRij => ({ id: 500, naam: 'Zorg BV', status: 'active', licentietype: 'normal', licentieStart: null, ipiPrijs: false, ...p })
const MAPPEN = ['1.Overzichten IPO', 'Albeda College', 'Liemerscollege', 'Inholland', 'Argo', 'Dr Leo Kannerhuis']

describe('licentietype', () => {
  it('bekende soorten, hoofdletters maken niet uit', () => {
    expect(productUitLicentietype('solo')).toBe('ip-solo')
    expect(productUitLicentietype('ZZP')).toBe('ip-solo')
    expect(productUitLicentietype('Light')).toBe('ip-light')
    expect(productUitLicentietype('mee')).toBe('ip-mee')
    expect(productUitLicentietype('education')).toBe('ip-onderwijs')
    expect(productUitLicentietype('vijf')).toBe('ip-vijf')
    expect(productUitLicentietype('IPI')).toBe('ipi')
    expect(productUitLicentietype('skills_match')).toBe('skills-match')
    expect(productUitLicentietype('demo')).toBe('intern')
  })

  it('normal, standaard of leeg: verder met hints', () => {
    expect(productUitLicentietype('normal')).toBe('hints')
    expect(productUitLicentietype('Standaard')).toBe('hints')
    expect(productUitLicentietype('')).toBe('hints')
    expect(productUitLicentietype(null)).toBe('hints')
  })

  it('onbekend: nog indelen', () => {
    expect(productUitLicentietype('xyz')).toBeNull()
  })
})

describe('klantmappen vergelijken', () => {
  it('compact haalt spaties, leestekens, accenten en hoofdletters weg', () => {
    expect(compact("Hout- en Meubileringscollege R'dam")).toBe('houtenmeubileringscollegerdam')
    expect(compact('Één école')).toBe('eenecole')
  })

  it('de ene naam bevat de andere', () => {
    expect(pastBijKlantmap('Hogeschool Inholland', MAPPEN)).toBe(true)
    expect(pastBijKlantmap('Liemers College Zevenaar', MAPPEN)).toBe(true)
    expect(pastBijKlantmap('Albeda', MAPPEN)).toBe(true)
    expect(pastBijKlantmap('Leo Kannerhuis', MAPPEN)).toBe(true)
  })

  it('te korte namen tellen niet', () => {
    expect(pastBijKlantmap('Argo Re-integratie', MAPPEN)).toBe(false)
    expect(pastBijKlantmap('Zorg BV', MAPPEN)).toBe(false)
  })
})

describe('voorstel product', () => {
  it('licentietype gaat voor de andere hints', () => {
    expect(voorstelProduct(org({ licentietype: 'solo', naam: 'MEE Noord' }), MAPPEN)).toBe('ip-solo')
  })

  it('alles met "Icares" in de naam is intern, ook met een ander licentietype', () => {
    expect(voorstelProduct(org({ licentietype: 'solo', naam: 'Icares Marktscan' }), MAPPEN)).toBe('intern')
    expect(voorstelProduct(org({ licentietype: 'xyz', naam: 'ICARES test' }), MAPPEN)).toBe('intern')
    expect(voorstelProduct(org({ licentietype: 'education', naam: 'Demo school' }), MAPPEN)).toBe('intern')
  })

  it('test- en opschoonorganisaties zijn intern', () => {
    expect(voorstelProduct(org({ id: 7, naam: '😳 Rudie 𝑊ℎ𝑜𝑜𝑜𝑜𝑜ℎ Test 😳' }), MAPPEN)).toBe('intern')
    expect(voorstelProduct(org({ id: 604, naam: '1GEBLOKKEERDE EN OPGESCHOONDE CLIENTEN en Profs' }), MAPPEN)).toBe('intern')
    expect(voorstelProduct(org({ naam: 'Testorganisatie' }), MAPPEN)).toBe('ip-standaard') // "test" alleen als los woord
    expect(voorstelProduct(org({ naam: 'Contest Coaching' }), MAPPEN)).toBe('ip-standaard')
  })

  it('hints bij normal', () => {
    expect(voorstelProduct(org({ id: 1, naam: 'Icares' }), MAPPEN)).toBe('intern')
    expect(voorstelProduct(org({ naam: 'Demo Icares Professional Dethon' }), MAPPEN)).toBe('intern')
    expect(voorstelProduct(org({ naam: '1 Icares Professional Demonstratie' }), MAPPEN)).toBe('intern')
    expect(voorstelProduct(org({ ipiPrijs: true }), MAPPEN)).toBe('ipi')
    expect(voorstelProduct(org({ naam: 'MEE Noord' }), MAPPEN)).toBe('ip-mee')
    expect(voorstelProduct(org({ naam: 'Mee Plus' }), MAPPEN)).toBe('ip-mee')
    expect(voorstelProduct(org({ naam: 'Liemers College Zevenaar' }), MAPPEN)).toBe('ip-onderwijs')
    expect(voorstelProduct(org({ naam: 'Zorg BV' }), MAPPEN)).toBe('ip-standaard')
  })

  it('"MEE" alleen als los woord', () => {
    expect(voorstelProduct(org({ naam: 'Meerkat Coaching' }), MAPPEN)).toBe('ip-standaard')
    expect(voorstelProduct(org({ naam: 'IJmond Werkt (Meergroep)' }), MAPPEN)).toBe('ip-standaard')
  })

  it('onbekend licentietype: nog indelen', () => {
    expect(voorstelProduct(org({ licentietype: 'xyz' }), MAPPEN)).toBeNull()
  })
})

describe('voorstel afgenomen aantal', () => {
  it('per product', () => {
    expect(voorstelAfgenomen('ip-standaard', 3)).toBe(300)
    expect(voorstelAfgenomen('ip-onderwijs', 2)).toBe(200)
    expect(voorstelAfgenomen('ip-mee', 1)).toBe(100)
    expect(voorstelAfgenomen('ip-light', 3)).toBe(30)
    expect(voorstelAfgenomen('ip-vijf', 4)).toBe(5)
    expect(voorstelAfgenomen('ip-solo', 1)).toBeNull()
    expect(voorstelAfgenomen('ipi', 1)).toBeNull()
    expect(voorstelAfgenomen('intern', 1)).toBeNull()
    expect(voorstelAfgenomen(null, 1)).toBeNull()
  })

  it('tabjes', () => {
    expect(groepVan('ip-onderwijs')).toBe('onderwijs')
    expect(groepVan('ip-mee')).toBe('professional')
    expect(groepVan('ipi')).toBe('professional')
    expect(groepVan('intern')).toBe('overig')
    expect(groepVan(null)).toBe('overig')
  })
})

describe('verplaatsen naar Onderwijs of Professional', () => {
  it('naar Professional: voorgesteld professional-product, anders IP Standaard; andere aanpassingen blijven', () => {
    expect(naarGroep(null, 'ip-onderwijs', 'professional')).toEqual({ product: 'ip-standaard' })
    expect(naarGroep({ product: 'ip-onderwijs', pakket: 'basis', instrumenten: ['CUBE8'], afgenomen: 300 }, 'ip-mee', 'professional')).toEqual({
      pakket: 'basis',
      instrumenten: ['CUBE8'],
      afgenomen: 300
    })
  })

  it('naar Onderwijs; terug naar het voorstel = geen productcorrectie meer', () => {
    expect(naarGroep(null, 'ip-standaard', 'onderwijs')).toEqual({ product: 'ip-onderwijs' })
    expect(naarGroep({ product: 'ip-standaard' }, 'ip-onderwijs', 'onderwijs')).toBeNull()
    expect(naarGroep({ product: 'ip-standaard', licentieStart: '2026-01-01' }, 'ip-onderwijs', 'onderwijs')).toEqual({ licentieStart: '2026-01-01' })
  })
})

describe('instrumenten', () => {
  it('bekende types', () => {
    expect(instrumentInfo('career_choice_test')).toEqual({ naam: 'Beroepentest', begeleiding: true, pakket: 'Beroepentest' })
    expect(instrumentInfo('cube8_photo_test')).toEqual({ naam: 'CUBE8 Fotoalbum', begeleiding: true, pakket: 'CUBE8' })
    expect(instrumentInfo('education_choice_test')).toEqual({ naam: 'Studiekeuzetest', begeleiding: false })
  })

  it('onbekend type blijft zichtbaar onder overig', () => {
    expect(instrumentInfo('enneagram_test')).toEqual({ naam: 'enneagram_test', begeleiding: false })
  })
})
