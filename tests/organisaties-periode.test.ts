import { describe, expect, it } from 'vitest'
import { controleerKeuze, eigenPeriode, isDag, licentiejaar, periodeNaam, periodesVoor, periodeTekst, plusDagen, verjaardag } from '../src/shared/organisaties/periode'

describe('datums', () => {
  it('herkent geldige datums', () => {
    expect(isDag('2026-12-02')).toBe(true)
    expect(isDag('2026-02-30')).toBe(false)
    expect(isDag('0000-00-00')).toBe(false)
    expect(isDag('2026-1-1')).toBe(false)
    expect(isDag(20261202)).toBe(false)
  })

  it('telt dagen op over maand- en jaargrenzen', () => {
    expect(plusDagen('2026-12-31', 1)).toBe('2027-01-01')
    expect(plusDagen('2026-03-01', -1)).toBe('2026-02-28')
    expect(plusDagen('2028-03-01', -1)).toBe('2028-02-29')
  })

  it('verjaardag van 29 februari is 28 februari in een gewoon jaar', () => {
    expect(verjaardag('2020-02-29', 2027)).toBe('2027-02-28')
    expect(verjaardag('2020-02-29', 2028)).toBe('2028-02-29')
  })
})

describe('licentiejaar', () => {
  it('het licentiejaar waarin vandaag valt, en het jaar ervoor', () => {
    expect(licentiejaar('2019-03-01', '2026-12-02')).toEqual({
      nu: { van: '2026-03-01', tot: '2027-03-01' },
      vorig: { van: '2025-03-01', tot: '2026-03-01' }
    })
  })

  it('vóór de verjaardag in dit kalenderjaar loopt het vorige licentiejaar nog', () => {
    expect(licentiejaar('2019-03-01', '2026-02-28').nu).toEqual({ van: '2025-03-01', tot: '2026-03-01' })
  })

  it('op de verjaardag zelf begint het nieuwe licentiejaar', () => {
    expect(licentiejaar('2019-03-01', '2026-03-01').nu).toEqual({ van: '2026-03-01', tot: '2027-03-01' })
  })

  it('start op 29 februari', () => {
    expect(licentiejaar('2020-02-29', '2027-02-28')).toEqual({
      nu: { van: '2027-02-28', tot: '2028-02-29' },
      vorig: { van: '2026-02-28', tot: '2027-02-28' }
    })
  })

  it('startdatum in de toekomst: terugrekenen zodat vandaag erin valt', () => {
    expect(licentiejaar('2027-06-01', '2026-12-02').nu).toEqual({ van: '2026-06-01', tot: '2027-06-01' })
  })

  it('zonder (geldige) startdatum het kalenderjaar', () => {
    const kalender = { nu: { van: '2026-01-01', tot: '2027-01-01' }, vorig: { van: '2025-01-01', tot: '2026-01-01' } }
    expect(licentiejaar(null, '2026-12-02')).toEqual(kalender)
    expect(licentiejaar('0000-00-00', '2026-12-02')).toEqual(kalender)
  })
})

describe('eigen periode', () => {
  it('tot is inclusief; de vorige periode is even lang en ligt direct ervoor', () => {
    expect(eigenPeriode('2026-01-01', '2026-01-31')).toEqual({
      nu: { van: '2026-01-01', tot: '2026-02-01' },
      vorig: { van: '2025-12-01', tot: '2026-01-01' }
    })
  })

  it('hele maanden: evenveel maanden ervoor (ook over een schrikkeljaar)', () => {
    expect(eigenPeriode('2025-01-01', '2025-12-31').vorig).toEqual({ van: '2024-01-01', tot: '2025-01-01' })
    expect(eigenPeriode('2026-01-01', '2026-03-31').vorig).toEqual({ van: '2025-10-01', tot: '2026-01-01' })
    expect(eigenPeriode('2026-03-01', '2027-02-28').vorig).toEqual({ van: '2025-03-01', tot: '2026-03-01' })
  })

  it('geen hele maanden: evenveel dagen ervoor', () => {
    expect(eigenPeriode('2026-01-10', '2026-01-19').vorig).toEqual({ van: '2025-12-31', tot: '2026-01-10' })
  })

  it('één dag', () => {
    expect(eigenPeriode('2026-05-05', '2026-05-05')).toEqual({
      nu: { van: '2026-05-05', tot: '2026-05-06' },
      vorig: { van: '2026-05-04', tot: '2026-05-05' }
    })
  })

  it('weigert van na tot en ongeldige datums', () => {
    expect(() => eigenPeriode('2026-02-01', '2026-01-01')).toThrow(/van.*na/i)
    expect(() => eigenPeriode('2026-02-30', '2026-03-01')).toThrow(/datum/i)
  })

  it('periodesVoor kiest per organisatie', () => {
    const org = { licentieStart: '2019-03-01' }
    expect(periodesVoor({ soort: 'licentiejaar' }, org, '2026-12-02').nu.van).toBe('2026-03-01')
    expect(periodesVoor({ soort: 'eigen', van: '2026-01-01', tot: '2026-01-31' }, org, '2026-12-02').nu.van).toBe('2026-01-01')
  })
})

describe('periodes in woorden', () => {
  it('kalenderjaar, hele maanden en losse datums', () => {
    expect(periodeNaam({ van: '2026-01-01', tot: '2027-01-01' })).toBe('2026')
    expect(periodeNaam({ van: '2025-08-01', tot: '2026-08-01' })).toBe('aug 2025 – jul 2026')
    expect(periodeNaam({ van: '2026-01-01', tot: '2026-04-01' })).toBe('jan – mrt 2026')
    expect(periodeNaam({ van: '2026-05-01', tot: '2026-06-01' })).toBe('mei 2026')
    expect(periodeNaam({ van: '2025-12-01', tot: '2026-01-01' })).toBe('dec 2025')
    expect(periodeNaam({ van: '2026-01-10', tot: '2026-01-20' })).toBe('10-1-2026 t/m 19-1-2026')
    expect(periodeNaam({ van: '2027-02-28', tot: '2028-02-29' })).toBe('28-2-2027 t/m 28-2-2028')
  })

  it('periodeTekst met de laatste dag erbij', () => {
    expect(periodeTekst({ van: '2025-08-01', tot: '2026-08-01' })).toBe('1-8-2025 t/m 31-7-2026')
  })
})

describe('controleerKeuze (van buiten, via IPC)', () => {
  it('accepteert geldige keuzes', () => {
    expect(controleerKeuze({ soort: 'licentiejaar' })).toEqual({ soort: 'licentiejaar' })
    expect(controleerKeuze({ soort: 'eigen', van: '2026-01-01', tot: '2026-12-31' })).toEqual({ soort: 'eigen', van: '2026-01-01', tot: '2026-12-31' })
  })

  it('weigert rommel en te lange periodes', () => {
    expect(() => controleerKeuze(null)).toThrow()
    expect(() => controleerKeuze({ soort: 'iets' })).toThrow()
    expect(() => controleerKeuze({ soort: 'eigen', van: 'x', tot: '2026-01-01' })).toThrow()
    expect(() => controleerKeuze({ soort: 'eigen', van: '2010-01-01', tot: '2026-01-01' })).toThrow(/10 jaar/)
  })
})
