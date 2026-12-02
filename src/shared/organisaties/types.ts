// Organisaties en verbruik: de typen voor scherm, hoofdproces en rekenwerk.
// Datums altijd als 'YYYY-MM-DD'. Bedragen in centen.

export type OrgProduct =
  | 'ip-standaard'
  | 'ip-light'
  | 'ip-onderwijs'
  | 'ip-mee'
  | 'ip-solo'
  | 'ip-vijf'
  | 'ipi'
  | 'skills-match'
  | 'intern'

export const ORG_PRODUCTEN: OrgProduct[] = ['ip-standaard', 'ip-light', 'ip-onderwijs', 'ip-mee', 'ip-solo', 'ip-vijf', 'ipi', 'skills-match', 'intern']

export const PRODUCT_NAMEN: Record<OrgProduct, string> = {
  'ip-standaard': 'IP Standaard',
  'ip-light': 'IP Light',
  'ip-onderwijs': 'IP Onderwijs',
  'ip-mee': 'IP MEE',
  'ip-solo': 'IP Solo',
  'ip-vijf': 'IP Vijf',
  ipi: 'IPI',
  'skills-match': 'Skills Match',
  intern: 'Intern/demo'
}

/** Tabje in de lijst. */
export type OrgGroep = 'onderwijs' | 'professional' | 'overig'

/** Wat de gebruiker bovenaan kiest. Bij 'eigen' is `tot` inclusief. */
export type PeriodeKeuze = { soort: 'licentiejaar' } | { soort: 'eigen'; van: string; tot: string }

/** Een periode; `tot` telt NIET mee. */
export interface Periode {
  van: string
  tot: string
}

// ---------- ruwe rijen uit de database (of het testbestand) ----------

export interface OrgRij {
  id: number
  naam: string
  /** null als de database geen statuskolom heeft */
  status: string | null
  licentietype: string | null
  licentieStart: string | null
  /** Er staat een <IPIPrice> in de notities. */
  ipiPrijs: boolean
}

/** Aantal nieuwe cliëntaccounts van één organisatie op één dag. */
export interface ClientDag {
  orgId: number
  dag: string
  aantal: number
}

export interface ProfRij {
  orgId: number
  aangemaakt: string
  verwijderd: string | null
}

/** Eén afname van een instrument door een cliënt. */
export interface AfnameRij {
  type: string
  gestart: string | null
  afgerond: string | null
}

/** Welke kolommen de database heeft (voor uitleg en filters in het scherm). */
export interface BronInfo {
  heeftStatus: boolean
  heeftLicentietype: boolean
  heeftVerwijderd: boolean
}

// ---------- correcties (gedeeld bestand) ----------

/** Pakket van de licentie. */
export type OrgPakket = 'basis' | 'groot' | 'compleet'

export const PAKKET_NAMEN: Record<OrgPakket, string> = { basis: 'Basis', groot: 'Groot', compleet: 'Compleet' }

/** Wat de gebruiker heeft aangepast. Elk veld dat ontbreekt = voorstel (of: niet ingevuld). */
export interface CorrectieInvoer {
  product?: OrgProduct
  afgenomen?: number
  pakket?: OrgPakket
  /** Bij Basis: de gekozen instrumenten en modules (namen uit de prijscatalogus, plus "Skills Match"). */
  instrumenten?: string[]
  /** Begindatum van de licentie (YYYY-MM-DD), als die in het platform niet klopt. */
  licentieStart?: string
}

export interface OrgCorrectie extends CorrectieInvoer {
  door: string
  op: string
}

/** Een organisatiemanager of professional van de organisatie. */
export interface OrgPersoon {
  id: number
  rol: 'organization manager' | 'professional'
  status: string
  naam: string
  email: string
  aangemaakt: string | null
  laatstIngelogd: string | null
  /** Aantal gekoppelde cliënten. */
  clienten: number
}

// ---------- uitkomst ----------

export interface Telling {
  nu: number
  vorig: number
}

export type ExtraVerbruik =
  | {
      soort: 'bedrag'
      clienten: number
      afgenomen: number
      teVeel: number
      keer: number
      prijsCenten: number
      bedragCenten: number
      /** Bijv. "prijstabel 2026" of "standaardprijs (geen prijs in de prijstabel)". */
      prijsUitleg: string
    }
  /** Solo en Vijf: wel te veel, maar geen prijs. */
  | { soort: 'geen-prijs'; clienten: number; afgenomen: number; teVeel: number }
  /** Solo zonder ingevuld afgenomen aantal. */
  | { soort: 'geen-afgenomen' }
  /** IPI, Skills Match, Intern/demo en Nog indelen. */
  | { soort: 'nvt' }

export interface OrgRegel {
  id: number
  naam: string
  status: string | null
  licentietype: string | null
  /** De begindatum die geldt (aangepast, of uit het platform). */
  licentieStart: string | null
  licentieStartAangepast: boolean
  /** De begindatum zoals die in het platform staat. */
  licentieStartPlatform: string | null
  /** null = Nog indelen */
  product: OrgProduct | null
  productAangepast: boolean
  groep: OrgGroep
  periode: Periode
  vorige: Periode
  clienten: Telling
  professionals: Telling
  /** Aantal professionalaccounts vandaag; basis voor het voorstel van het afgenomen aantal. */
  professionalsVandaag: number
  afgenomen: number | null
  afgenomenAangepast: boolean
  /** Voorstel: product volgens licentietype/hints; afgenomen volgens het product dat nu geldt. */
  voorstel: { product: OrgProduct | null; afgenomen: number | null }
  correctie: OrgCorrectie | null
  extra: ExtraVerbruik
  /** null = nog niet ingevuld */
  pakket: OrgPakket | null
  /** Instrumenten en modules in het pakket (bij Groot/Compleet: alles); null = niet bekend. */
  inPakket: string[] | null
}

export interface InstrumentTelling {
  type: string
  naam: string
  begeleiding: boolean
  gestart: Telling
  afgerond: Telling
}

export interface OrgOverzicht {
  regels: OrgRegel[]
  bron: BronInfo
  waarschuwingen: string[]
}

export interface OrgDetail {
  regel: OrgRegel
  instrumenten: InstrumentTelling[]
  /** Gebruikt in deze periode, maar niet in het pakket (alleen als het pakket bekend is). */
  buitenPakket: { naam: string; keer: number }[]
  mensen: OrgPersoon[]
  eigenPeriode: boolean
  waarschuwingen: string[]
}
