import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bestandsnaam, klantmapVoor, productMap, veiligeNaam, vrijeNaam } from '../src/main/documenten/klantmap'

let sales: string
beforeEach(() => {
  sales = fs.mkdtempSync(path.join(os.tmpdir(), 'klantmap-'))
})
afterEach(() => fs.rmSync(sales, { recursive: true, force: true }))

describe('klantmap', () => {
  it('kiest de map per product', () => {
    expect(productMap('ip-standaard')).toEqual(['01 Klanten', 'Icares Professional', '01 Marktgerichte versie'])
    expect(productMap('ip-onderwijs')).toEqual(['01 Klanten', 'Icares Professional', '02 Onderwijsversie'])
    expect(productMap('ip-vijf')).toEqual(['01 Klanten', 'Icares Professional', '03 Vijf IP'])
    expect(productMap('ipi')).toEqual(['01 Klanten', 'Icares Professional', '04 IPIndividual'])
    expect(productMap('skills-match')).toEqual(['01 Klanten', 'Icares Professional', '05 Icares Skills Match'])
    expect(productMap('quest')).toEqual(['01 Klanten', 'Icares Quest'])
    expect(productMap('study')).toEqual(['01 Klanten', 'Icares Study', '01 Gouden organisaties algemeen'])
  })

  it('gebruikt een bestaande klantmap, ook met andere hoofdletters of spaties', () => {
    const bestaand = path.join(sales, '01 Klanten', 'Icares Professional', '01 Marktgerichte versie', 'Re-integratiePunt')
    fs.mkdirSync(bestaand, { recursive: true })
    expect(klantmapVoor(sales, 'ip-light', 're-integratie punt')).toEqual({ map: bestaand, nieuw: false })
  })

  it('maakt een nieuwe klantmap als die er nog niet is', () => {
    fs.mkdirSync(path.join(sales, '01 Klanten', 'Icares Quest'), { recursive: true })
    const r = klantmapVoor(sales, 'quest', 'Pius X College')
    expect(r).toEqual({ map: path.join(sales, '01 Klanten', 'Icares Quest', 'Pius X College'), nieuw: true })
  })

  it('weigert als de productmap ontbreekt (SharePoint niet gesynchroniseerd)', () => {
    expect(() => klantmapVoor(sales, 'quest', 'Pius X')).toThrow(/Icares Quest.*niet gevonden/)
  })

  it('maakt veilige namen', () => {
    expect(veiligeNaam('O&O werkt: B.V. / "test"?')).toBe('O&O werkt B.V. test')
    expect(veiligeNaam('  ..  ')).toBe('')
  })

  it('bestandsnaam zoals nu gebruikelijk', () => {
    expect(bestandsnaam('licentie', 'IPStandaard', 'Arbotaal', new Date(2026, 11, 1))).toBe('Licentieovk_IPStandaard_Arbotaal_1-12-2026.docx')
    expect(bestandsnaam('offerte', 'IPSolo', 'PIT re-integratie & coaching', new Date(2026, 8, 16))).toBe('Offerte_IPSolo_PIT re-integratie & coaching_16-9-2026.docx')
    // Een map mag niet op een punt eindigen, een stuk van een bestandsnaam wel
    expect(bestandsnaam('licentie', 'IPLight', 'Arbotaal B.V.', new Date(2026, 11, 1))).toBe('Licentieovk_IPLight_Arbotaal B.V._1-12-2026.docx')
    expect(veiligeNaam('Arbotaal B.V.')).toBe('Arbotaal B.V')
  })

  it('overschrijft nooit: (2), (3) …', () => {
    fs.writeFileSync(path.join(sales, 'Offerte_X_Y_1-12-2026.docx'), 'a')
    fs.writeFileSync(path.join(sales, 'Offerte_X_Y_1-12-2026 (2).pdf'), 'a')
    expect(vrijeNaam(sales, 'Offerte_X_Y_1-12-2026.docx')).toBe('Offerte_X_Y_1-12-2026 (3).docx')
    expect(vrijeNaam(sales, 'Offerte_Z_1-12-2026.docx')).toBe('Offerte_Z_1-12-2026.docx')
  })
})
