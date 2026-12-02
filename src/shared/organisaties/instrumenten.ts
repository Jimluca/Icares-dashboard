// Technische namen van instrumenten (tests.type in de platformdatabase) en hun naam in het dashboard.
// Bekend uit de database van 2018. Nieuwere types (zoals Enneagram en Loopbaanwaarden) staan hier nog niet:
// die verschijnen onder "Overig" met hun technische naam, en kunnen dan hier worden toegevoegd.
import { INSTRUMENTEN, IP_MODULES } from '../prijzen/catalogus'
import type { InstrumentTelling, OrgPakket } from './types'

const [BEROEPSASPECTEN, CAPAZ_STUDIE, CAPAZ_WERK, CUBE8, , FBL, , OASEZ, TACOS] = INSTRUMENTEN

/** `pakket` = de naam in de prijscatalogus (voor de vergelijking met het pakket van de organisatie). */
export const INSTRUMENT_TYPES: Record<string, { naam: string; begeleiding: boolean; pakket?: string }> = {
  career_choice_test: { naam: 'Beroepentest', begeleiding: true, pakket: 'Beroepentest' },
  capaz_study_test: { naam: 'CAPAZ-Studie', begeleiding: true, pakket: CAPAZ_STUDIE },
  capaz_work_test: { naam: 'CAPAZ-Werk', begeleiding: true, pakket: CAPAZ_WERK },
  cube8_photo_test: { naam: 'CUBE8 Fotoalbum', begeleiding: true, pakket: CUBE8 },
  cube8_blackboard_test: { naam: 'CUBE8 Schoolbord', begeleiding: true, pakket: CUBE8 },
  cube8_notice_board_test: { naam: 'CUBE8 Prikbord', begeleiding: true, pakket: CUBE8 },
  oasez_test: { naam: 'OASE-Z', begeleiding: true, pakket: OASEZ },
  professional_aspects_test: { naam: 'Beroepsaspecten', begeleiding: true, pakket: BEROEPSASPECTEN },
  physical_criteria_test: { naam: 'Functionele Beperkingen Lijst', begeleiding: true, pakket: FBL },
  handicaps: { naam: 'Functionele beperkingen (handicaps)', begeleiding: true },
  taco_test: { naam: 'TaCo’s', begeleiding: true, pakket: TACOS },
  education_choice_test: { naam: 'Studiekeuzetest', begeleiding: false }
}

export function instrumentInfo(type: string): { naam: string; begeleiding: boolean; pakket?: string } {
  return INSTRUMENT_TYPES[type] ?? { naam: type, begeleiding: false }
}

/** Wat je bij een Basispakket kunt aanvinken: de instrumenten en modules uit de prijslijst, en Skills Match. */
export const SKILLS_MATCH = 'Skills Match'
export const PAKKET_KEUZES: string[] = [...INSTRUMENTEN, ...IP_MODULES, SKILLS_MATCH]

/** De Beroepentest zit in elk pakket. */
export const ALTIJD_INBEGREPEN = ['Beroepentest']

/** Wat er in het pakket zit: Groot = alle instrumenten en modules, Compleet = ook Skills Match, Basis = wat gekozen is. */
export function pakketInhoud(pakket: OrgPakket | null, gekozen: string[] | undefined): string[] | null {
  if (!pakket) return null
  if (pakket === 'groot') return [...INSTRUMENTEN, ...IP_MODULES]
  if (pakket === 'compleet') return [...PAKKET_KEUZES]
  return (gekozen ?? []).filter((x) => PAKKET_KEUZES.includes(x))
}

/** Begeleidingsinstrumenten die in deze periode gestart zijn maar niet in het pakket zitten (CUBE8-varianten samen). */
export function buitenPakket(instrumenten: InstrumentTelling[], inPakket: string[] | null): { naam: string; keer: number }[] {
  if (!inPakket) return []
  const per = new Map<string, number>()
  for (const i of instrumenten) {
    const naam = INSTRUMENT_TYPES[i.type]?.pakket
    if (!naam || i.gestart.nu === 0 || ALTIJD_INBEGREPEN.includes(naam) || inPakket.includes(naam)) continue
    per.set(naam, (per.get(naam) ?? 0) + i.gestart.nu)
  }
  return [...per].map(([naam, keer]) => ({ naam, keer })).sort((a, b) => a.naam.localeCompare(b.naam, 'nl'))
}
