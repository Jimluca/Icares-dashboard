import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { onderwijsMappen } from '../src/main/organisaties/klantmappen'
import { controleerInvoer, correctieBestand, laadCorrecties, slaCorrectieOp } from '../src/main/organisaties/opslag'

let sales = ''
const klanten = (): string => path.join(sales, '01 Klanten', 'Icares Professional')

beforeEach(() => {
  sales = fs.mkdtempSync(path.join(os.tmpdir(), 'org-opslag-'))
  fs.mkdirSync(klanten(), { recursive: true })
})
afterEach(() => fs.rmSync(sales, { recursive: true, force: true }))

describe('correctiebestand', () => {
  it('zonder bestand: geen correcties en geen waarschuwing', () => {
    expect(laadCorrecties(sales)).toEqual({ correcties: {} })
  })

  it('opslaan, opnieuw lezen en terug naar voorstel', () => {
    const op1 = new Date('2026-12-02T10:00:00.000Z')
    const c = slaCorrectieOp(sales, 79, { product: 'ip-onderwijs', afgenomen: 900 }, null, 'Jim', op1)
    expect(c).toEqual({ product: 'ip-onderwijs', afgenomen: 900, door: 'Jim', op: '2026-12-02T10:00:00.000Z' })
    slaCorrectieOp(sales, 80, { product: 'ip-light' }, null, 'Jordy', op1)
    expect(laadCorrecties(sales).correcties).toEqual({
      79: { product: 'ip-onderwijs', afgenomen: 900, door: 'Jim', op: '2026-12-02T10:00:00.000Z' },
      80: { product: 'ip-light', door: 'Jordy', op: '2026-12-02T10:00:00.000Z' }
    })
    expect(fs.existsSync(`${correctieBestand(sales)}.bak`)).toBe(true)
    expect(fs.existsSync(`${correctieBestand(sales)}.tmp`)).toBe(false)

    expect(slaCorrectieOp(sales, 79, null, '2026-12-02T10:00:00.000Z', 'Jim')).toBeNull()
    expect(Object.keys(laadCorrecties(sales).correcties)).toEqual(['80'])
  })

  it('conflict: een collega heeft dezelfde organisatie intussen aangepast', () => {
    slaCorrectieOp(sales, 79, { product: 'ip-onderwijs' }, null, 'Jim', new Date('2026-12-02T10:00:00.000Z'))
    expect(() => slaCorrectieOp(sales, 79, { product: 'ip-standaard' }, null, 'Jordy')).toThrow(/collega/)
    expect(() => slaCorrectieOp(sales, 79, { product: 'ip-standaard' }, '2026-12-01T00:00:00.000Z', 'Jordy')).toThrow(/collega/)
    expect(laadCorrecties(sales).correcties[79].product).toBe('ip-onderwijs')
  })

  it('ontbrekende map: duidelijke melding', () => {
    fs.rmSync(path.join(sales, '01 Klanten'), { recursive: true })
    expect(() => slaCorrectieOp(sales, 1, { product: 'intern' }, null, 'Jim')).toThrow(/niet gevonden.*SharePoint/)
  })

  it('kapot bestand: lezen geeft een waarschuwing, opslaan weigert', () => {
    fs.writeFileSync(correctieBestand(sales), '{ kapot')
    const r = laadCorrecties(sales)
    expect(r.correcties).toEqual({})
    expect(r.waarschuwing).toMatch(/kon niet gelezen worden/)
    expect(() => slaCorrectieOp(sales, 1, { product: 'intern' }, null, 'Jim')).toThrow(/beschadigd/)
  })

  it('ongeldige regels in het bestand worden overgeslagen', () => {
    fs.writeFileSync(
      correctieBestand(sales),
      JSON.stringify({ organisaties: { 5: { product: 'raar', door: 'x', op: 'y' }, abc: { product: 'ipi', door: 'x', op: 'y' }, 6: { product: 'ipi', door: 'x', op: 'y' } } })
    )
    expect(Object.keys(laadCorrecties(sales).correcties)).toEqual(['6'])
  })
})

describe('invoer controleren', () => {
  it('geldig', () => {
    expect(controleerInvoer({ product: 'ip-mee', afgenomen: 200 })).toEqual({ product: 'ip-mee', afgenomen: 200 })
    expect(controleerInvoer({ product: 'ip-mee' })).toEqual({ product: 'ip-mee' })
    expect(controleerInvoer({ product: 'ip-mee', afgenomen: null })).toEqual({ product: 'ip-mee' })
    expect(controleerInvoer(null)).toBeNull()
  })

  it('pakket en instrumenten; zonder iets = null', () => {
    expect(controleerInvoer({ pakket: 'basis', instrumenten: ['OASE-Z', 'CUBE8', 'Rapportage'] })).toEqual({ pakket: 'basis', instrumenten: ['CUBE8', 'OASE-Z', 'Rapportage'] })
    expect(controleerInvoer({ pakket: 'compleet', instrumenten: ['CUBE8'] })).toEqual({ pakket: 'compleet' })
    expect(controleerInvoer({ product: '', afgenomen: null, pakket: '' })).toBeNull()
    expect(controleerInvoer({})).toBeNull()
    expect(() => controleerInvoer({ pakket: 'mega' })).toThrow(/pakket/)
    expect(() => controleerInvoer({ pakket: 'basis', instrumenten: ['Toverbal'] })).toThrow(/instrument/)
  })

  it('begindatum van de licentie', () => {
    expect(controleerInvoer({ licentieStart: '2026-03-01' })).toEqual({ licentieStart: '2026-03-01' })
    expect(() => controleerInvoer({ licentieStart: '2026-02-30' })).toThrow(/begindatum/)
  })

  it('alleen een pakket opslaan (product blijft voorstel)', () => {
    const c = slaCorrectieOp(sales, 12, { pakket: 'groot' }, null, 'Jim', new Date('2026-12-02T10:00:00.000Z'))
    expect(c).toEqual({ pakket: 'groot', door: 'Jim', op: '2026-12-02T10:00:00.000Z' })
    expect(laadCorrecties(sales).correcties[12]).toEqual(c)
  })

  it('ongeldig product of aantal', () => {
    expect(() => controleerInvoer({ product: 'quest' })).toThrow(/product/)
    expect(() => controleerInvoer({ product: 'ip-mee', afgenomen: -1 })).toThrow(/aantal/)
    expect(() => controleerInvoer({ product: 'ip-mee', afgenomen: 2.5 })).toThrow(/aantal/)
    expect(() => controleerInvoer({ product: 'ip-mee', afgenomen: 2_000_000 })).toThrow(/aantal/)
  })
})

describe('klantmappen', () => {
  it('leest de submappen van 02 Onderwijsversie', () => {
    const o = path.join(klanten(), '02 Onderwijsversie')
    fs.mkdirSync(path.join(o, 'Albeda College'), { recursive: true })
    fs.mkdirSync(path.join(o, 'Curio'))
    fs.writeFileSync(path.join(o, 'Logo.pdf'), '')
    expect(onderwijsMappen(sales).sort()).toEqual(['Albeda College', 'Curio'])
  })

  it('zonder map: leeg', () => {
    expect(onderwijsMappen(path.join(sales, 'bestaat-niet'))).toEqual([])
  })
})
