// Highrise: organisaties, personen en notities uit de export van het oude CRM (alleen lezen).

export type HrKind = 'company' | 'person' | 'deal' | 'case'
export type HrActivityKind = 'note' | 'email' | 'task' | 'comment'

export interface HrField {
  label: string
  value: string
  /** Websites en LinkedIn zijn aanklikbaar. */
  link?: boolean
}

export interface HrCounts {
  notes: number
  emails: number
  tasks: number
}

export interface HrContact {
  id: string
  kind: HrKind
  name: string
  /** Functie (personen) */
  title?: string
  /** Organisatie van een persoon */
  companyId?: string
  companyName?: string
  tags: string[]
  city?: string
  country?: string
  /** Adressen, telefoon, e-mail, websites */
  contact: HrField[]
  /** De eigen velden uit Highrise (type organisatie, licentiemaand, ...) */
  details: HrField[]
  background?: string
  created?: string
  updated?: string
  addedBy?: string
  counts: HrCounts
}

/** Eén regel in de lijst. */
export interface HrListItem {
  id: string
  kind: HrKind
  name: string
  sub: string
  tags: string[]
  /** Gevonden in een notitie of e-mailonderwerp: een stukje tekst eromheen */
  snippet?: string
}

export interface HrActivity {
  id: string
  kind: HrActivityKind
  author: string
  /** ISO-datum (zonder tijdzone, zoals Highrise hem gaf) */
  written: string
  about: string
  subject?: string
  body: string
  /** De tekst is langer dan wat hier staat; de hele tekst via highriseBody */
  truncated?: boolean
  /** Bij welke organisatie/persoon dit hoort */
  contactId: string
  contactName: string
  /** In het dashboard toegevoegd (gedeeld via de SharePoint-map), niet uit de export */
  team?: boolean
  /** Door jou toegevoegd: je mag hem verwijderen */
  mine?: boolean
}

export interface HrDetail {
  contact: HrContact
  /** Organisatie van deze persoon */
  company?: HrListItem
  /** Personen bij deze organisatie */
  people: HrListItem[]
  /** Nieuwste eerst; bij een organisatie ook die van de personen */
  activity: HrActivity[]
  /** Taken over deze organisatie (of persoon) */
  tasks: HrTask[]
}

/** Aan deze medewerkers kan een taak toegewezen worden. */
export const HR_STAFF = ['Jim', 'Hans', 'Karin', 'Jordy', 'Enzo'] as const

/** "Jim Luca Widdershoven" -> "Jim" (als die in HR_STAFF staat) */
export function staffName(user: string | undefined): string | undefined {
  const first = String(user ?? '')
    .trim()
    .split(/\s+/)[0]
    ?.toLowerCase()
  return HR_STAFF.find((s) => s.toLowerCase() === first)
}

export interface HrTask {
  id: string
  text: string
  /** Een van HR_STAFF */
  assignee: string
  companyId: string
  companyName: string
  /** Eventueel ook een persoon bij die organisatie */
  personId?: string
  personName?: string
  /** YYYY-MM-DD */
  due?: string
  createdAt: string
  createdBy: string
  doneAt?: string
  doneBy?: string
}

export interface HrTaskInput {
  text: string
  assignee: string
  companyId: string
  personId?: string
  due?: string
}

export interface HrTaskPatch {
  done?: boolean
  assignee?: string
  /** null = geen datum */
  due?: string | null
  text?: string
}

/** Een gekoppelde mailbox (Outlook op het web in het dashboard) */
export interface HrMailbox {
  address: string
  /** Eigen sessie (cookies) per mailbox */
  partition: string
  url: string
}

/** Laatste activiteit van iedereen, nieuwste eerst */
export interface HrFeed {
  total: number
  items: HrActivity[]
}

export interface HrQuery {
  text: string
  kind: 'all' | HrKind
  tag?: string
  /** Ook zoeken in notities, taken en e-mailonderwerpen */
  inNotes: boolean
  sort: 'name' | 'updated'
  limit: number
}

export interface HrSearchResult {
  total: number
  items: HrListItem[]
}

export interface HrStatus {
  /** De gegevens staan klaar op deze pc */
  imported: boolean
  importedAt?: string
  /** De export waar de gegevens uit komen (volledige paden) */
  source?: string[]
  counts?: { company: number; person: number; deal: number; case: number; notes: number; emails: number; tasks: number }
  tags?: { tag: string; count: number }[]
  /** Bestanden uit de zip die niet gelezen konden worden */
  skipped?: number
  /** De export wordt nu (opnieuw) klaargezet */
  preparing?: HrProgress
  /** Hier zoekt het dashboard naar de export */
  searched?: string[]
  /** Klaarzetten van de gevonden export is mislukt */
  error?: string
  /** Wie er ingelogd is (auteur van nieuwe notities en taken) */
  user?: string
  /** Bijwerken via de Highrise-API (bovenop de export) */
  live?: HrLive
}

/** Zo vaak vraagt het dashboard Highrise wat er veranderd is (zolang iemand ingelogd is). */
export const HR_LIVE_MINUTES = 5

export interface HrLive {
  /** Er staat een Highrise-API-sleutel in de kluis waar deze gebruiker bij kan */
  configured: boolean
  /** Nu bezig met bijwerken */
  running: boolean
  /** "icares.highrisehq.com" */
  account?: string
  /** Laatst gelukt (ISO) */
  lastSync?: string
  /** Laatst iets nieuws binnengekomen (ISO) */
  lastChange?: string
  /** Vanaf dit moment wordt bijgewerkt (de export loopt tot ongeveer hier), ISO */
  since?: string
  /** Sinds de export via de API binnengekomen */
  changes?: { contacts: number; activity: number; deleted: number }
  error?: string
}

export interface HrProgress {
  stage: string
  done: number
  total: number
}

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12
}

/** "August 30, 2020 18:02" of "2013-04-10 14:07:33" -> "2020-08-30T18:02". Onbekend: de tekst zelf. */
export function hrDate(text: string | undefined): string {
  const s = String(text ?? '').trim()
  let m = /^([A-Za-z]+) (\d{1,2}), (\d{4})(?: (\d{1,2}):(\d{2}))?/.exec(s)
  if (m && MONTHS[m[1].toLowerCase()]) {
    const p = (n: number | string): string => String(n).padStart(2, '0')
    return `${m[3]}-${p(MONTHS[m[1].toLowerCase()])}-${p(m[2])}${m[4] ? `T${p(m[4])}:${m[5]}` : ''}`
  }
  m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(s)
  if (m) return m[2] ? `${m[1]}T${m[2]}` : m[1]
  return s
}
