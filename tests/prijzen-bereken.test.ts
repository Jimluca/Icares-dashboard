import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { bereken, questKorting, studyCenten } from '../src/shared/prijzen/bereken'
import { INGEBOUWDE_PRIJZEN as T } from '../src/shared/prijzen/catalogus'
import type { Keuze, StudyNiveau } from '../src/shared/prijzen/types'

const euro = (n: number) => Math.round(n * 100)
const totaalExcl = (k: Keuze) => {
  const u = bereken(k, T)
  expect(u.fout, u.fout).toBeUndefined()
  return u.subtotaal
}

describe('IP Standaard en Light', () => {
  it('Basis met 3 inbegrepen + 2 extra instrumenten, Skills Match en 1 extra professional', () => {
    const k: Keuze = {
      jaar: 2026,
      product: 'ip-standaard',
      pakket: 'basis',
      instrumenten: ['CUBE8', 'CAPAZ-Studie', 'Loopbaanwaarden', 'Enneagram', 'OASE-Z'],
      skillsMatch: true,
      extraProfessionals: 1
    }
    expect(totaalExcl(k)).toBe(euro(2150 + 2 * 165 + 450 + 250))
    const u = bereken(k, T)
    expect(u.regels.map((r) => r.wefact)).toEqual(['IPSt-BP', 'IP-XI', 'IP-XS', 'IP-XP'])
    expect(u.btwBedrag).toBe(Math.round(u.subtotaal * 0.21))
    expect(u.totaal).toBe(u.subtotaal + u.btwBedrag)
  })

  it('een gekozen module neemt één van de drie vrije plekken in (goedkoopst voor de klant)', () => {
    const k: Keuze = { jaar: 2026, product: 'ip-standaard', pakket: 'basis', instrumenten: ['CUBE8', 'Enneagram', 'OASE-Z'], modules: ['Rapportage'] }
    // 2 instrumenten + 1 module in het pakket, 1 instrument extra
    expect(totaalExcl(k)).toBe(euro(2150 + 165))
  })

  it('tipt als Groot of Compleet goedkoper is, maar houdt de keuze', () => {
    const k: Keuze = {
      jaar: 2026,
      product: 'ip-standaard',
      pakket: 'basis',
      instrumenten: ['Beroepsaspecten', 'CAPAZ-Studie', 'CAPAZ-Werk', 'CUBE8', 'Enneagram', 'Functionele Beperkingen Lijst', 'Loopbaanwaarden', 'OASE-Z', 'TaCo’s'],
      modules: ['Beroepenfilter', 'Functionele Beperkingen Filter', 'Rapportage']
    }
    const u = bereken(k, T)
    expect(u.subtotaal).toBe(euro(2150 + 7 * 165 + 2 * 300))
    expect(u.meldingen.join(' ')).toMatch(/Groot pakket is € 555,00 goedkoper/)
  })

  it('rekent bij Groot en Compleet geen extra instrumenten, en bij Compleet geen Skills Match', () => {
    expect(totaalExcl({ jaar: 2026, product: 'ip-standaard', pakket: 'groot', instrumenten: ['CUBE8', 'OASE-Z'], modules: ['Rapportage'] })).toBe(euro(3350))
    expect(totaalExcl({ jaar: 2026, product: 'ip-standaard', pakket: 'groot', skillsMatch: true })).toBe(euro(3350 + 450))
    expect(totaalExcl({ jaar: 2026, product: 'ip-standaard', pakket: 'compleet', skillsMatch: true })).toBe(euro(3600))
  })

  it('Light: extra professional met 10 cliënten en extra 100 cliënten', () => {
    expect(totaalExcl({ jaar: 2026, product: 'ip-light', pakket: 'compleet', extraProfessionals: 3, extra100: 1 })).toBe(euro(3600 + 3 * 30 + 250))
  })

  it('2027: Groot en Compleet zijn even duur', () => {
    expect(totaalExcl({ jaar: 2027, product: 'ip-standaard', pakket: 'groot' })).toBe(euro(3450))
    expect(totaalExcl({ jaar: 2027, product: 'ip-light', pakket: 'compleet' })).toBe(euro(3450))
  })
})

describe('IP Solo en Vijf', () => {
  it('Solo rekent per staffel', () => {
    expect(totaalExcl({ jaar: 2027, product: 'ip-solo', staffel: 25, pakket: 'groot' })).toBe(euro(1625))
    expect(
      totaalExcl({ jaar: 2026, product: 'ip-solo', staffel: 50, pakket: 'basis', instrumenten: ['CUBE8', 'OASE-Z'], modules: ['Rapportage', 'Beroepenfilter'] })
    ).toBe(euro(1450 + 400))
  })

  it('Solo zonder staffel geeft een fout', () => {
    expect(bereken({ jaar: 2026, product: 'ip-solo', pakket: 'basis' }, T).fout).toMatch(/aantal cliënten/)
  })

  it('Vijf: vaste prijs; bij Basis niet meer dan 3 instrumenten', () => {
    expect(totaalExcl({ jaar: 2027, product: 'ip-vijf', vijf: 'compleet' })).toBe(euro(445))
    expect(totaalExcl({ jaar: 2026, product: 'ip-vijf', vijf: 'basis', instrumenten: ['CUBE8', 'OASE-Z'], modules: ['Rapportage'] })).toBe(euro(285))
    expect(bereken({ jaar: 2026, product: 'ip-vijf', vijf: 'basis', instrumenten: ['CUBE8', 'OASE-Z', 'Enneagram', 'TaCo’s'] }, T).fout).toMatch(/Compleet/)
  })
})

describe('IPI', () => {
  it('prijs per cliënt volgens de tabel', () => {
    const u = bereken({ jaar: 2026, product: 'ipi', opties: 8, clienten: 3 }, T)
    expect(u.subtotaal).toBe(euro(3 * 83))
    expect(u.regels[0]).toMatchObject({ aantal: 3, stukCenten: euro(83), wefact: 'IPI-8' })
    expect(totaalExcl({ jaar: 2026, product: 'ipi', opties: 9, clienten: 1 })).toBe(euro(85))
  })

  it('weigert meer dan 9 opties', () => {
    expect(bereken({ jaar: 2026, product: 'ipi', opties: 10, clienten: 1 }, T).fout).toBeDefined()
  })
})

describe('IP Onderwijs en MEE', () => {
  it('Onderwijs is standaard vrijgesteld van BTW; BTW is kiesbaar', () => {
    const u = bereken({ jaar: 2027, product: 'ip-onderwijs', variant: 'bestaand', pakket: 'basis' }, T)
    expect(u.subtotaal).toBe(euro(560))
    expect(u.btwBedrag).toBe(0)
    const m = bereken({ jaar: 2027, product: 'ip-onderwijs', variant: 'bestaand', pakket: 'basis', btw: '21' }, T)
    expect(m.btwBedrag).toBe(euro(560 * 0.21))
    expect(u.regels[0].btwSoort).toBe('vrijgesteld')
  })

  it('extra verbruik per overschrijding van 100 cliënten: zelfde prijs als een extra professional (Light: 250)', () => {
    expect(totaalExcl({ jaar: 2026, product: 'ip-onderwijs', variant: 'bestaand', pakket: 'compleet', extra100: 2 })).toBe(euro(2150 + 2 * 150))
    expect(totaalExcl({ jaar: 2027, product: 'ip-mee', pakket: 'compleet', extra100: 1 })).toBe(euro(2000 + 150))
    expect(totaalExcl({ jaar: 2027, product: 'ip-standaard', pakket: 'compleet', extra100: 3 })).toBe(euro(3450 + 3 * 250))
    expect(totaalExcl({ jaar: 2027, product: 'ip-light', pakket: 'compleet', extraProfessionals: 1, extra100: 1 })).toBe(euro(3450 + 30 + 250))
    const u = bereken({ jaar: 2026, product: 'ip-standaard', pakket: 'basis', extra100: 1 }, T)
    expect(u.regels.at(-1)).toMatchObject({ omschrijving: 'Extra verbruik: overschrijding per 100 cliënten', wefact: 'IP-NC-100' })
  })

  it('Onderwijs Basis: CUBE8 en CAPAZ-Studie zitten erin, de rest kost extra', () => {
    expect(
      totaalExcl({ jaar: 2026, product: 'ip-onderwijs', variant: 'bestaand', pakket: 'basis', instrumenten: ['CUBE8', 'CAPAZ-Studie', 'OASE-Z'], extraProfessionals: 2, beroepensets: 1 })
    ).toBe(euro(540 + 165 + 2 * 150 + 300))
  })

  it('Onderwijs nieuwe klant 2026 heeft geen Groot pakket', () => {
    expect(bereken({ jaar: 2026, product: 'ip-onderwijs', variant: 'nieuw', pakket: 'groot' }, T).fout).toMatch(/Groot pakket/)
    expect(totaalExcl({ jaar: 2026, product: 'ip-onderwijs', variant: 'nieuw', pakket: 'basis', instrumenten: ['TaCo’s'] })).toBe(euro(600 + 175))
  })

  it('Onderwijs nieuwe klant 2027 heeft nog geen prijs', () => {
    expect(bereken({ jaar: 2027, product: 'ip-onderwijs', variant: 'nieuw', pakket: 'basis' }, T).fout).toMatch(/2027/)
  })

  it('MEE Basis: CAPAZ-Studie óf -Werk zit erin', () => {
    expect(totaalExcl({ jaar: 2026, product: 'ip-mee', pakket: 'basis', instrumenten: ['CAPAZ-Werk'] })).toBe(euro(540))
    expect(totaalExcl({ jaar: 2026, product: 'ip-mee', pakket: 'basis', instrumenten: ['CAPAZ-Werk', 'CAPAZ-Studie'] })).toBe(euro(540 + 165))
  })
})

describe('Quest', () => {
  it('startbedrag tot 50 leerlingen, daarboven per leerling', () => {
    expect(totaalExcl({ jaar: 2026, product: 'quest', leerlingen: 30 })).toBe(euro(400))
    expect(totaalExcl({ jaar: 2026, product: 'quest', leerlingen: 50 })).toBe(euro(400))
    expect(totaalExcl({ jaar: 2026, product: 'quest', leerlingen: 51 })).toBe(euro(408))
  })

  it('korting op het IPO-pakket bij combinatie', () => {
    expect([100, 101, 200, 201, 1000, 1001].map(questKorting)).toEqual([0, 10, 10, 20, 90, 100])
    const ipo: Keuze = { jaar: 2026, product: 'ip-onderwijs', variant: 'bestaand', pakket: 'compleet', beroepensets: 1 }
    const u = bereken({ jaar: 2026, product: 'quest', leerlingen: 150, metIpo: ipo }, T)
    expect(u.subtotaal).toBe(euro(150 * 8 + 2150 + 300 - 215))
    expect(u.regels.at(-1)?.omschrijving).toMatch(/10% korting/)
    const gratis = bereken({ jaar: 2026, product: 'quest', leerlingen: 1001, metIpo: ipo }, T)
    expect(gratis.subtotaal).toBe(euro(1001 * 8 + 300)) // pakket gratis, beroepenset niet gekort
  })
})

describe('Skills Match', () => {
  it('bundels en extra instrumenten bij een Combi-bundel', () => {
    expect(totaalExcl({ jaar: 2026, product: 'skills-match', bundel: 'combi-mini', instrumenten: ['CUBE8'] })).toBe(euro(1000 + 165))
    expect(totaalExcl({ jaar: 2026, product: 'skills-match', bundel: 'bundel' })).toBe(euro(1500))
    expect(bereken({ jaar: 2026, product: 'skills-match', bundel: 'mini', instrumenten: ['CUBE8'] }, T).fout).toMatch(/Combi/)
  })
})

describe('Study', () => {
  const tabel = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'study-2026.json'), 'utf8')) as Record<StudyNiveau, Record<string, number>>

  it.each(['MBO', 'HBO', 'WO'] as StudyNiveau[])('%s: alle bedragen uit de CRKBO-tabel 2026', (niveau) => {
    const fout: string[] = []
    for (const [n, centen] of Object.entries(tabel[niveau])) {
      const c = studyCenten(niveau, Number(n), 1.03)
      if (c !== centen) fout.push(`${n}: ${c} i.p.v. ${centen}`)
    }
    expect(fout).toEqual([])
    expect(Object.keys(tabel[niveau]).length).toBe(niveau === 'MBO' ? 250 : 300)
  })

  it('via bereken, met maximum per niveau', () => {
    const u = bereken({ jaar: 2026, product: 'study', niveau: 'HBO', opleidingen: 100 }, T)
    expect(u.subtotaal).toBe(380590)
    expect(u.btwBedrag).toBe(0)
    expect(bereken({ jaar: 2026, product: 'study', niveau: 'MBO', opleidingen: 251 }, T).fout).toMatch(/250/)
  })
})

describe('Training', () => {
  it('op locatie met kilometers, of bij Icares per persoon', () => {
    expect(totaalExcl({ jaar: 2027, product: 'training', training: 'locatie', km: 40 })).toBe(euro(575 + 30))
    expect(totaalExcl({ jaar: 2026, product: 'training', training: 'icares', personen: 3 })).toBe(euro(3 * 195))
  })
})

describe('BTW', () => {
  it('binnen en buiten de EU: 0% BTW, met eigen soort per regel', () => {
    const eu = bereken({ jaar: 2027, product: 'ip-standaard', pakket: 'basis', btw: 'eu' }, T)
    expect(eu.btwBedrag).toBe(0)
    expect(eu.totaal).toBe(euro(2200))
    expect(eu.regels.every((r) => r.btw === 0 && r.btwSoort === 'eu')).toBe(true)
    const buiten = bereken({ jaar: 2026, product: 'training', training: 'icares', personen: 2, btw: 'buiten-eu' }, T)
    expect(buiten.btwBedrag).toBe(0)
    expect(buiten.regels[0].btwSoort).toBe('buiten-eu')
  })

  it('Quest met IPO: de gekozen BTW geldt ook voor de IPO-regels', () => {
    const u = bereken({ jaar: 2026, product: 'quest', leerlingen: 150, btw: 'buiten-eu', metIpo: { jaar: 2026, product: 'ip-onderwijs', pakket: 'basis' } }, T)
    expect(u.regels.every((r) => r.btwSoort === 'buiten-eu')).toBe(true)
  })
})

describe('algemeen', () => {
  it('jaar zonder prijs geeft een duidelijke melding', () => {
    expect(bereken({ jaar: 2027, product: 'quest', leerlingen: 10 }, T).fout).toBe('Voor 2027 is nog geen prijs voor Icares Quest ingevuld.')
    expect(bereken({ jaar: 2030, product: 'ip-standaard', pakket: 'basis' }, T).fout).toMatch(/2030/)
  })

  it('negatieve of kapotte aantallen tellen niet mee', () => {
    expect(totaalExcl({ jaar: 2026, product: 'ip-standaard', pakket: 'compleet', extraProfessionals: -2 })).toBe(euro(3600))
  })
})
