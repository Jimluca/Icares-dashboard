import { describe, expect, it } from 'vitest'
import { INGEBOUWDE_PRIJZEN } from '../src/shared/prijzen/catalogus'
import { benodigdBereik, INDICATIE, maakDetail, maakRegels, metGeldendeStart, type LijstInvoer } from '../src/shared/organisaties/samenstellen'
import type { ClientDag, OrgRij, ProfRij } from '../src/shared/organisaties/types'
import { buitenPakket, pakketInhoud } from '../src/shared/organisaties/instrumenten'

const VANDAAG = '2026-12-02'
const orgs: OrgRij[] = [
  { id: 20, naam: 'zorg BV', status: 'active', licentietype: 'normal', licentieStart: '2020-03-01', ipiPrijs: false },
  { id: 10, naam: 'Albeda', status: 'active', licentietype: 'normal', licentieStart: '2018-01-01', ipiPrijs: false },
  { id: 30, naam: 'Coach Solo', status: 'active', licentietype: 'solo', licentieStart: null, ipiPrijs: false }
]
const dagen = (orgId: number, dag: string, aantal: number): ClientDag => ({ orgId, dag, aantal })
const prof = (orgId: number, aangemaakt: string, verwijderd: string | null = null): ProfRij => ({ orgId, aangemaakt, verwijderd })

const invoer = (p: Partial<LijstInvoer> = {}): LijstInvoer => ({
  orgs,
  clienten: [dagen(10, '2026-02-01', 230), dagen(10, '2025-06-01', 180), dagen(20, '2026-04-01', 150), dagen(20, '2026-02-01', 40), dagen(30, '2026-05-01', 30)],
  professionals: [prof(10, '2020-01-01'), prof(10, '2025-09-01'), prof(20, '2021-01-01'), prof(30, '2022-01-01')],
  correcties: {},
  onderwijsMappen: ['Albeda College'],
  tabel: INGEBOUWDE_PRIJZEN,
  keuze: { soort: 'licentiejaar' },
  vandaag: VANDAAG,
  ...p
})

describe('lijst samenstellen', () => {
  it('A–Z, voorstel en extra verbruik', () => {
    const r = maakRegels(invoer())
    expect(r.map((x) => x.naam)).toEqual(['Albeda', 'Coach Solo', 'zorg BV'])

    const albeda = r[0]
    expect(albeda).toMatchObject({ product: 'ip-onderwijs', productAangepast: false, groep: 'onderwijs' })
    expect(albeda.periode).toEqual({ van: '2026-01-01', tot: '2027-01-01' })
    expect(albeda.clienten).toEqual({ nu: 230, vorig: 180 })
    expect(albeda.professionals).toEqual({ nu: 2, vorig: 2 })
    expect(albeda.afgenomen).toBe(200)
    expect(albeda.extra).toMatchObject({ soort: 'bedrag', teVeel: 30, keer: 1, bedragCenten: 15000, prijsUitleg: 'prijstabel 2026' })

    const zorg = r[2]
    expect(zorg.periode).toEqual({ van: '2026-03-01', tot: '2027-03-01' })
    expect(zorg.clienten).toEqual({ nu: 150, vorig: 40 })
    expect(zorg).toMatchObject({ product: 'ip-standaard', groep: 'professional', afgenomen: 100 })
    expect(zorg.extra).toMatchObject({ teVeel: 50, bedragCenten: 25000 })

    const solo = r[1]
    expect(solo).toMatchObject({ product: 'ip-solo', afgenomen: null, extra: { soort: 'geen-afgenomen' } })
  })

  it('correcties gaan voor het voorstel', () => {
    const r = maakRegels(
      invoer({
        correcties: {
          10: { product: 'ip-onderwijs', afgenomen: 300, door: 'Test', op: '2026-12-01T10:00:00.000Z' },
          20: { product: 'ip-light', door: 'Test', op: '2026-12-01T10:00:00.000Z' },
          30: { product: 'ip-solo', afgenomen: 25, door: 'Test', op: '2026-12-01T10:00:00.000Z' }
        }
      })
    )
    const [albeda, solo, zorg] = r
    expect(albeda).toMatchObject({ afgenomen: 300, afgenomenAangepast: true, extra: { teVeel: 0, bedragCenten: 0 } })
    expect(zorg).toMatchObject({ product: 'ip-light', productAangepast: true, afgenomen: 10, afgenomenAangepast: false })
    expect(zorg.voorstel).toEqual({ product: 'ip-standaard', afgenomen: 10 })
    expect(zorg.extra).toMatchObject({ teVeel: 140, keer: 2, bedragCenten: 50000 })
    expect(solo.extra).toEqual({ soort: 'geen-prijs', clienten: 30, afgenomen: 25, teVeel: 5 })
  })

  it('aangepaste begindatum van de licentie', () => {
    const correcties = { 20: { licentieStart: '2025-08-01', door: 'Test', op: 'x' } }
    const r = maakRegels(invoer({ correcties }))
    const zorg = r[2]
    expect(zorg).toMatchObject({ licentieStart: '2025-08-01', licentieStartAangepast: true, licentieStartPlatform: '2020-03-01' })
    expect(zorg.periode).toEqual({ van: '2026-08-01', tot: '2027-08-01' })
    expect(r[0].licentieStartAangepast).toBe(false)
    expect(metGeldendeStart(orgs, correcties).find((o) => o.id === 20)?.licentieStart).toBe('2025-08-01')
  })

  it('eigen periode voor iedereen gelijk', () => {
    const r = maakRegels(invoer({ keuze: { soort: 'eigen', van: '2026-01-01', tot: '2026-03-31' } }))
    expect(r.every((x) => x.periode.van === '2026-01-01' && x.periode.tot === '2026-04-01')).toBe(true)
    expect(r[2].clienten).toEqual({ nu: 40, vorig: 0 })
  })

  it('benodigd bereik voor de cliëntenquery', () => {
    expect(benodigdBereik(orgs, { soort: 'licentiejaar' }, VANDAAG)).toEqual({ van: '2025-01-01', tot: '2027-03-01' })
    expect(benodigdBereik(orgs, { soort: 'eigen', van: '2026-01-01', tot: '2026-01-31' }, VANDAAG)).toEqual({ van: '2025-12-01', tot: '2026-02-01' })
    expect(benodigdBereik([], { soort: 'licentiejaar' }, VANDAAG)).toEqual({ van: '2025-01-01', tot: '2027-01-01' })
  })
})

describe('pakket', () => {
  it('inhoud per pakket', () => {
    expect(pakketInhoud(null, undefined)).toBeNull()
    expect(pakketInhoud('basis', ['CUBE8', 'Onbekend'])).toEqual(['CUBE8'])
    expect(pakketInhoud('groot', undefined)).toContain('Rapportage')
    expect(pakketInhoud('groot', undefined)).not.toContain('Skills Match')
    expect(pakketInhoud('compleet', undefined)).toContain('Skills Match')
  })

  it('gebruikt maar niet in het pakket (Beroepentest zit er altijd in, CUBE8-varianten samen)', () => {
    const t = (type: string, nu: number) => ({ type, naam: type, begeleiding: true, gestart: { nu, vorig: 0 }, afgerond: { nu: 0, vorig: 0 } })
    const lijst = [t('career_choice_test', 5), t('cube8_photo_test', 2), t('cube8_blackboard_test', 1), t('capaz_work_test', 3), t('oasez_test', 0), t('capaz_study_test', 4)]
    expect(buitenPakket(lijst, ['CAPAZ-Studie'])).toEqual([
      { naam: 'CAPAZ-Werk', keer: 3 },
      { naam: 'CUBE8', keer: 3 }
    ])
    expect(buitenPakket(lijst, null)).toEqual([])
  })

  it('pakket uit de correctie in de regel en het detail; product blijft dan voorstel', () => {
    const [albeda] = maakRegels(invoer({ correcties: { 10: { pakket: 'basis', instrumenten: ['CUBE8'], door: 'Test', op: 'x' } } }))
    expect(albeda).toMatchObject({ product: 'ip-onderwijs', productAangepast: false, pakket: 'basis', inPakket: ['CUBE8'] })
    const d = maakDetail(albeda, [{ type: 'capaz_study_test', gestart: '2026-03-01', afgerond: null }], { soort: 'licentiejaar' }, [
      { id: 2, rol: 'professional', status: 'active', naam: 'Zus', email: 'z@x.nl', aangemaakt: null, laatstIngelogd: null, clienten: 0 },
      { id: 1, rol: 'organization manager', status: 'active', naam: 'anna', email: 'a@x.nl', aangemaakt: null, laatstIngelogd: null, clienten: 4 }
    ])
    expect(d.buitenPakket).toEqual([{ naam: 'CAPAZ-Studie', keer: 1 }])
    expect(d.mensen.map((m) => m.naam)).toEqual(['anna', 'Zus'])
  })
})

describe('detail', () => {
  it('instrumenten en de indicatie bij een eigen periode', () => {
    const keuze = { soort: 'eigen' as const, van: '2026-01-01', tot: '2026-12-31' }
    const [albeda] = maakRegels(invoer({ keuze }))
    const d = maakDetail(albeda, [{ type: 'career_choice_test', gestart: '2026-02-03', afgerond: '2026-02-04' }], keuze)
    expect(d.eigenPeriode).toBe(true)
    expect(d.waarschuwingen).toEqual([INDICATIE])
    expect(d.instrumenten[0]).toMatchObject({ naam: 'Beroepentest', gestart: { nu: 1, vorig: 0 } })
  })

  it('licentiejaar: geen indicatie', () => {
    const [albeda] = maakRegels(invoer())
    expect(maakDetail(albeda, [], { soort: 'licentiejaar' }).waarschuwingen).toEqual([])
  })
})
