// Technische namen van instrumenten (tests.type in de platformdatabase) en hun naam in het dashboard.
// Bekend uit de database van 2018. Nieuwere types (zoals Enneagram en Loopbaanwaarden) staan hier nog niet:
// die verschijnen onder "Overig" met hun technische naam, en kunnen dan hier worden toegevoegd.

export const INSTRUMENT_TYPES: Record<string, { naam: string; begeleiding: boolean }> = {
  career_choice_test: { naam: 'Beroepentest', begeleiding: true },
  capaz_study_test: { naam: 'CAPAZ-Studie', begeleiding: true },
  capaz_work_test: { naam: 'CAPAZ-Werk', begeleiding: true },
  cube8_photo_test: { naam: 'CUBE8 Fotoalbum', begeleiding: true },
  cube8_blackboard_test: { naam: 'CUBE8 Schoolbord', begeleiding: true },
  cube8_notice_board_test: { naam: 'CUBE8 Prikbord', begeleiding: true },
  oasez_test: { naam: 'OASE-Z', begeleiding: true },
  professional_aspects_test: { naam: 'Beroepsaspecten', begeleiding: true },
  physical_criteria_test: { naam: 'Functionele Beperkingen Lijst', begeleiding: true },
  handicaps: { naam: 'Functionele beperkingen (handicaps)', begeleiding: true },
  taco_test: { naam: 'TaCo’s', begeleiding: true },
  education_choice_test: { naam: 'Studiekeuzetest', begeleiding: false }
}

export function instrumentInfo(type: string): { naam: string; begeleiding: boolean } {
  return INSTRUMENT_TYPES[type] ?? { naam: type, begeleiding: false }
}
