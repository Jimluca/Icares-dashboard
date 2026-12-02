// De ingebouwde prijzen, overgenomen uit de prijslijsten 2026 en 2027 (SharePoint: 02 Prijslijsten),
// met de WeFact-productcodes uit het WeFact-productoverzicht. Ontbreekt een code, dan is die er (nog) niet in WeFact.
// De super admin kan alles overschrijven via Beheer > Prijzen (gedeeld bestand dashboard-prijzen.json).
import type { BasisInhoud, Btw, PakketPrijzen, Prijs, Prijstabel, ProductId, SoloStaffelPrijzen } from './types'

export const INSTRUMENTEN = [
  'Beroepsaspecten',
  'CAPAZ-Studie',
  'CAPAZ-Werk',
  'CUBE8',
  'Enneagram',
  'Functionele Beperkingen Lijst',
  'Loopbaanwaarden',
  'OASE-Z',
  'TaCo’s'
] as const

export const IP_MODULES = ['Beroepenfilter', 'Functionele Beperkingen Filter', 'Rapportage'] as const

export interface ProductInfo {
  id: ProductId
  naam: string
  /** Korte naam voor bestandsnamen (bijv. Licentieovk_IPStandaard_…). */
  code: string
  omschrijving: string
}

export const PRODUCTEN: ProductInfo[] = [
  { id: 'ip-standaard', naam: 'Icares Professional Standaard', code: 'IPStandaard', omschrijving: 'Jaarlicentie, 100 cliënten per professional' },
  { id: 'ip-light', naam: 'Icares Professional Light', code: 'IPLight', omschrijving: 'Jaarlicentie, extra professionals met 10 cliënten' },
  { id: 'ip-solo', naam: 'Icares Professional Solo', code: 'IPSolo', omschrijving: 'Eén professional, 12, 25 of 50 cliënten' },
  { id: 'ip-vijf', naam: 'Icares Professional Vijf', code: 'IPVijf', omschrijving: 'Eén professional, 5 cliënten, max. 5 jaar' },
  { id: 'ipi', naam: 'Icares Professional Individual (IPI)', code: 'IPI', omschrijving: 'Betalen per cliënt' },
  { id: 'ip-onderwijs', naam: 'Icares Professional Onderwijs', code: 'IPOnderwijs', omschrijving: 'Scholen, 100 cliënten per professional' },
  { id: 'ip-mee', naam: 'Icares Professional MEE', code: 'IPMEE', omschrijving: 'MEE-organisaties' },
  { id: 'quest', naam: 'Icares Quest', code: 'Quest', omschrijving: 'LOB voor scholen, per leerling' },
  { id: 'skills-match', naam: 'Icares Skills Match', code: 'ISM', omschrijving: 'Bundels van 20 of 100 cliënten' },
  { id: 'study', naam: 'Icares Study (Gouden licentie)', code: 'Study', omschrijving: 'Per gekoppelde opleiding' },
  { id: 'training', naam: 'Training Icares Professional', code: 'Training', omschrijving: 'Incompany of bij Icares' }
]

export function productInfo(id: ProductId): ProductInfo {
  return PRODUCTEN.find((p) => p.id === id)!
}

// ---------- hulpjes ----------

/** Prijs in euro's (mag met centen) met optionele WeFact-code. */
const p = (euro: number, wefact?: string): Prijs => (wefact ? { centen: Math.round(euro * 100), wefact } : { centen: Math.round(euro * 100) })

const VRIJ3: BasisInhoud = { vrij: 3 }
const IPO_BASIS: BasisInhoud = { vast: ['CAPAZ-Studie', 'CUBE8'] }
const MEE_BASIS: BasisInhoud = { vast: ['CUBE8'], eenVan: ['CAPAZ-Studie', 'CAPAZ-Werk'] }

function pakket(btw: Btw, basisInhoud: BasisInhoud, v: Omit<PakketPrijzen, 'soort' | 'btw' | 'basisInhoud'>): PakketPrijzen {
  return { soort: 'pakket', btw, basisInhoud, ...v }
}

function solo(
  basis: [number, number, number],
  groot: [number, number, number],
  compleet: [number, number, number],
  instrument: [number, number, number],
  module: [number, number, number],
  skillsMatch: [number, number, number],
  codes?: Record<12 | 25 | 50, Partial<Record<keyof SoloStaffelPrijzen, string>>>
): Record<12 | 25 | 50, SoloStaffelPrijzen> {
  const st = (i: 0 | 1 | 2, n: 12 | 25 | 50): SoloStaffelPrijzen => ({
    basis: p(basis[i], codes?.[n].basis),
    groot: p(groot[i], codes?.[n].groot),
    compleet: p(compleet[i], codes?.[n].compleet),
    instrument: p(instrument[i], codes?.[n].instrument),
    module: p(module[i], codes?.[n].module),
    skillsMatch: p(skillsMatch[i], codes?.[n].skillsMatch)
  })
  return { 12: st(0, 12), 25: st(1, 25), 50: st(2, 50) }
}

const SOLO_CODES_2026 = {
  12: { basis: 'IPS-12BP', groot: 'IPS-12GP', compleet: 'IPS-12CP', instrument: 'IPS-12XI', module: 'IPS-12XM', skillsMatch: 'IPS-12SM' },
  25: { basis: 'IPS-25BP', groot: 'IPS-25GP', compleet: 'IPS-25CP', instrument: 'IPS-25XI', module: 'IPS-25XM', skillsMatch: 'IPS-25SM' },
  50: { basis: 'IPS-50BP', groot: 'IPS-50GL', compleet: 'IPS-50CP', instrument: 'IPS-50XI', module: 'IPS-50XM', skillsMatch: 'IPS-50SM' }
}

// ---------- de prijzen ----------

export const INGEBOUWDE_PRIJZEN: Prijstabel = {
  jaren: [
    {
      jaar: 2026,
      producten: {
        'ip-standaard': pakket(21, VRIJ3, {
          basis: p(2150, 'IPSt-BP'),
          groot: p(3350, 'IPSt-GP'),
          compleet: p(3600, 'IPSt-CP'),
          instrument: p(165, 'IP-XI'),
          module: p(300, 'IP-XM'),
          skillsMatch: p(450, 'IP-XS'),
          extraProfessional: p(250, 'IP-XP'),
          extra100: p(250, 'IP-NC-100')
        }),
        'ip-light': pakket(21, VRIJ3, {
          basis: p(2150, 'IPL-BP'),
          groot: p(3350, 'IPL-GP'),
          compleet: p(3600, 'IPL-CP'),
          instrument: p(165, 'IP-XI'),
          module: p(300, 'IP-XM'),
          skillsMatch: p(450, 'IP-XS'),
          extraProfessional: p(30, 'IPL-XP'),
          extra100: p(250, 'IP-NC-100')
        }),
        'ip-solo': {
          soort: 'solo',
          btw: 21,
          staffels: solo([490, 850, 1450], [960, 1575, 2435], [1050, 1800, 2700], [100, 150, 200], [200, 300, 400], [300, 450, 600], SOLO_CODES_2026)
        },
        'ip-vijf': { soort: 'vijf', btw: 21, enkel: p(185, 'IPV-E'), basis: p(285, 'IPV-B'), compleet: p(430, 'IPV-C') },
        ipi: {
          soort: 'ipi',
          btw: 21,
          perOpties: [43, 48, 53, 58, 63, 68, 73, 78, 83, 85].map((e, i) => p(e, `IPI-${i}`))
        },
        'ip-onderwijs': {
          soort: 'onderwijs',
          varianten: {
            bestaand: pakket(0, IPO_BASIS, {
              basis: p(540, 'IPO-BP'),
              groot: p(1950, 'IPO-GP'),
              compleet: p(2150, 'IPO-CP'),
              instrument: p(165, 'IP-XI'),
              module: p(300, 'IP-XM'),
              skillsMatch: p(450, 'IP-XS'),
              extraProfessional: p(150, 'IPO-XP'),
              extra100: p(150, 'IPO-XC'),
              beroepenset: p(300, 'IP-XBT')
            }),
            nieuw: pakket(0, IPO_BASIS, {
              basis: p(600, 'IPO B26'),
              compleet: p(2150, 'IPO C26'),
              instrument: p(175, 'IPO XI26'),
              module: p(300, 'IP-XM'),
              skillsMatch: p(450, 'IP-XS'),
              extraProfessional: p(150, 'IPO-XP'),
              extra100: p(150, 'IPO-XC'),
              beroepenset: p(300, 'IP-XBT')
            })
          }
        },
        'ip-mee': pakket(21, MEE_BASIS, {
          basis: p(540, 'IPM-B'),
          groot: p(1950, 'IPM-GP'),
          compleet: p(2150),
          instrument: p(165, 'IP-XI'),
          module: p(300, 'IP-XM'),
          skillsMatch: p(450, 'IP-XS'),
          extraProfessional: p(150, 'XPM'),
          extra100: p(150)
        }),
        quest: { soort: 'quest', btw: 0, start: p(400), startTot: 50, perLeerling: p(8) },
        'skills-match': {
          soort: 'bundel',
          btw: 21,
          bundel: p(1500, 'ISM100'),
          mini: p(500, 'ISM20'),
          combi: p(3000, 'ISM-BT100'),
          combiMini: p(1000, 'ISM-BT20'),
          instrument: p(165, 'IP-XI'),
          module: p(300, 'IP-XM')
        },
        study: { soort: 'study', btw: 0, index: 1.03, max: { MBO: 250, HBO: 300, WO: 300 } },
        training: { soort: 'training', btw: 21, incompany: p(560, 'T-IC'), perKm: p(0.5, 'T-R'), perPersoon: p(195, 'T-E') }
      }
    },
    {
      jaar: 2027,
      producten: {
        'ip-standaard': pakket(21, VRIJ3, {
          basis: p(2200),
          groot: p(3450),
          compleet: p(3450),
          instrument: p(170),
          module: p(300, 'IP-XM'),
          skillsMatch: p(250),
          extraProfessional: p(250, 'IP-XP'),
          extra100: p(250, 'IP-NC-100')
        }),
        'ip-light': pakket(21, VRIJ3, {
          basis: p(2200, 'IPL-BP27'),
          groot: p(3450),
          compleet: p(3450, 'IPL-CP27'),
          instrument: p(170),
          module: p(300, 'IP-XM'),
          skillsMatch: p(250),
          extraProfessional: p(30, 'IPL-XP'),
          extra100: p(250, 'IP-NC-100')
        }),
        'ip-solo': {
          soort: 'solo',
          btw: 21,
          staffels: solo([505, 875, 1495], [990, 1625, 2515], [1025, 1700, 2600], [100, 150, 200], [200, 300, 400], [200, 300, 400])
        },
        'ip-vijf': { soort: 'vijf', btw: 21, enkel: p(190), basis: p(295), compleet: p(445) },
        ipi: {
          soort: 'ipi',
          btw: 21,
          perOpties: [44, 49, 54, 59, 65, 70, 75, 80, 85, 86].map((e, i) => p(e, i === 3 ? 'IPI327' : `IPI-${i}27`))
        },
        'ip-onderwijs': {
          soort: 'onderwijs',
          varianten: {
            bestaand: pakket(0, IPO_BASIS, {
              basis: p(560, 'IPO-BP27'),
              groot: p(2000),
              compleet: p(2000, 'IPO-CP27'),
              instrument: p(170),
              module: p(300, 'IP-XM'),
              skillsMatch: p(250),
              extraProfessional: p(150, 'IPO-XP'),
              extra100: p(150, 'IPO-XC'),
              beroepenset: p(300, 'IP-XBT')
            })
          }
        },
        'ip-mee': pakket(21, MEE_BASIS, {
          basis: p(560, 'IPM-B27'),
          groot: p(2000),
          compleet: p(2000),
          instrument: p(170),
          module: p(300, 'IP-XM'),
          skillsMatch: p(250),
          extraProfessional: p(150, 'XPM'),
          extra100: p(150)
        }),
        training: { soort: 'training', btw: 21, incompany: p(575), perKm: p(0.75), perPersoon: p(200) }
      }
    }
  ]
}
