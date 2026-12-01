import { describe, expect, it } from 'vitest'
import { INGEBOUWDE_PRIJZEN, PRODUCTEN } from '../src/shared/prijzen/catalogus'
import type { ProductId } from '../src/shared/prijzen/types'

const jaar = (j: number) => INGEBOUWDE_PRIJZEN.jaren.find((x) => x.jaar === j)!

describe('ingebouwde prijzen', () => {
  it('heeft voor elk product prijzen voor 2026', () => {
    for (const p of PRODUCTEN) expect(jaar(2026).producten[p.id], p.id).toBeDefined()
  })

  it('mist in 2027 alleen Quest, Skills Match en Study (daar is nog geen prijslijst voor)', () => {
    const zonder = PRODUCTEN.map((p) => p.id).filter((id) => !jaar(2027).producten[id])
    expect(zonder.sort()).toEqual(['quest', 'skills-match', 'study'] satisfies ProductId[])
    const ipo = jaar(2027).producten['ip-onderwijs']
    expect(ipo?.soort === 'onderwijs' && ipo.varianten.nieuw).toBeFalsy()
  })

  it('bevat de bedragen uit de prijslijsten', () => {
    const st27 = jaar(2027).producten['ip-standaard']
    expect(st27?.soort === 'pakket' && st27.basis.centen).toBe(220000)
    const ipi26 = jaar(2026).producten.ipi
    expect(ipi26?.soort === 'ipi' && ipi26.perOpties[9]).toEqual({ centen: 8500, wefact: 'IPI-9' })
    const tr27 = jaar(2027).producten.training
    expect(tr27?.soort === 'training' && tr27.perKm.centen).toBe(75)
    const solo26 = jaar(2026).producten['ip-solo']
    expect(solo26?.soort === 'solo' && solo26.staffels[50].groot).toEqual({ centen: 243500, wefact: 'IPS-50GL' })
  })

  it('heeft 10 IPI-bedragen per jaar en de afwijkende WeFact-code IPI327', () => {
    for (const j of [2026, 2027]) {
      const ipi = jaar(j).producten.ipi
      expect(ipi?.soort === 'ipi' && ipi.perOpties.length).toBe(10)
    }
    const ipi27 = jaar(2027).producten.ipi
    expect(ipi27?.soort === 'ipi' && ipi27.perOpties[3].wefact).toBe('IPI327')
  })
})
