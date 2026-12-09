// Highrise bijhouden via de API: wat er sinds de export in Highrise is veranderd (contacten, notities, e-mails,
// reacties en wat er verwijderd is). De export blijft de basis; deze laag komt erbovenop (zie service.ts) en wordt
// elke paar minuten bijgewerkt. Alleen lezen: het dashboard schrijft niets in Highrise.
import type { HrContact, HrField } from '../../shared/highrise'
import { HighriseFout } from './api'
import { cleanBody, customLabel, formatAddress, KIND_NL, type StoredActivity } from './parse'
import { LATEST_MAX, latestItem, searchTextOf, type LatestItem } from './store'
import { kid, kids, txt, type XmlNode } from './xml'

export interface LiveCursors {
  people: string
  companies: string
  deals: string
  recordings: string
  deletions: string
}

export interface LiveState {
  v: 1
  /** Bij welke klaargezette export deze laag hoort (importedAt van die export) */
  base: string
  /** Het Highrise-account (https://…highrisehq.com) */
  account: string
  /** Vanaf hier wordt bijgewerkt: de export loopt tot ongeveer dit moment (yyyymmddhhmmss, UTC) */
  start: string
  /** Tot hier is alles opgehaald, per soort (yyyymmddhhmmss, UTC) */
  cursors: LiveCursors
  /** Nieuwe en gewijzigde contacten (vervangen die uit de export) */
  contacts: Record<string, HrContact>
  /** Nieuwe en gewijzigde notities, e-mails en reacties per contact */
  activity: Record<string, StoredActivity[]>
  /** Notitie/e-mail-ID -> contact (voor reacties en verwijderingen) */
  owner: Record<string, string>
  deletedContacts: string[]
  /** "note:123", "email:456", ... */
  deletedActivity: string[]
  /** Highrise-gebruiker-ID -> naam */
  users: Record<string, string>
  lastSync?: string
  lastChange?: string
}

// ---------- tijd ----------

const p2 = (n: number): string => String(n).padStart(2, '0')

/** Date -> "20261209093000" (UTC), zoals de API hem wil */
export function apiStamp(d: Date): string {
  return `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}`
}

/** "20261209093000" -> Date */
export function stampDate(s: string): Date {
  return new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14)))
}

/** "2007-02-27T18:42:28Z" -> "20070227184227" (een seconde eerder: dan valt alles van die seconde zeker in de volgende vraag) */
function stampBefore(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : apiStamp(new Date(d.getTime() - 1000))
}

/** API-tijd -> lokale tijd zoals in de export ("2026-12-09T10:32:15") */
export function localTime(iso: string): string {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`
}

/**
 * Vanaf wanneer bijwerken: het nieuwste moment in de export (laatst gewijzigd contact of nieuwste notitie),
 * min twee dagen marge (tijdzones, een export die even duurde). Wat dubbel binnenkomt, valt weg.
 */
export function startFromExport(contacts: { updated?: string }[], latest: { written: string }[], fallback: string): string {
  const day = /^\d{4}-\d{2}-\d{2}/
  let newest = ''
  for (const c of contacts) if (c.updated && day.test(c.updated) && c.updated > newest) newest = c.updated
  for (const a of latest) if (day.test(a.written) && a.written > newest) newest = a.written
  let t = newest ? new Date(newest.length === 10 ? `${newest}T00:00` : newest) : new Date(fallback)
  if (Number.isNaN(t.getTime())) t = new Date(fallback)
  if (Number.isNaN(t.getTime())) t = new Date()
  return apiStamp(new Date(t.getTime() - 2 * 86_400_000))
}

export function emptyState(base: string, start: string, account = ''): LiveState {
  return {
    v: 1,
    base,
    account,
    start,
    cursors: { people: start, companies: start, deals: start, recordings: start, deletions: start },
    contacts: {},
    activity: {},
    owner: {},
    deletedContacts: [],
    deletedActivity: [],
    users: {}
  }
}

export function liveCounts(st: LiveState): { contacts: number; activity: number; deleted: number } {
  return {
    contacts: Object.keys(st.contacts).length,
    activity: Object.values(st.activity).reduce((n, l) => n + l.length, 0),
    deleted: st.deletedContacts.length + st.deletedActivity.length
  }
}

// ---------- XML -> dashboard ----------

const ORDER = ['Work', 'Home', 'Other']
const loc = (x: XmlNode): string => KIND_NL[txt(x, 'location')] ?? (txt(x, 'location').toLowerCase() || 'overig')

/** Adressen, telefoon, e-mail, websites, Twitter en chat, met dezelfde namen als uit de export. */
function contactData(x: XmlNode): { fields: HrField[]; city?: string; country?: string } {
  const cd = kid(x, 'contact-data')
  const fields: HrField[] = []
  const add = (label: string, value: string, link = false): void => {
    const v = value.trim()
    if (v && !fields.some((f) => f.label === label && f.value === v)) fields.push(link ? { label, value: v, link } : { label, value: v })
  }
  const rank = (a: XmlNode): number => {
    const i = ORDER.indexOf(txt(a, 'location'))
    return i < 0 ? ORDER.length : i
  }
  const addresses = [...kids(kid(cd, 'addresses'), 'address')].sort((a, b) => rank(a) - rank(b))
  for (const a of addresses)
    add(`Adres (${loc(a)})`, formatAddress({ street: txt(a, 'street'), city: txt(a, 'city'), state: txt(a, 'state'), zip: txt(a, 'zip'), country: txt(a, 'country') }))
  for (const p of kids(kid(cd, 'phone-numbers'), 'phone-number')) add(`Telefoon (${loc(p)})`, txt(p, 'number'))
  for (const e of kids(kid(cd, 'email-addresses'), 'email-address')) add(`E-mail (${loc(e)})`, txt(e, 'address'))
  for (const w of kids(kid(cd, 'web-addresses'), 'web-address')) add(`Website (${loc(w)})`, txt(w, 'url'), true)
  for (const t of kids(kid(cd, 'twitter-accounts'), 'twitter-account')) add(`Twitter (${loc(t)})`, txt(t, 'username'))
  for (const m of kids(kid(cd, 'instant-messengers'), 'instant-messenger')) add(`Chat (${txt(m, 'protocol') || loc(m)})`, txt(m, 'address'))
  const first = addresses.find((a) => txt(a, 'city'))
  return { fields, ...(first ? { city: txt(first, 'city') } : {}), ...(first && txt(first, 'country') ? { country: txt(first, 'country') } : {}) }
}

/** De eigen velden (type organisatie, licentiemaand, ...) in dezelfde volgorde als uit de export */
function customFields(x: XmlNode): HrField[] {
  return kids(kid(x, 'subject_datas'), 'subject_data')
    .map((d) => ({ ...customLabel(txt(d, 'subject_field_label')), value: txt(d, 'value') }))
    .filter((f) => f.value && f.label)
    .sort((a, b) => a.key.localeCompare(b.key))
    .map(({ label, value }) => ({ label, value }))
}

const tagsOf = (x: XmlNode): string[] => [...new Set(kids(kid(x, 'tags'), 'tag').map((t) => txt(t, 'name')).filter(Boolean))]
const minute = (iso: string): string => localTime(iso).slice(0, 16)

function common(c: HrContact, x: XmlNode, users: Record<string, string>): HrContact {
  const background = cleanBody(txt(x, 'background'))
  if (background) c.background = background
  const created = minute(txt(x, 'created-at'))
  const updated = minute(txt(x, 'updated-at'))
  if (created) c.created = created
  if (updated) c.updated = updated
  const by = users[txt(x, 'author-id')]
  if (by) c.addedBy = by
  return c
}

/** <person> of <company> (of <party type="Person">) */
export function partyContact(x: XmlNode, users: Record<string, string>): HrContact {
  const kind = (x.name === 'party' ? (x.attrs.type ?? '').toLowerCase() : x.name) === 'company' ? 'company' : 'person'
  const id = txt(x, 'id')
  if (!id) throw new HighriseFout('Contact zonder ID in het antwoord van Highrise.')
  const name = kind === 'company' ? txt(x, 'name') : [txt(x, 'first-name'), txt(x, 'last-name')].filter(Boolean).join(' ')
  const { fields, city, country } = contactData(x)
  const linkedin = txt(x, 'linkedin-url')
  if (linkedin) fields.push({ label: 'LinkedIn', value: linkedin, link: true })
  const c: HrContact = { id, kind, name: name || '(zonder naam)', tags: tagsOf(x), contact: fields, details: customFields(x), counts: { notes: 0, emails: 0, tasks: 0 } }
  if (kind === 'person') {
    const title = txt(x, 'title')
    const companyId = txt(x, 'company-id')
    const companyName = txt(x, 'company-name')
    if (title) c.title = title
    if (companyId) c.companyId = companyId
    if (companyName) c.companyName = companyName
  }
  if (city) c.city = city
  if (country) c.country = country
  return common(c, x, users)
}

const DEAL_STATUS: Record<string, string> = { pending: 'Lopend', won: 'Gewonnen', lost: 'Verloren' }
const PRICE_TYPE: Record<string, string> = { hour: 'per uur', month: 'per maand', year: 'per jaar' }

export function dealContact(x: XmlNode, users: Record<string, string>): HrContact {
  const id = txt(x, 'id')
  if (!id) throw new HighriseFout('Deal zonder ID in het antwoord van Highrise.')
  const details: HrField[] = []
  const status = txt(x, 'status')
  if (status) details.push({ label: 'Status', value: DEAL_STATUS[status] ?? status })
  const price = txt(x, 'price')
  if (price) details.push({ label: 'Bedrag', value: [txt(x, 'currency'), price, PRICE_TYPE[txt(x, 'price-type')]].filter(Boolean).join(' ') })
  const category = txt(kid(x, 'category'), 'name')
  if (category) details.push({ label: 'Categorie', value: category })
  const c: HrContact = { id: `deal-${id}`, kind: 'deal', name: txt(x, 'name') || '(zonder naam)', tags: [], contact: [], details: [...details, ...customFields(x)], counts: { notes: 0, emails: 0, tasks: 0 } }
  return common(c, x, users)
}

export function caseContact(x: XmlNode, users: Record<string, string>): HrContact {
  const id = txt(x, 'id')
  if (!id) throw new HighriseFout('Case zonder ID in het antwoord van Highrise.')
  const closed = minute(txt(x, 'closed-at'))
  const c: HrContact = {
    id: `case-${id}`,
    kind: 'case',
    name: txt(x, 'name') || '(zonder naam)',
    tags: [],
    contact: [],
    details: closed ? [{ label: 'Gesloten', value: closed.replace('T', ' ') }] : [],
    counts: { notes: 0, emails: 0, tasks: 0 }
  }
  return common(c, x, users)
}

/** Bij welk contact iets hoort: Party -> het ID zelf, Deal/Kase -> "deal-…"/"case-…" (zoals uit de export) */
export function subjectId(type: string, id: string): string | undefined {
  if (!id) return undefined
  if (type === 'Deal') return `deal-${id}`
  if (type === 'Kase') return `case-${id}`
  return id
}

const REC_KIND: Record<string, StoredActivity['kind']> = { Note: 'note', Email: 'email', Comment: 'comment' }

export interface LiveRecording {
  a: StoredActivity
  contactId?: string
  /** Reacties: bij welke notitie of e-mail */
  parentId?: string
}

/** <recording type="Note|Email|Comment"> (of <note>, <email>, <comment>) */
export function recordingOf(x: XmlNode, users: Record<string, string>): LiveRecording | null {
  const type = x.attrs.type ?? `${x.name.charAt(0).toUpperCase()}${x.name.slice(1)}`
  const kind = REC_KIND[type]
  const id = txt(x, 'id')
  if (!kind || !id) return null
  const files = kids(kid(x, 'attachments'), 'attachment')
    .map((f) => txt(f, 'name'))
    .filter(Boolean)
  let body = cleanBody(txt(x, 'body'))
  if (files.length) body = `${body}${body ? '\n\n' : ''}${files.length === 1 ? 'Bijlage' : 'Bijlagen'}: ${files.join(', ')}`
  const a: StoredActivity = { id, kind, author: users[txt(x, 'author-id')] ?? '', written: localTime(txt(x, 'created-at')), about: txt(x, 'subject-name'), body }
  const title = txt(x, 'title')
  if (kind === 'email' && title) a.subject = title
  const contactId = subjectId(txt(x, 'subject-type'), txt(x, 'subject-id'))
  const parentId = kind === 'comment' ? txt(x, 'parent-id') : ''
  return { a, ...(contactId ? { contactId } : {}), ...(parentId ? { parentId } : {}) }
}

// ---------- bijwerken ----------

export interface SyncApi {
  get(path: string, query?: Record<string, string | number>): Promise<XmlNode>
}

export interface SyncContext {
  api: SyncApi
  state: LiveState
  /** Staat dit contact in de export? */
  inBase(id: string): boolean
  /** Tussendoor bewaren (bij een lange inhaalslag) */
  save(): void
  /** Er is iets veranderd: het overzicht opnieuw opbouwen */
  changed(): void
  now?: () => Date
}

export interface SyncResult {
  contacts: number
  activity: number
  deleted: number
}

/** Zoveel contacten of notities ophalen die nog nergens staan (bijv. reacties op oude notities) per keer */
const MAX_LOOKUPS = 60
const MAX_PAGES = 5000
const DEL_KIND: Record<string, StoredActivity['kind']> = { Note: 'note', Email: 'email', Comment: 'comment', TaskRecording: 'task' }

const is404 = (e: unknown): boolean => e instanceof HighriseFout && e.status === 404
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/**
 * Eén ronde: gebruikers, personen, organisaties, deals, notities/e-mails/reacties en verwijderingen sinds de vorige keer.
 * Past `ctx.state` aan; de tijdstempels schuiven alleen op over wat echt verwerkt is.
 */
export async function syncOnce(ctx: SyncContext): Promise<SyncResult> {
  const { api, state: st } = ctx
  const result: SyncResult = { contacts: 0, activity: 0, deleted: 0 }
  const deletedContacts = new Set(st.deletedContacts)
  const deletedActivity = new Set(st.deletedActivity)
  let lookups = 0
  let dirty = false
  const flush = (): void => {
    if (!dirty) return
    dirty = false
    ctx.changed()
  }

  // Een lijst met `since`, pagina voor pagina (oudste eerst)
  const feed = async (path: string, key: keyof LiveCursors, page: number, stampOf: (x: XmlNode) => string, each: (x: XmlNode) => void | Promise<void>): Promise<void> => {
    let since = st.cursors[key]
    let n = 0
    for (let pages = 1; pages <= MAX_PAGES; pages++) {
      let doc: XmlNode
      try {
        doc = await api.get(path, n ? { since, n } : { since })
      } catch (e) {
        if (is404(e)) return // dit onderdeel staat uit in dit account
        throw e
      }
      const items = doc.children
      let newest = ''
      for (const x of items) {
        await each(x)
        const s = stampBefore(stampOf(x))
        if (s > newest) newest = s
      }
      if (items.length < page) {
        if (newest > st.cursors[key]) st.cursors[key] = newest
        return
      }
      // Volle pagina: verder vanaf de nieuwste tijd (of, als die niet opschuift, met een verschuiving)
      if (newest > since) {
        since = newest
        n = 0
      } else n += items.length
      if (since > st.cursors[key]) st.cursors[key] = since
      if (pages % 10 === 0) {
        flush()
        ctx.save()
      }
    }
  }

  const putContact = (c: HrContact): void => {
    if (deletedContacts.has(c.id)) return
    if (same(st.contacts[c.id], c)) return
    st.contacts[c.id] = c
    result.contacts++
    dirty = true
  }

  const removeLive = (kind: StoredActivity['kind'], id: string, from?: string): void => {
    for (const cid of from ? [from] : Object.keys(st.activity)) {
      const list = st.activity[cid]
      if (!list) continue
      const rest = list.filter((a) => !(a.kind === kind && a.id === id))
      if (rest.length === list.length) continue
      if (rest.length) st.activity[cid] = rest
      else delete st.activity[cid]
    }
  }

  const putActivity = (contactId: string, a: StoredActivity): void => {
    if (deletedActivity.has(`${a.kind}:${a.id}`) || deletedContacts.has(contactId)) return
    const prev = st.owner[a.id]
    if (prev && prev !== contactId) removeLive(a.kind, a.id, prev) // naar een ander contact verplaatst
    st.owner[a.id] = contactId
    const list = (st.activity[contactId] ??= [])
    const i = list.findIndex((x) => x.kind === a.kind && x.id === a.id)
    if (i >= 0) {
      if (same(list[i], a)) return
      list[i] = a
    } else list.push(a)
    result.activity++
    dirty = true
  }

  const known = (id: string): boolean => ctx.inBase(id) || !!st.contacts[id]

  // Een contact ophalen dat nog nergens staat (bijv. een notitie bij een contact dat niet in de export zat).
  // "missing": Highrise kent het niet (meer); "unknown": niet opgezocht (te veel deze ronde)
  const fetchContact = async (id: string): Promise<'known' | 'missing' | 'unknown'> => {
    if (known(id)) return 'known'
    if (deletedContacts.has(id)) return 'missing'
    if (lookups >= MAX_LOOKUPS) return 'unknown'
    lookups++
    try {
      if (id.startsWith('deal-')) putContact(dealContact(await api.get(`/deals/${id.slice(5)}.xml`), st.users))
      else if (id.startsWith('case-')) putContact(caseContact(await api.get(`/kases/${id.slice(5)}.xml`), st.users))
      else {
        try {
          putContact(partyContact(await api.get(`/people/${id}.xml`), st.users))
        } catch (e) {
          if (!is404(e)) throw e
          putContact(partyContact(await api.get(`/companies/${id}.xml`), st.users))
        }
      }
    } catch (e) {
      if (!is404(e)) throw e
    }
    return known(id) ? 'known' : 'missing'
  }

  // Bij welk contact hoort de notitie of e-mail waar een reactie op gegeven is?
  const ownerOf = async (parentId: string): Promise<string | undefined> => {
    if (st.owner[parentId]) return st.owner[parentId]
    if (lookups >= MAX_LOOKUPS) return undefined
    lookups++
    for (const kind of ['notes', 'emails']) {
      try {
        const x = await api.get(`/${kind}/${parentId}.xml`)
        const id = subjectId(txt(x, 'subject-type'), txt(x, 'subject-id'))
        if (id) {
          st.owner[parentId] = id
          return id
        }
      } catch (e) {
        if (!is404(e)) throw e
      }
    }
    return undefined
  }

  // 1. Gebruikers (namen van auteurs)
  try {
    const users: Record<string, string> = {}
    for (const u of kids(await api.get('/users.xml'), 'user')) {
      const id = txt(u, 'id')
      if (id) users[id] = txt(u, 'name')
    }
    if (Object.keys(users).length) st.users = users
  } catch (e) {
    // Zonder gebruikerslijst gaat het ook (dan zonder auteursnamen); een geweigerde sleutel niet
    if (e instanceof HighriseFout && e.status === 401) throw e
    if (!(e instanceof HighriseFout)) throw e
  }

  // 2. Personen, organisaties en deals (een onleesbaar contact overslaan, niet de hele ronde)
  const updatedAt = (x: XmlNode): string => txt(x, 'updated-at')
  const put = (make: () => HrContact): void => {
    let c: HrContact
    try {
      c = make()
    } catch {
      return
    }
    putContact(c)
  }
  await feed('/people.xml', 'people', 500, updatedAt, (x) => put(() => partyContact(x, st.users)))
  await feed('/companies.xml', 'companies', 500, updatedAt, (x) => put(() => partyContact(x, st.users)))
  await feed('/deals.xml', 'deals', 500, updatedAt, (x) => put(() => dealContact(x, st.users)))
  flush()

  // 3. Notities, e-mails en reacties
  await feed('/recordings.xml', 'recordings', 25, updatedAt, async (x) => {
    const r = recordingOf(x, st.users)
    if (!r) return
    const contactId = r.contactId ?? (r.parentId ? await ownerOf(r.parentId) : undefined)
    if (!contactId) return
    // Hoort bij iets dat Highrise niet (meer) kent of dat deze gebruiker niet mag zien: overslaan
    if ((await fetchContact(contactId)) === 'missing') return
    putActivity(contactId, r.a)
  })
  flush()

  // 4. Verwijderd in Highrise
  await feed('/deletions.xml', 'deletions', 500, (x) => txt(x, 'deleted-at'), (x) => {
    const type = x.attrs.type ?? ''
    const id = txt(x, 'id')
    if (!id) return
    if (type === 'Person' || type === 'Company' || type === 'Deal') {
      const cid = type === 'Deal' ? `deal-${id}` : id
      if (deletedContacts.has(cid)) return
      const relevant = known(cid) || !!st.activity[cid]
      deletedContacts.add(cid)
      st.deletedContacts.push(cid)
      delete st.contacts[cid]
      delete st.activity[cid]
      if (relevant) {
        result.deleted++
        dirty = true
      }
      return
    }
    const kind = DEL_KIND[type]
    if (!kind || deletedActivity.has(`${kind}:${id}`)) return
    deletedActivity.add(`${kind}:${id}`)
    st.deletedActivity.push(`${kind}:${id}`)
    removeLive(kind, id, st.owner[id])
    result.deleted++
    dirty = true
  })
  flush()

  const now = (ctx.now?.() ?? new Date()).toISOString()
  st.lastSync = now
  if (result.contacts || result.activity || result.deleted) st.lastChange = now
  return result
}

// ---------- samenvoegen met de export ----------

const key = (a: { kind: string; id: string }): string => `${a.kind}:${a.id}`

/** De notities van één contact: uit de export (zonder wat verwijderd of vervangen is) plus wat via de API binnenkwam. */
export function mergeActivity(baseItems: StoredActivity[], id: string, st: LiveState, deleted: Set<string>): StoredActivity[] {
  const live = st.activity[id] ?? []
  if (!live.length && !deleted.size && !Object.keys(st.owner).length) return baseItems
  const liveKeys = new Set(live.map(key))
  const moved = (a: StoredActivity): boolean => !!st.owner[a.id] && st.owner[a.id] !== id && a.kind !== 'comment'
  return [...baseItems.filter((a) => !deleted.has(key(a)) && !liveKeys.has(key(a)) && !moved(a)), ...live]
}

function countsOf(items: StoredActivity[]): HrContact['counts'] {
  return {
    notes: items.filter((a) => a.kind === 'note' || a.kind === 'comment').length,
    emails: items.filter((a) => a.kind === 'email').length,
    tasks: items.filter((a) => a.kind === 'task').length
  }
}

/** De contacten uit de export, aangevuld en bijgewerkt met wat via de API binnenkwam, zonder wat verwijderd is. */
export function mergeContacts(base: HrContact[], st: LiveState, activityOf: (id: string) => StoredActivity[]): HrContact[] {
  const deleted = new Set(st.deletedContacts)
  const seen = new Set<string>()
  const out: HrContact[] = []
  for (const b of base) {
    seen.add(b.id)
    if (deleted.has(b.id)) continue
    const l = st.contacts[b.id]
    // De API kent de "Datums" uit de export niet: die blijven staan
    out.push(l ? { ...l, details: [...l.details, ...b.details.filter((f) => f.label === 'Datums')], counts: b.counts } : b)
  }
  for (const l of Object.values(st.contacts)) if (!seen.has(l.id) && !deleted.has(l.id)) out.push(l)
  const ids = new Set(out.map((c) => c.id))
  const touched = new Set(Object.keys(st.activity))
  if (st.deletedActivity.length) for (const id of Object.values(st.owner)) touched.add(id)
  return out.map((c) => {
    let x = c
    // Organisatie staat niet (meer) in de gegevens: niet koppelen (de naam blijft staan)
    if (x.companyId && !ids.has(x.companyId)) {
      const { companyId: _gone, ...rest } = x
      x = rest
    }
    if (touched.has(x.id) || !seen.has(x.id)) x = { ...x, counts: countsOf(activityOf(x.id)) }
    return x
  })
}

/** "Laatste activiteit": de nieuwste uit de export en van de API samen. */
export function mergeLatest(base: LatestItem[], st: LiveState, deleted: Set<string>): LatestItem[] {
  const gone = new Set(st.deletedContacts)
  const live: LatestItem[] = []
  for (const [cid, list] of Object.entries(st.activity)) for (const a of list) if (a.kind !== 'task' && a.written) live.push(latestItem(a, cid))
  const liveKeys = new Set(live.map(key))
  const rest = base.filter((a) => !deleted.has(key(a)) && !liveKeys.has(key(a)) && !gone.has(a.contactId) && !(st.owner[a.id] && st.owner[a.id] !== a.contactId && a.kind !== 'comment'))
  return [...live, ...rest].sort((a, b) => b.written.localeCompare(a.written)).slice(0, LATEST_MAX)
}

/** De zoektekst van notities, bijgewerkt voor de contacten waar via de API iets bijkwam. */
export function mergeSearchText(base: Record<string, string>, st: LiveState, activityOf: (id: string) => StoredActivity[]): Record<string, string> {
  const out = { ...base }
  for (const id of st.deletedContacts) delete out[id]
  const touched = new Set(Object.keys(st.activity))
  if (st.deletedActivity.length) for (const id of Object.values(st.owner)) touched.add(id)
  for (const id of touched) if (!st.deletedContacts.includes(id)) out[id] = searchTextOf(activityOf(id))
  return out
}
