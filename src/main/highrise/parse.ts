// De Highrise-export lezen: contacts.csv (gegevens) en de zip met per contact een tekstbestand (notities, e-mails, taken).
import yaml from 'js-yaml'
import { hrDate, type HrActivityKind, type HrContact, type HrField, type HrKind } from '../../shared/highrise'

/** Eén notitie, e-mail, taak of reactie zoals die in het pakbestand staat. */
export interface StoredActivity {
  id: string
  kind: HrActivityKind
  author: string
  written: string
  about: string
  subject?: string
  body: string
}

export interface HrAddress {
  street: string
  city: string
  state: string
  zip: string
  country: string
}

/** Wat er in één tekstbestand van de zip staat. */
export interface TxtRecord {
  id: string
  name: string
  companyId?: string
  companyName?: string
  tags: string[]
  /** Elk adres apart (de CSV plakt meerdere adressen in één cel aan elkaar) */
  addresses: HrAddress[]
  contact: HrField[]
  background?: string
  activity: StoredActivity[]
}

/** Langer dan dit wordt een tekst ingekort; de originele export blijft de bron. */
export const MAX_BODY = 200_000

// ---------- CSV ----------

/** CSV volgens RFC 4180: velden tussen aanhalingstekens mogen komma's, "" en regeleinden bevatten. */
export function parseCsv(text: string): string[][] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const rows: string[][] = []
  let row: string[] = []
  let i = 0
  const n = text.length
  while (i < n) {
    let field = ''
    if (text[i] === '"') {
      i++
      for (;;) {
        const q = text.indexOf('"', i)
        if (q === -1) {
          field += text.slice(i)
          i = n
          break
        }
        field += text.slice(i, q)
        if (text[q + 1] === '"') {
          field += '"'
          i = q + 2
        } else {
          i = q + 1
          break
        }
      }
      // eventuele rommel na het sluitende aanhalingsteken tot de volgende scheiding
      while (i < n && text[i] !== ',' && text[i] !== '\n' && text[i] !== '\r') field += text[i++]
    } else {
      const start = i
      while (i < n && text[i] !== ',' && text[i] !== '\n' && text[i] !== '\r') i++
      field = text.slice(start, i)
    }
    row.push(field)
    if (i >= n) break
    if (text[i] === ',') {
      i++
      if (i >= n) row.push('')
      continue
    }
    // regeleinde
    if (text[i] === '\r' && text[i + 1] === '\n') i++
    i++
    rows.push(row)
    row = []
  }
  if (row.length) rows.push(row)
  return rows
}

const clean = (s: string | undefined): string => String(s ?? '').replace(/\r\n?/g, '\n').trim()

/** Een adres uit losse delen: "Straat 1, 1234 AB Plaats, Provincie, Land". */
function address(street: string, zip: string, city: string, state: string, country: string): string {
  const place = [clean(zip), clean(city)].filter(Boolean).join(' ')
  return [clean(street).replace(/\s*\n\s*/g, ', '), place, clean(state), clean(country)].filter(Boolean).join(', ')
}

export const formatAddress = (a: HrAddress): string => address(a.street, a.zip, a.city, a.state, a.country)

/** "Eindhoven, Eindhoven" (twee adressen in één cel) -> "Eindhoven". */
export function uniqueParts(s: string): string {
  const seen = new Set<string>()
  return s
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p && !seen.has(p.toLowerCase()) && seen.add(p.toLowerCase()))
    .join(', ')
}

/** Adres uit de zip: "straat, plaats, provincie, postcode, land" (de straat kan zelf komma's bevatten). */
export function parseTxtAddress(v: string): HrAddress {
  const parts = clean(v).split(',')
  if (parts.length < 5) return { street: parts.map((p) => p.trim()).filter(Boolean).join(', '), city: '', state: '', zip: '', country: '' }
  const country = parts.pop()!.trim()
  const zip = parts.pop()!.trim()
  const state = parts.pop()!.trim()
  const city = parts.pop()!.trim()
  return { street: parts.join(',').trim(), city, state, zip, country }
}

export const KIND_NL: Record<string, string> = { Work: 'werk', Home: 'thuis', Other: 'overig', Mobile: 'mobiel', Fax: 'fax', Pager: 'pager', Skype: 'Skype', Personal: 'persoonlijk', Business: 'zakelijk' }

/** "3a. Contact person organisation (Y/N)" -> sorteersleutel en label zonder nummer. */
export function customLabel(col: string): { key: string; label: string } {
  const m = /^(\d+)([a-z]?)\.?\s*(.*)$/.exec(col.trim())
  if (!m) return { key: `999-${col}`, label: col.trim() }
  return { key: `${m[1].padStart(3, '0')}${m[2] || ' '}`, label: m[3].trim() || col.trim() }
}

/** De vaste kolommen van de Highrise-CSV; alles na "Added by" zijn eigen velden. */
export function contactsFromCsv(rows: string[][]): HrContact[] {
  if (!rows.length) return []
  const head = rows[0].map((h) => h.trim())
  const col = new Map(head.map((h, i) => [h, i]))
  if (!col.has('Highrise ID') || !col.has('Name')) throw new Error('Dit lijkt geen contacts.csv uit Highrise: de kolommen "Highrise ID" en "Name" ontbreken.')
  const addedBy = col.get('Added by') ?? head.length
  const custom = head
    .map((h, i) => ({ i, ...customLabel(h) }))
    .filter((c) => c.i > addedBy)
    .sort((a, b) => a.key.localeCompare(b.key))

  const out: HrContact[] = []
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]
    const get = (name: string): string => {
      const i = col.get(name)
      return i === undefined ? '' : clean(row[i])
    }
    const id = get('Highrise ID')
    if (!id) continue
    const kindText = get('Company or Person').toLowerCase()
    const kind: HrKind = kindText === 'company' ? 'company' : 'person'
    const contact: HrField[] = []
    const add = (label: string, value: string, link = false): void => {
      if (value && !contact.some((f) => f.value === value)) contact.push(link ? { label, value, link } : { label, value })
    }
    const block = (prefix: '' | 'Company ', own: string): void => {
      for (const k of ['Work', 'Home', 'Other']) {
        add(
          `Adres ${own}(${KIND_NL[k]})`,
          address(get(`${prefix}Address - ${k} Street`), get(`${prefix}Address - ${k} Zip`), get(`${prefix}Address - ${k} City`), get(`${prefix}Address - ${k} State`), get(`${prefix}Address - ${k} Country`))
        )
      }
      for (const k of ['Work', 'Mobile', 'Home', 'Fax', 'Pager', 'Skype', 'Other']) add(`Telefoon ${own}(${KIND_NL[k]})`, get(`${prefix}Phone number - ${k}`))
      for (const k of ['Work', 'Home', 'Other']) add(`E-mail ${own}(${KIND_NL[k]})`, get(`${prefix}Email address - ${k}`))
      for (const k of ['Work', 'Personal', 'Other']) add(`Website ${own}(${KIND_NL[k]})`, get(`${prefix}Web address - ${k}`), true)
      for (const k of ['Personal', 'Business', 'Other']) add(`Twitter ${own}(${KIND_NL[k]})`, get(`${prefix}Twitter account - ${k}`))
    }
    block('', '')
    add('LinkedIn', get('LinkedIn URL'), true)
    for (const k of ['Work', 'Personal', 'Other']) {
      const v = get(`Instant messenger - ${k}`)
      if (v) add(`Chat (${get(`Instant messenger kind - ${k}`) || KIND_NL[k]})`, v)
    }
    // Gegevens van de organisatie bij een persoon: alleen nodig als die organisatie zelf niet in de export staat (zie linkCompanies)
    const companyContact: HrField[] = []
    if (kind === 'person') {
      const mine = contact.length
      block('Company ', 'organisatie ')
      companyContact.push(...contact.splice(mine))
    }
    const details: HrField[] = []
    for (const c of custom) {
      const v = clean(row[c.i])
      if (v) details.push({ label: c.label, value: v })
    }
    const dates = get('Dates')
    if (dates) details.push({ label: 'Datums', value: dates })

    const city = uniqueParts(get('Address - Work City') || get('Address - Home City') || get('Address - Other City') || get('Company Address - Work City'))
    const country = uniqueParts(get('Address - Work Country') || get('Address - Home Country') || get('Address - Other Country') || get('Company Address - Work Country'))
    const c: HrContact = {
      id,
      kind,
      name: get('Name') || [get('First name'), get('Last name')].filter(Boolean).join(' ') || '(zonder naam)',
      tags: splitTags(get('Tags')),
      contact,
      details,
      counts: { notes: 0, emails: 0, tasks: 0 }
    }
    if (kind === 'person') {
      const title = get('Title')
      const company = get('Company')
      if (title) c.title = title
      if (company) c.companyName = company
      if (companyContact.length) (c as HrContact & { companyContact?: HrField[] }).companyContact = companyContact
    }
    if (city) c.city = city
    if (country) c.country = country
    const background = get('Background')
    if (background) c.background = background
    const created = hrDate(get('Created at'))
    const updated = hrDate(get('Last Updated'))
    if (created) c.created = created
    if (updated) c.updated = updated
    const by = get('Added by')
    if (by) c.addedBy = by
    out.push(c)
  }
  return out
}

export const splitTags = (s: string): string[] => [...new Set(s.split(',').map((t) => t.trim()).filter(Boolean))]

/**
 * Personen koppelen aan hun organisatie: eerst via het ID uit de zip, anders op exacte naam.
 * De adresgegevens van de organisatie die de CSV bij een persoon herhaalt, blijven alleen staan
 * als die organisatie zelf niet in de export staat.
 */
export function linkCompanies(contacts: HrContact[], companyIds: Map<string, string>): void {
  const companies = new Map<string, HrContact>()
  const byName = new Map<string, HrContact | null>()
  for (const c of contacts) {
    if (c.kind !== 'company') continue
    companies.set(c.id, c)
    const k = c.name.toLowerCase()
    byName.set(k, byName.has(k) ? null : c) // dubbele naam: niet op naam koppelen
  }
  for (const c of contacts) {
    if (c.kind !== 'person') continue
    const extra = c as HrContact & { companyContact?: HrField[] }
    const viaId = companyIds.get(c.id)
    const company = (viaId && companies.get(viaId)) || (c.companyName ? byName.get(c.companyName.toLowerCase()) : undefined) || undefined
    if (company) {
      c.companyId = company.id
      c.companyName = company.name
    } else if (extra.companyContact) {
      for (const f of extra.companyContact) if (!c.contact.some((g) => g.value === f.value)) c.contact.push(f)
    }
    delete extra.companyContact
  }
}

// ---------- tekstbestanden uit de zip ----------

/**
 * Highrise schreef YAML met Ruby, en dat wijkt bij blokjes tekst af van de standaard:
 * - het inspringgetal ("Body: |6+") telt Ruby vanaf de linkerkant; volgens de standaard telt het vanaf de sleutel;
 * - zonder getal begint de tekst soms met een regel die verder inspringt dan de rest.
 * Ruby zet de tekst altijd twee spaties verder dan de sleutel, dus dat maken we overal expliciet.
 */
export function fixPsychYaml(text: string): string {
  const rel = (digits: string, from: number): number => (digits ? Number(digits) - from : 2)
  return (
    text
      // "Body: |6+" of "- Background: |": telt vanaf de sleutel
      .replace(/^( *)(- )?([A-Za-z_ ]+): ([|>])(\d*)([+-]?)[ \t]*$/gm, (all, sp: string, dash: string | undefined, key: string, style: string, digits: string, chomp: string) => {
        const r = rel(digits, sp.length + (dash ? 2 : 0))
        return r >= 1 && r <= 9 ? `${sp}${dash ?? ''}${key}: ${style}${r}${chomp}` : all
      })
      // "- |10-" (een adres in een lijst): telt vanaf het streepje; Ruby schrijft hier zelfs twee cijfers
      .replace(/^( *)- ([|>])(\d*)([+-]?)[ \t]*$/gm, (all, sp: string, style: string, digits: string, chomp: string) => {
        const r = rel(digits, sp.length)
        return r >= 1 && r <= 9 ? `${sp}- ${style}${r}${chomp}` : all
      })
  )
}

/** Lege regels met spaties weg, hooguit één lege regel achter elkaar. */
export function cleanBody(s: string): string {
  let t = String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00a0]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (t.length > MAX_BODY) t = `${t.slice(0, MAX_BODY)}\n\n[… ingekort: de rest staat in de originele Highrise-export]`
  return t
}

const ACTIVITY: Record<string, HrActivityKind> = { Note: 'note', Email: 'email', 'Task recording': 'task', Comment: 'comment' }
const CONTACT_NL: Record<string, string> = {
  Addresses: 'Adres',
  Phone_numbers: 'Telefoon',
  Email_addresses: 'E-mail',
  Instant_messengers: 'Chat',
  Web_addresses: 'Website',
  Twitter_accounts: 'Twitter'
}

const str = (v: unknown): string => (v === null || v === undefined ? '' : Array.isArray(v) ? v.map(str).join(', ') : typeof v === 'object' ? '' : String(v))

/** Eén tekstbestand uit de zip (contacts/, deals/ of cases/). */
export function parseTxt(text: string): TxtRecord {
  // FAILSAFE: alles blijft tekst (geen datums of getallen die van vorm veranderen)
  const doc = yaml.load(fixPsychYaml(text), { schema: yaml.FAILSAFE_SCHEMA }) as unknown
  if (!Array.isArray(doc)) throw new Error('onverwachte opbouw')
  const rec: TxtRecord = { id: '', name: '', tags: [], addresses: [], contact: [], activity: [] }
  for (const item of doc) {
    if (!item || typeof item !== 'object') continue
    const obj = item as Record<string, unknown>
    // "- Company:" met daaronder ID en Name: die horen bij de organisatie, niet bij dit contact
    if ('Company' in obj) {
      const v = obj.Company && typeof obj.Company === 'object' && !Array.isArray(obj.Company) ? (obj.Company as Record<string, unknown>) : obj
      if (v.ID) rec.companyId = str(v.ID).trim()
      if (v.Name) rec.companyName = str(v.Name).trim()
      continue
    }
    for (const [key, value] of Object.entries(obj)) {
      if (key === 'ID') rec.id = str(value).trim()
      else if (key === 'Name') rec.name = str(value).trim()
      else if (key === 'Tags') rec.tags = Array.isArray(value) ? value.map(str).map((t) => t.trim()).filter(Boolean) : splitTags(str(value))
      else if (key === 'Contact' && Array.isArray(value)) {
        for (const group of value) {
          if (!Array.isArray(group)) continue
          const label = CONTACT_NL[str(group[0])] ?? str(group[0]).replace(/_/g, ' ')
          const values = Array.isArray(group[1]) ? group[1] : [group[1]]
          if (label === 'Adres') {
            for (const v of values) {
              const a = parseTxtAddress(str(v))
              if (formatAddress(a) && !rec.addresses.some((b) => formatAddress(b) === formatAddress(a))) rec.addresses.push(a)
            }
            continue
          }
          for (const v of values) {
            const val = str(v)
              .split(',')
              .map((p) => p.trim())
              .filter(Boolean)
              .join(', ')
            if (val && !rec.contact.some((f) => f.value === val)) rec.contact.push({ label, value: val, ...(label === 'Website' ? { link: true } : {}) })
          }
        }
      } else if (key === 'Background') {
        const b = cleanBody(str(value))
        if (b) rec.background = b
      } else {
        const m = /^(Note|Email|Task recording|Comment) (\d+)$/.exec(key)
        if (!m) continue
        const f: Record<string, string> = {}
        if (Array.isArray(value)) for (const part of value) if (part && typeof part === 'object') for (const [k, v] of Object.entries(part)) f[k] = str(v)
        const a: StoredActivity = {
          id: m[2],
          kind: ACTIVITY[m[1]],
          author: f.Author?.trim() ?? '',
          written: hrDate(f.Written),
          about: f.About?.trim() ?? '',
          body: cleanBody(f.Body ?? '')
        }
        if (f.Subject?.trim()) a.subject = f.Subject.trim()
        rec.activity.push(a)
      }
    }
  }
  if (!rec.id) throw new Error('geen ID')
  return rec
}
