import { describe, expect, it } from 'vitest'
import { INGEBOUWDE_PRIJZEN } from '../src/shared/prijzen/catalogus'
import type { Prijstabel } from '../src/shared/prijzen/types'
import type { ClientDag, ProfRij } from '../src/shared/organisaties/types'
import { extraVerbruik, prijsExtra100, telAfnames, telClienten, telProfessionals, verandering } from '../src/shared/organisaties/verbruik'

const P = { van: '2026-01-01', tot: '2027-01-01' }
const V = { van: '2025-01-01', tot: '2026-01-01' }

describe('tellen', () => {
  it('cliënten: van telt mee, tot niet', () => {
    const dagen: ClientDag[] = [
      { orgId: 7, dag: '2025-12-31', aantal: 4 },
      { orgId: 7, dag: '2026-01-01', aantal: 2 },
      { orgId: 7, dag: '2026-12-31', aantal: 3 },
      { orgId: 7, dag: '2027-01-01', aantal: 9 }
    ]
    expect(telClienten(dagen, P)).toBe(5)
    expect(telClienten(dagen, V)).toBe(4)
  })

  it('professionals op de einddatum, met verwijderde accounts', () => {
    const rijen: ProfRij[] = [
      { orgId: 7, aangemaakt: '2024-05-01', verwijderd: null },
      { orgId: 7, aangemaakt: '2025-06-01', verwijderd: '2025-12-31' }, // weg vóór de peildatum van V
      { orgId: 7, aangemaakt: '2025-06-01', verwijderd: '2026-01-01' }, // op de peildatum nog meegeteld
      { orgId: 7, aangemaakt: '2026-01-01', verwijderd: null } // aangemaakt op de peildatum: telt niet voor V
    ]
    expect(telProfessionals(rijen, V, '2026-12-02')).toBe(2)
  })

  it('einddatum in de toekomst: de stand van vandaag', () => {
    const rijen: ProfRij[] = [
      { orgId: 7, aangemaakt: '2026-06-01', verwijderd: null },
      { orgId: 7, aangemaakt: '2026-12-02', verwijderd: null },
      { orgId: 7, aangemaakt: '2026-12-03', verwijderd: null }, // morgen (kan niet, maar telt niet)
      { orgId: 7, aangemaakt: '2025-01-01', verwijderd: '2026-11-01' }
    ]
    expect(telProfessionals(rijen, P, '2026-12-02')).toBe(2)
  })
})

describe('verandering', () => {
  it('stijging, daling, nieuw en gelijk', () => {
    expect(verandering({ nu: 12, vorig: 10 })).toEqual({ verschil: 2, procent: 20, soort: 'stijging' })
    expect(verandering({ nu: 0, vorig: 5 })).toEqual({ verschil: -5, procent: -100, soort: 'daling' })
    expect(verandering({ nu: 3, vorig: 0 })).toEqual({ verschil: 3, procent: null, soort: 'nieuw' })
    expect(verandering({ nu: 0, vorig: 0 })).toEqual({ verschil: 0, procent: null, soort: 'gelijk' })
    expect(verandering({ nu: 7, vorig: 7 })).toEqual({ verschil: 0, procent: 0, soort: 'gelijk' })
    expect(verandering({ nu: 2, vorig: 3 }).procent).toBe(-33)
  })
})

describe('prijs voor 100 extra cliënten', () => {
  it('uit de prijstabel, per product', () => {
    expect(prijsExtra100(INGEBOUWDE_PRIJZEN, 'ip-standaard', 2026)).toEqual({ centen: 25000, uitleg: 'prijstabel 2026' })
    expect(prijsExtra100(INGEBOUWDE_PRIJZEN, 'ip-light', 2027)).toEqual({ centen: 25000, uitleg: 'prijstabel 2027' })
    expect(prijsExtra100(INGEBOUWDE_PRIJZEN, 'ip-onderwijs', 2026)).toEqual({ centen: 15000, uitleg: 'prijstabel 2026' })
    expect(prijsExtra100(INGEBOUWDE_PRIJZEN, 'ip-mee', 2026)).toEqual({ centen: 15000, uitleg: 'prijstabel 2026' })
  })

  it('jaar zonder prijzen: eerder jaar, anders het eerste jaar', () => {
    expect(prijsExtra100(INGEBOUWDE_PRIJZEN, 'ip-standaard', 2025)).toEqual({ centen: 25000, uitleg: 'prijstabel 2026' })
    expect(prijsExtra100(INGEBOUWDE_PRIJZEN, 'ip-standaard', 2030)).toEqual({ centen: 25000, uitleg: 'prijstabel 2027' })
  })

  it('aangepaste prijs in de tabel wordt gebruikt', () => {
    const t: Prijstabel = JSON.parse(JSON.stringify(INGEBOUWDE_PRIJZEN))
    const ipo = t.jaren[0].producten['ip-onderwijs']
    if (ipo?.soort !== 'onderwijs' || !ipo.varianten.bestaand) throw new Error('testopzet')
    ipo.varianten.bestaand.extra100 = { centen: 17500 }
    expect(prijsExtra100(t, 'ip-onderwijs', 2026)?.centen).toBe(17500)
  })

  it('zonder extra100 de standaardprijs, met uitleg', () => {
    const leeg: Prijstabel = { jaren: [] }
    expect(prijsExtra100(leeg, 'ip-standaard', 2026)).toEqual({ centen: 25000, uitleg: 'standaardprijs (staat niet in de prijstabel)' })
    expect(prijsExtra100(leeg, 'ip-mee', 2026)?.centen).toBe(15000)
  })

  it('geen prijs bij andere producten', () => {
    expect(prijsExtra100(INGEBOUWDE_PRIJZEN, 'ip-solo', 2026)).toBeNull()
    expect(prijsExtra100(INGEBOUWDE_PRIJZEN, 'ipi', 2026)).toBeNull()
  })
})

describe('extra verbruik', () => {
  const prijs = { centen: 25000, uitleg: 'prijstabel 2026' }

  it('per begonnen 100', () => {
    expect(extraVerbruik('ip-standaard', 330, 300, prijs)).toEqual({
      soort: 'bedrag', clienten: 330, afgenomen: 300, teVeel: 30, keer: 1, prijsCenten: 25000, bedragCenten: 25000, prijsUitleg: 'prijstabel 2026'
    })
    expect(extraVerbruik('ip-standaard', 430, 300, prijs)).toMatchObject({ teVeel: 130, keer: 2, bedragCenten: 50000 })
    expect(extraVerbruik('ip-standaard', 400, 300, prijs)).toMatchObject({ teVeel: 100, keer: 1, bedragCenten: 25000 })
  })

  it('niet over het afgenomen aantal: 0', () => {
    expect(extraVerbruik('ip-onderwijs', 300, 300, prijs)).toMatchObject({ soort: 'bedrag', teVeel: 0, keer: 0, bedragCenten: 0 })
    expect(extraVerbruik('ip-onderwijs', 10, 300, prijs)).toMatchObject({ teVeel: 0, bedragCenten: 0 })
  })

  it('Solo en Vijf: wel te veel, geen prijs', () => {
    expect(extraVerbruik('ip-solo', 30, 25, null)).toEqual({ soort: 'geen-prijs', clienten: 30, afgenomen: 25, teVeel: 5 })
    expect(extraVerbruik('ip-solo', 30, null, null)).toEqual({ soort: 'geen-afgenomen' })
  })

  it('niet van toepassing', () => {
    expect(extraVerbruik('ipi', 30, null, null)).toEqual({ soort: 'nvt' })
    expect(extraVerbruik('intern', 30, null, null)).toEqual({ soort: 'nvt' })
    expect(extraVerbruik(null, 30, null, null)).toEqual({ soort: 'nvt' })
  })
})

describe('afnames per instrument', () => {
  it('telt gestart en afgerond per periode, begeleiding eerst', () => {
    const r = telAfnames(
      [
        { type: 'education_choice_test', gestart: '2026-02-01', afgerond: '2026-02-01' },
        { type: 'career_choice_test', gestart: '2026-03-01', afgerond: null },
        { type: 'career_choice_test', gestart: '2025-12-30', afgerond: '2026-01-02' },
        { type: 'capaz_study_test', gestart: '2025-05-01', afgerond: '2025-05-01' },
        { type: 'onbekend_type', gestart: '2026-04-01', afgerond: null },
        { type: 'oasez_test', gestart: '2024-01-01', afgerond: '2024-01-01' } // buiten beide periodes
      ],
      P,
      V
    )
    expect(r.map((i) => i.naam)).toEqual(['Beroepentest', 'CAPAZ-Studie', 'onbekend_type', 'Studiekeuzetest'])
    expect(r[0]).toEqual({ type: 'career_choice_test', naam: 'Beroepentest', begeleiding: true, gestart: { nu: 1, vorig: 1 }, afgerond: { nu: 1, vorig: 0 } })
    expect(r[1]).toMatchObject({ gestart: { nu: 0, vorig: 1 }, afgerond: { nu: 0, vorig: 1 } })
    expect(r[2]).toMatchObject({ begeleiding: false, gestart: { nu: 1, vorig: 0 } })
  })
})
