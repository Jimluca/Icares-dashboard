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
  /** Gemaakt in CRM Icares (niet uit Highrise): mag ook weer verwijderd worden */
  crm?: boolean
  /** Uit Highrise, maar in CRM Icares aangepast */
  edited?: boolean
}

/** De contactgegevens die je in CRM Icares invult, met het label waaronder ze bij het contact staan. */
export const HR_CONTACT_FIELDS = [
  { key: 'email', label: 'E-mail (werk)', title: 'E-mail' },
  { key: 'phone', label: 'Telefoon (werk)', title: 'Telefoon' },
  { key: 'mobile', label: 'Telefoon (mobiel)', title: 'Mobiel' },
  { key: 'website', label: 'Website (werk)', title: 'Website', link: true },
  { key: 'address', label: 'Adres (werk)', title: 'Adres' },
  { key: 'linkedin', label: 'LinkedIn', title: 'LinkedIn', link: true }
] as const
export type HrContactFieldKey = (typeof HR_CONTACT_FIELDS)[number]['key']

/** Nieuw contact of nieuwe organisatie in CRM Icares */
export interface HrContactInput {
  kind: 'company' | 'person'
  /** Naam van de organisatie, of voor- en achternaam */
  name: string
  /** Functie (personen) */
  title?: string
  /** Bij een bestaande organisatie */
  companyId?: string
  /** Of: meteen een nieuwe organisatie met deze naam */
  newCompany?: string
  fields?: Partial<Record<HrContactFieldKey, string>>
  tags?: string[]
  background?: string
}

/** Aanpassen (ook van contacten uit Highrise); companyId null = niet meer bij een organisatie */
export interface HrContactPatch {
  name?: string
  title?: string
  companyId?: string | null
  newCompany?: string
  /** Leeg = dat gegeven weghalen */
  fields?: Partial<Record<HrContactFieldKey, string>>
  tags?: string[]
  background?: string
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
  /** Bijlagen (bijv. van een verstuurde mail) */
  files?: HrFile[]
  /** Door jou toegevoegd: je mag hem verwijderen */
  mine?: boolean
}

/** Een bestand bij een contact: een bijlage van een verstuurde mail (in CRM Icares) of uit Highrise */
export interface HrFile {
  name: string
  size?: number
  /** Om te openen: "crm:<pad in de SharePoint-map>" of "hr:<adres in Highrise>"; leeg = niet bewaard (te groot) */
  ref?: string
  /** Wanneer (ISO, lokaal) */
  written?: string
  /** Bij welke mail of notitie */
  subject?: string
  /** Bij welk contact (bij een organisatie ook die van haar personen) */
  contactName?: string
}

/** Het tabblad Bestanden van een contact */
export interface HrFiles {
  files: HrFile[]
  /** Bestanden uit Highrise: 'ok', 'geen-sleutel' (geen API-sleutel in de kluis) of een foutmelding */
  highrise: string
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

/** "Jim Luca Widdershoven" of "Jim-Luca" -> "Jim" (als die in HR_STAFF staat) */
export function staffName(user: string | undefined): string | undefined {
  const first = String(user ?? '')
    .trim()
    .split(/[\s-]+/)[0]
    ?.toLowerCase()
  return HR_STAFF.find((s) => s.toLowerCase() === first)
}

export interface HrTask {
  id: string
  text: string
  /** Een van HR_STAFF */
  assignee: string
  /** Over welke organisatie (mag leeg: een eigen taak, bijv. "facturen controleren") */
  companyId?: string
  companyName?: string
  /** Eventueel ook een persoon bij die organisatie */
  personId?: string
  personName?: string
  /** YYYY-MM-DD */
  due?: string
  /** Komt telkens terug: na afvinken schuift de datum door */
  repeat?: HrRepeat
  /** Een afgevinkte keer van deze herhalende taak (alleen nog te verwijderen) */
  occurrenceOf?: string
  /** Wie hem (het laatst) aan deze persoon gaf; iemand anders dan jezelf = melding tot je op Klaar klikt */
  assignedBy?: string
  /** Gemaakt uit een mail op support@ */
  source?: HrTaskSource
  createdAt: string
  createdBy: string
  doneAt?: string
  doneBy?: string
}

/** Waar een taak vandaan komt: een nieuwe mail op support@ */
export interface HrTaskSource {
  kind: 'support-mail'
  mailbox: string
  uid: number
  from: string
  subject: string
  /** ISO */
  date: string
}

/** Een punt op je eigen to-do-lijst (alleen jij ziet hem) */
export interface HrTodo {
  id: string
  text: string
  /** Voor welke dag (YYYY-MM-DD); oude punten zonder dag horen bij de dag waarop ze gemaakt zijn */
  day: string
  createdAt: string
  doneAt?: string
}

/** Hoe ver een mail is: de taak die erbij hoort (voor wie, klaar) */
export interface HrMailTaak {
  id: string
  assignee: string
  done: boolean
}

/** Het homescreen */
export interface HrHome {
  /** Voornaam van wie er ingelogd is */
  firstName: string
  /** Jouw naam in de takenlijst (een van HR_STAFF), als die er is */
  staff?: string
  /** Open taken voor jou (oudste datum eerst) */
  mine: HrTask[]
  /** Open taken uit de support-mail (nieuwste eerst), ook nog niet verdeelde */
  support: HrTask[]
  todos: HrTodo[]
  /** Jouw open taken (het getal in het menu): weg als je op Klaar klikt. Een herhalende taak telt pas als hij weer aan de beurt is. */
  badge: number
  /** Welke van jouw taken iemand anders aan jou gaf (die krijgen een markering "nieuw") */
  fresh: string[]
  /** Geen recht op CRM Icares, of de map niet bereikbaar: dan alleen de to-do-lijst */
  note?: string
}

export interface HrTaskInput {
  text: string
  assignee: string
  companyId?: string
  personId?: string
  due?: string
  repeat?: HrRepeat
}

export interface HrTaskPatch {
  done?: boolean
  assignee?: string
  /** null = geen datum */
  due?: string | null
  text?: string
  /** null = niet meer herhalen */
  repeat?: HrRepeat | null
  /** null = geen organisatie (en dan ook geen persoon) */
  companyId?: string | null
}

// ---------- herhalende taken ----------

export const HR_REPEATS = ['daily', 'weekdays', 'weekly', 'monthly', 'month-last-workday', 'month-end', 'quarterly', 'yearly'] as const
export type HrRepeat = (typeof HR_REPEATS)[number]

export const HR_REPEAT_LABEL: Record<HrRepeat, string> = {
  daily: 'Elke dag',
  weekdays: 'Elke werkdag',
  weekly: 'Elke week',
  monthly: 'Elke maand',
  'month-last-workday': 'Laatste werkdag van de maand',
  'month-end': 'Laatste dag van de maand',
  quarterly: 'Elk kwartaal',
  yearly: 'Elk jaar'
}

const ymd = (d: string): [number, number, number] => [Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))]
const fmtDay = (y: number, m: number, d: number): string => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10)
const dow = (y: number, m: number, d: number): number => new Date(Date.UTC(y, m, d)).getUTCDay()
const lastDay = (y: number, m: number): number => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
function lastWorkday(y: number, m: number): number {
  let d = lastDay(y, m)
  while (dow(y, m, d) === 0 || dow(y, m, d) === 6) d--
  return d
}

/** Datum (lokale tijd) als "2026-12-09" */
export function dayOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** De volgende keer na `due`. `anchor` = de dag in de maand waarop "elke maand/kwartaal/jaar" valt (31 -> laatste dag). */
function step(due: string, r: HrRepeat, anchor: number): string {
  const [y, m, d] = ymd(due)
  const months = (n: number): string => fmtDay(y, m + n, Math.min(anchor, lastDay(y + Math.floor((m + n) / 12), (m + n) % 12)))
  switch (r) {
    case 'daily':
      return fmtDay(y, m, d + 1)
    case 'weekdays': {
      let n = d + 1
      while (dow(y, m, n) === 0 || dow(y, m, n) === 6) n++
      return fmtDay(y, m, n)
    }
    case 'weekly':
      return fmtDay(y, m, d + 7)
    case 'monthly':
      return months(1)
    case 'quarterly':
      return months(3)
    case 'yearly':
      return months(12)
    case 'month-end':
      return fmtDay(y, m + 1, lastDay(y + Math.floor((m + 1) / 12), (m + 1) % 12))
    case 'month-last-workday': {
      const ny = y + Math.floor((m + 1) / 12)
      const nm = (m + 1) % 12
      return fmtDay(ny, nm, lastWorkday(ny, nm))
    }
  }
}

/** Na afvinken: de eerstvolgende keer ná `after` (zo kom je na een late afvink niet in het verleden uit). */
export function nextDue(due: string, r: HrRepeat, after: string, anchor = ymd(due)[2]): string {
  let n = step(due, r, anchor)
  for (let i = 0; n <= after && i < 1000; i++) n = step(n, r, anchor)
  return n
}

/** De eerste keer op of na `from` (bijv. vandaag), voor een nieuwe herhalende taak zonder datum. */
export function firstDue(r: HrRepeat, from: string): string {
  const [y, m, d] = ymd(from)
  if (r === 'month-end') return fmtDay(y, m, lastDay(y, m))
  if (r === 'month-last-workday') {
    const w = lastWorkday(y, m)
    return d <= w ? fmtDay(y, m, w) : step(from, r, d)
  }
  if (r === 'weekdays' && (dow(y, m, d) === 0 || dow(y, m, d) === 6)) return step(from, r, d)
  return from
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
  /** Jouw naam in de takenlijst (een van HR_STAFF) */
  staff?: string
  /** Bijwerken via de Highrise-API (bovenop de export) */
  live?: HrLive
  /** Verstuurde mails die CRM Icares bij de contacten zet: uit de map Verzonden van deze mailboxen */
  mails?: { boxen: string[]; fouten: Record<string, string>; laatst?: string }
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
