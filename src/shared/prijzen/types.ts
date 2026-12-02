// De prijstabel en de keuzes van de rekenhulp. Bedragen altijd in centen (gehele getallen).

export type ProductId =
  | 'ip-standaard'
  | 'ip-light'
  | 'ip-solo'
  | 'ip-vijf'
  | 'ipi'
  | 'ip-onderwijs'
  | 'ip-mee'
  | 'quest'
  | 'skills-match'
  | 'study'
  | 'training'

/** Standaard-BTW van een product in de prijstabel: 21 = 21% BTW, 0 = vrijgesteld (CRKBO) */
export type Btw = 21 | 0

/** BTW op een offerte of factuur: 21%, vrijgesteld (CRKBO), verlegd (verkoop binnen de EU) of 0% (verkoop buiten de EU). */
export type BtwSoort = '21' | 'vrijgesteld' | 'eu' | 'buiten-eu'

/** Eén bedrag, met de WeFact-productcode als die bekend is. */
export interface Prijs {
  centen: number
  wefact?: string
}

/** Wat er in het Basispakket zit. */
export interface BasisInhoud {
  /** Altijd inbegrepen (bijv. CUBE8 en CAPAZ-Studie bij IP Onderwijs). */
  vast?: string[]
  /** Eén van deze is inbegrepen (MEE: CAPAZ-Studie óf CAPAZ-Werk). */
  eenVan?: string[]
  /** Zoveel instrumenten naar keuze; maximaal één daarvan mag een module zijn. */
  vrij?: number
}

/** IP Standaard, Light, MEE en de varianten van IP Onderwijs. */
export interface PakketPrijzen {
  soort: 'pakket'
  btw: Btw
  basis: Prijs
  basisInhoud: BasisInhoud
  /** Ontbreekt als er geen Groot pakket is (bijv. IP Onderwijs nieuwe klant 2026). */
  groot?: Prijs
  compleet: Prijs
  instrument: Prijs
  module: Prijs
  skillsMatch: Prijs
  /** Extra professional account (Standaard/Onderwijs/MEE: met 100 cliënten; Light: met 10 cliënten). */
  extraProfessional: Prijs
  /** Light: overschrijding of testinzet voor 100 cliënten extra. */
  extra100?: Prijs
  /** IP Onderwijs: extra beroepenset in een andere taal of ander land. */
  beroepenset?: Prijs
}

export interface OnderwijsPrijzen {
  soort: 'onderwijs'
  varianten: { bestaand?: PakketPrijzen; nieuw?: PakketPrijzen }
}

export type SoloStaffel = 12 | 25 | 50

export interface SoloStaffelPrijzen {
  basis: Prijs
  groot: Prijs
  compleet: Prijs
  instrument: Prijs
  module: Prijs
  skillsMatch: Prijs
}

export interface SoloPrijzen {
  soort: 'solo'
  btw: Btw
  staffels: Record<SoloStaffel, SoloStaffelPrijzen>
}

export interface VijfPrijzen {
  soort: 'vijf'
  btw: Btw
  enkel: Prijs
  basis: Prijs
  compleet: Prijs
}

export interface IpiPrijzen {
  soort: 'ipi'
  btw: Btw
  /** Prijs per cliënt voor Beroepentest + 0 … 9 opties (10 bedragen). */
  perOpties: Prijs[]
}

export interface QuestPrijzen {
  soort: 'quest'
  btw: Btw
  /** Startbedrag tot en met `startTot` leerlingen. */
  start: Prijs
  startTot: number
  perLeerling: Prijs
}

export interface BundelPrijzen {
  soort: 'bundel'
  btw: Btw
  bundel: Prijs
  mini: Prijs
  combi: Prijs
  combiMini: Prijs
  instrument: Prijs
  module: Prijs
}

export type StudyNiveau = 'MBO' | 'HBO' | 'WO'

export interface StudyPrijzen {
  soort: 'study'
  btw: Btw
  /** Vermenigvuldiging van de basisstaffel (2026: 1,03). */
  index: number
  max: Record<StudyNiveau, number>
  wefact?: string
}

export interface TrainingPrijzen {
  soort: 'training'
  btw: Btw
  incompany: Prijs
  perKm: Prijs
  perPersoon: Prijs
}

export type ProductPrijzen =
  | PakketPrijzen
  | OnderwijsPrijzen
  | SoloPrijzen
  | VijfPrijzen
  | IpiPrijzen
  | QuestPrijzen
  | BundelPrijzen
  | StudyPrijzen
  | TrainingPrijzen

export interface Jaarprijzen {
  jaar: number
  /** Ontbreekt een product, dan is er voor dat jaar nog geen prijs. */
  producten: Partial<Record<ProductId, ProductPrijzen>>
}

export interface Prijstabel {
  jaren: Jaarprijzen[]
  bijgewerkt?: { door: string; op: string }
}

// ---------- keuzes en uitkomst van de rekenhulp ----------

export type Pakket = 'basis' | 'groot' | 'compleet'

export interface Keuze {
  jaar: number
  product: ProductId
  /** Overschrijft de standaard-BTW van het product. */
  btw?: BtwSoort
  pakket?: Pakket
  /** IP Onderwijs */
  variant?: 'bestaand' | 'nieuw'
  /** IP Solo */
  staffel?: SoloStaffel
  /** IP Vijf */
  vijf?: 'enkel' | 'basis' | 'compleet'
  /** Alle gekozen instrumenten en modules (ook die in het pakket zitten). */
  instrumenten?: string[]
  modules?: string[]
  skillsMatch?: boolean
  extraProfessionals?: number
  /** Extra verbruik: aantal overschrijdingen van 100 cliënten */
  extra100?: number
  beroepensets?: number
  /** IPI */
  opties?: number
  clienten?: number
  /** Quest */
  leerlingen?: number
  /** Quest gecombineerd met IP Onderwijs: de IPO-keuze. */
  metIpo?: Keuze
  /** Skills Match */
  bundel?: 'bundel' | 'mini' | 'combi' | 'combi-mini'
  /** Study */
  niveau?: StudyNiveau
  opleidingen?: number
  /** Training */
  training?: 'locatie' | 'icares'
  km?: number
  personen?: number
}

export interface Regel {
  omschrijving: string
  aantal: number
  stukCenten: number
  bedragCenten: number
  wefact?: string
  /** Tarief: 21 of 0 */
  btw: Btw
  btwSoort: BtwSoort
}

export interface Uitkomst {
  regels: Regel[]
  subtotaal: number
  btwBedrag: number
  totaal: number
  /** Tips en waarschuwingen (bijv. "Compleet is € … goedkoper"). */
  meldingen: string[]
  /** Gevuld als er niet gerekend kan worden; dan zijn regels en bedragen leeg. */
  fout?: string
}
