import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { laadPrijzen, prijsBestand, slaPrijzenOp } from '../src/main/prijzen/opslag'
import { INGEBOUWDE_PRIJZEN } from '../src/shared/prijzen/catalogus'
import { controleerPrijstabel, nieuwJaar, samenvoegen } from '../src/shared/prijzen/jaar'
import type { PakketPrijzen, Prijstabel } from '../src/shared/prijzen/types'

let root: string
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'prijzen-'))
  fs.mkdirSync(path.join(root, '02 Prijslijsten'))
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

const standaard = (t: Prijstabel, jaar: number) => t.jaren.find((j) => j.jaar === jaar)!.producten['ip-standaard'] as PakketPrijzen

describe('samenvoegen', () => {
  it('gedeelde prijzen winnen per jaar en product; de rest blijft ingebouwd', () => {
    const gedeeld: Prijstabel = {
      jaren: [{ jaar: 2027, producten: { quest: { soort: 'quest', btw: 0, start: { centen: 41200 }, startTot: 50, perLeerling: { centen: 824 } } } }]
    }
    const t = samenvoegen(INGEBOUWDE_PRIJZEN, gedeeld)
    const j27 = t.jaren.find((j) => j.jaar === 2027)!
    expect(j27.producten.quest).toBeDefined()
    expect(j27.producten['ip-standaard']).toEqual(standaard(INGEBOUWDE_PRIJZEN, 2027))
    expect(t.jaren.map((j) => j.jaar)).toEqual([2026, 2027])
  })
})

describe('nieuw jaar', () => {
  it('verhoogt met een percentage, rondt af op hele euro’s en wist de WeFact-codes', () => {
    const t = nieuwJaar(INGEBOUWDE_PRIJZEN, 2027, 2028, 3)
    const s = standaard(t, 2028)
    expect(s.basis).toEqual({ centen: 226600 }) // 2200 * 1,03 = 2266
    expect(s.module).toEqual({ centen: 30900 })
    const tr = t.jaren.find((j) => j.jaar === 2028)!.producten.training
    expect(tr?.soort === 'training' && tr.perKm.centen).toBe(77) // kleine bedragen op centen
    expect(standaard(t, 2027)).toEqual(standaard(INGEBOUWDE_PRIJZEN, 2027)) // bron ongewijzigd
  })

  it('vermenigvuldigt de Study-index', () => {
    const t = nieuwJaar(INGEBOUWDE_PRIJZEN, 2026, 2028, 3)
    const st = t.jaren.find((j) => j.jaar === 2028)!.producten.study
    expect(st?.soort === 'study' && st.index).toBe(1.0609)
  })

  it('weigert een jaar dat al bestaat of een bronjaar dat ontbreekt', () => {
    expect(() => nieuwJaar(INGEBOUWDE_PRIJZEN, 2026, 2027, 3)).toThrow(/bestaat al/)
    expect(() => nieuwJaar(INGEBOUWDE_PRIJZEN, 2020, 2028, 3)).toThrow(/2020/)
  })
})

describe('controle', () => {
  it('accepteert de ingebouwde prijzen en weigert kapotte bedragen of dubbele jaren', () => {
    expect(() => controleerPrijstabel(INGEBOUWDE_PRIJZEN)).not.toThrow()
    const kapot = JSON.parse(JSON.stringify(INGEBOUWDE_PRIJZEN)) as Prijstabel
    ;(kapot.jaren[0].producten['ip-standaard'] as PakketPrijzen).basis.centen = -5
    expect(() => controleerPrijstabel(kapot)).toThrow(/Ongeldig bedrag/)
    expect(() => controleerPrijstabel({ jaren: [INGEBOUWDE_PRIJZEN.jaren[0], INGEBOUWDE_PRIJZEN.jaren[0]] })).toThrow(/dubbel/)
    expect(() => controleerPrijstabel({})).toThrow(/ongeldig/)
  })
})

describe('gedeeld bestand', () => {
  it('zonder bestand: ingebouwde prijzen', () => {
    const r = laadPrijzen(root)
    expect(r.bron).toBe('ingebouwd')
    expect(r.tabel).toEqual(INGEBOUWDE_PRIJZEN)
  })

  it('opslaan en opnieuw laden, met de vorige versie als .bak', () => {
    const eerst = laadPrijzen(root)
    const t = nieuwJaar(eerst.tabel, 2027, 2028, 3)
    slaPrijzenOp(root, t, eerst.versie, 'Test medewerker')
    const daarna = laadPrijzen(root)
    expect(daarna.bron).toBe('gedeeld')
    expect(daarna.tabel.bijgewerkt?.door).toBe('Test medewerker')
    expect(daarna.tabel.jaren.map((j) => j.jaar)).toEqual([2026, 2027, 2028])

    slaPrijzenOp(root, daarna.tabel, daarna.versie, 'Test medewerker')
    expect(fs.existsSync(`${prijsBestand(root)}.bak`)).toBe(true)
  })

  it('weigert op te slaan als iemand anders het bestand intussen wijzigde', () => {
    const a = laadPrijzen(root)
    slaPrijzenOp(root, a.tabel, a.versie, 'A')
    expect(() => slaPrijzenOp(root, a.tabel, a.versie, 'B')).toThrow(/intussen door iemand anders gewijzigd/)
  })

  it('geeft een duidelijke fout als de SharePoint-map ontbreekt', () => {
    const leeg = fs.mkdtempSync(path.join(os.tmpdir(), 'geen-sharepoint-'))
    try {
      expect(() => slaPrijzenOp(leeg, INGEBOUWDE_PRIJZEN, 'geen', 'A')).toThrow(/02 Prijslijsten/)
    } finally {
      fs.rmSync(leeg, { recursive: true, force: true })
    }
  })

  it('een kapot gedeeld bestand geeft een melding en valt terug op ingebouwd', () => {
    fs.writeFileSync(prijsBestand(root), '{ kapot')
    const r = laadPrijzen(root)
    expect(r.bron).toBe('ingebouwd')
    expect(r.waarschuwing).toMatch(/kon niet gelezen worden/)
  })
})
