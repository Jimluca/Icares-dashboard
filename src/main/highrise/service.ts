// Highrise in het dashboard: de export uit de SharePoint-map halen en klaarzetten, zoeken en bekijken,
// plus nieuwe notities en taken (gedeeld via dezelfde SharePoint-map, zie team.ts).
// De klaargezette kopie van de export staat alleen op deze pc, versleuteld met Windows.
import fs from 'node:fs'
import path from 'node:path'
import { safeStorage } from 'electron'
import {
  dayOf,
  firstDue,
  HR_REPEATS,
  HR_STAFF,
  HR_CONTACT_FIELDS,
  staffName,
  type HrActivity,
  type HrHome,
  type HrMailTaak,
  type HrTaskSource,
  type HrTodo,
  type HrContact,
  type HrContactInput,
  type HrContactPatch,
  type HrField,
  type HrFile,
  type HrRepeat,
  type HrDetail,
  type HrFeed,
  type HrListItem,
  type HrLive,
  type HrProgress,
  type HrQuery,
  type HrSearchResult,
  type HrStatus,
  type HrTask,
  type HrTaskInput,
  type HrTaskPatch
} from '../../shared/highrise'
import { localDataDir, salesRootCandidates } from '../paths'
import { loadSettings } from '../settings'
import { HighriseApi, type HighriseConfig } from './api'
import { emptyState, liveCounts, mergeActivity, mergeContacts, mergeLatest, mergeSearchText, stampDate, startFromExport, syncOnce, type LiveState } from './live'
import type { StoredActivity } from './parse'
import { addRecent, recentIds } from './recent'
import { HrIndex } from './search'
import { findExport, sourceKey, type ExportSource } from './source'
import { importExport, statusOf, Store, type KeyProtector, type StoreIndex } from './store'
import { newId, TeamStore, type TeamContact, type TeamEvent, type TeamFile, type TeamMail, type TeamNote, type TeamTask } from './team'
import { externeOntvangers, maakZoeker, planVoor } from './mailarchief'
import { MAX_PEOPLE, subjectPath, type FileSubject } from './files'
import { BODY_PREVIEW } from './search'
import { MAIL_MENU } from '../../shared/mail'
import crypto from 'node:crypto'

/** %LOCALAPPDATA%\IcaresDashboard\highrise (niet in de zwervende profielmap: het gaat om ruim 100 MB). */
export function dataDir(): string {
  if (process.env.ICARES_HIGHRISE_DIR) return process.env.ICARES_HIGHRISE_DIR
  // Tests met een eigen instellingenbestand mogen de echte gegevens van deze pc niet lezen.
  if (process.env.ICARES_SETTINGS) return path.join(path.dirname(process.env.ICARES_SETTINGS), 'highrise')
  return path.join(localDataDir(), 'highrise')
}

/**
 * Waar de export staat: de SharePoint-map "01 Marketing - Sales - Klanten" (bibliotheek Personeel, met OneDrive
 * gesynchroniseerd), op elke pc. Dat is de sales-map uit "Deze pc"; de export mag ook in een submap daarvan staan.
 */
function searchFolders(): string[] {
  if (process.env.ICARES_HIGHRISE_SEARCH) return process.env.ICARES_HIGHRISE_SEARCH.split(';').filter(Boolean)
  // Tests met een eigen instellingenbestand lezen de echte SharePoint-map niet.
  if (process.env.ICARES_SETTINGS) return []
  const folders = [loadSettings().salesRoot, ...salesRootCandidates()].map((f) => path.resolve(f))
  return folders.filter((f, i) => folders.findIndex((g) => g.toLowerCase() === f.toLowerCase()) === i)
}

const windowsKeys: KeyProtector = {
  protect(key) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows kan de Highrise-gegevens op deze pc niet veilig bewaren.')
    return safeStorage.encryptString(key.toString('base64'))
  },
  unprotect(data) {
    return Buffer.from(safeStorage.decryptString(data), 'base64')
  }
}

/** Welke export er klaarstaat (bron.json naast de versleutelde bestanden; bevat alleen paden, groottes en datums). */
interface Recorded {
  key: string
  files: string[]
}
const RECORD = 'bron.json'

function recorded(): Recorded | null {
  try {
    const r = JSON.parse(fs.readFileSync(path.join(dataDir(), RECORD), 'utf8')) as Recorded
    return typeof r.key === 'string' && Array.isArray(r.files) && r.files.length ? r : null
  } catch {
    return null
  }
}

export interface PrepareHooks {
  onProgress(p: HrProgress): void
  /** Na een geslaagde import (voor het logboek) */
  onImported(files: string[], index: StoreIndex): void
}

/** Een geopende kopie: de export, met daarbovenop wat er via de Highrise-API veranderd is (zie live.ts). */
interface Opened {
  store: Store
  live: LiveState
  /** "note:123" e.d.: in Highrise verwijderd */
  deleted: Set<string>
  /** Contacten uit de export */
  baseIds: Set<string>
  /** Export, API en CRM Icares samen */
  index: HrIndex
  /** Welke stand van de gedeelde map er in `index` zit */
  teamVersion: number
}

let open: Opened | null = null
/** Gezet zolang er een export klaargezet wordt */
let progress: HrProgress | null = null
/** De laatst mislukte export: niet steeds opnieuw proberen, wel na "Opnieuw zoeken" of als er een andere export komt */
let failed: { key: string; message: string } | null = null
/** De klaargezette kopie kan niet geopend worden: opnieuw klaarzetten */
let broken = false
let lastLook = 0
let looking: Promise<void> | null = null
let searched: string[] = []
/** Telt op bij sluiten: een ronde bijwerken die nog loopt, stopt dan */
let generation = 0

function close(): void {
  open?.store.close()
  open = null
  generation++
}

const LIVE_FILE = 'live.bin'

/** Wat er via de API binnenkwam bij deze export; een andere export (of niets) begint opnieuw vanaf die export. */
function loadLive(store: Store): LiveState {
  try {
    const st = store.unseal<LiveState>(fs.readFileSync(path.join(dataDir(), LIVE_FILE)))
    if (st.v === 1 && st.base === store.index.importedAt) return st
  } catch {
    // nog niet bijgewerkt, of van een eerdere export (andere sleutel)
  }
  return freshLive(store)
}

function freshLive(store: Store, account = ''): LiveState {
  return emptyState(store.index.importedAt, startFromExport(store.index.contacts, store.index.latest, store.index.importedAt), account)
}

function saveLive(o: Opened): void {
  if (open !== o) return // intussen gesloten of een nieuwe export: niet over de nieuwe heen schrijven
  const file = path.join(dataDir(), LIVE_FILE)
  fs.writeFileSync(`${file}.nieuw`, o.store.seal(o.live))
  fs.renameSync(`${file}.nieuw`, file)
}

const activityOf = (o: Opened, id: string): StoredActivity[] => mergeActivity(o.store.activity(id), id, o.live, o.deleted)

const localMinute = (iso: string): string => localIso(iso).slice(0, 16)

/** Contacten uit CRM Icares erbij, en de aanpassingen op contacten uit Highrise eroverheen. */
export function applyTeamContacts(contacts: HrContact[], team: TeamContact[], removed: Set<string>): HrContact[] {
  const byId = new Map(contacts.map((c) => [c.id, c]))
  for (const t of team) {
    const base = byId.get(t.id)
    if (!base && !t.created) continue // aanpassing op een contact dat er (nog) niet is
    const c: HrContact = base
      ? { ...base, edited: true }
      : {
          id: t.id,
          kind: t.kind ?? 'person',
          name: t.name ?? '(zonder naam)',
          tags: [],
          contact: [],
          details: [],
          created: localMinute(t.createdAt),
          addedBy: t.createdBy,
          counts: { notes: 0, emails: 0, tasks: 0 },
          crm: true
        }
    if (t.name) c.name = t.name
    if (t.title === null) delete c.title
    else if (t.title) c.title = t.title
    if (t.companyId === null) {
      delete c.companyId
      delete c.companyName
    } else if (t.companyId) c.companyId = t.companyId
    if (t.contact) c.contact = t.contact
    if (t.tags) c.tags = t.tags
    if (t.background === null) delete c.background
    else if (t.background) c.background = t.background
    c.updated = localMinute(t.updatedAt)
    byId.set(c.id, c)
  }
  for (const id of removed) byId.delete(id)
  const out = [...byId.values()]
  // Naam van de organisatie bij personen (ook als die organisatie nieuw of hernoemd is)
  for (const c of out) {
    if (c.kind !== 'person' || !c.companyId) continue
    const org = byId.get(c.companyId)
    if (org) c.companyName = org.name
    else delete c.companyId
  }
  return out
}

/** Het overzicht (opnieuw) opbouwen uit de export, wat er via de API bijkwam en wat er in CRM Icares gemaakt is. */
function rebuild(o: Opened): void {
  o.deleted = new Set(o.live.deletedActivity)
  const t = teamStore()
  o.teamVersion = t?.version ?? -1
  const merged = mergeContacts(o.store.index.contacts, o.live, (id) => activityOf(o, id))
  o.index = new HrIndex(t ? applyTeamContacts(merged, t.contacts(), t.removedContacts()) : merged)
}

function current(): Opened {
  if (open) {
    // Een collega maakte iets nieuws (of je deed het zelf): het overzicht bijwerken
    const t = teamStore()
    if (t && t.version !== open.teamVersion) rebuild(open)
    return open
  }
  if (progress) throw new Error('Highrise wordt nog klaargezet. Een ogenblik.')
  if (!Store.exists(dataDir())) throw new Error('De Highrise-gegevens staan nog niet klaar op deze pc.')
  const store = Store.open(dataDir(), windowsKeys)
  const o: Opened = { store, live: loadLive(store), deleted: new Set(), baseIds: new Set(store.index.contacts.map((c) => c.id)), index: new HrIndex([]), teamVersion: -1 }
  rebuild(o)
  open = o
  return open
}

/** Onthoudt welke export er klaarstaat. */
function record(src: ExportSource): string[] {
  const files = [src.csv.path, ...(src.zip ? [src.zip.path] : [])]
  const rec: Recorded = { key: sourceKey(src), files }
  fs.writeFileSync(path.join(dataDir(), RECORD), JSON.stringify(rec, null, 2))
  return files
}

async function run(src: ExportSource, hooks: PrepareHooks): Promise<StoreIndex> {
  progress = { stage: 'Export lezen', done: 0, total: 1 }
  hooks.onProgress(progress)
  try {
    close()
    const index = await importExport({
      csv: src.csv.path,
      ...(src.zip ? { zip: src.zip.path } : {}),
      dir: dataDir(),
      keys: windowsKeys,
      onProgress: (p) => {
        if (p.stage === 'Klaar') return // pas "Klaar" als ook bron.json er staat
        progress = p
        hooks.onProgress(p)
      }
    })
    const files = record(src)
    failed = null
    broken = false
    hooks.onImported(files, index)
    return index
  } catch (e) {
    failed = { key: sourceKey(src), message: e instanceof Error ? e.message : String(e) }
    throw e
  } finally {
    progress = null
    hooks.onProgress({ stage: 'Klaar', done: 1, total: 1 })
  }
}

/**
 * Zoekt de export en zet hem op de achtergrond klaar als er nog niets klaarstaat of als er een andere export staat
 * (de SharePoint-map is de bron). Wacht alleen op het zoeken, niet op het klaarzetten.
 * Zonder force hooguit eens per paar seconden (het menu vraagt de status vaak op).
 */
export function prepare(hooks: PrepareHooks, force = false): Promise<void> {
  if (progress) return Promise.resolve()
  if (looking) return looking
  if (!force && Date.now() - lastLook < 5000) return Promise.resolve()
  lastLook = Date.now()
  looking = look(hooks, force).finally(() => {
    looking = null
  })
  return looking
}

async function look(hooks: PrepareHooks, force: boolean): Promise<void> {
  searched = searchFolders()
  const found = await findExport(searched)
  // Niet gevonden (map niet gesynchroniseerd, even offline): wat er klaarstaat, blijft gewoon open.
  if (!found || progress) return
  const key = sourceKey(found)
  const rec = recorded()
  const ready = !broken && (open !== null || Store.usable(dataDir(), windowsKeys))
  if (ready && rec && key === rec.key) {
    // Zelfde export, andere plek (bijv. eerst vanaf het bureaublad): alleen de plek bijwerken
    if (rec.files[0] !== found.csv.path || rec.files[1] !== found.zip?.path) record(found)
    return
  }
  if (!force && failed?.key === key) return
  run(found, hooks).catch(() => {
    // staat in `failed` en komt zo in de status
  })
}

export function status(): HrStatus {
  const extra: Partial<HrStatus> = { searched, ...(failed ? { error: failed.message } : {}) }
  if (progress) return { imported: false, preparing: progress, ...extra }
  if (!Store.exists(dataDir())) return { imported: false, ...extra }
  try {
    const o = current()
    const st = statusOf({ ...o.store.index, contacts: o.index.contacts })
    return { ...st, ...extra, source: recorded()?.files ?? st.source, live: liveView(o) }
  } catch (e) {
    broken = true
    return { imported: false, ...extra, error: e instanceof Error ? e.message : String(e) }
  }
}

/** Wat het menu Highrise opvraagt: eerst (zo nodig) de export zoeken en klaarzetten, dan de status. */
export async function check(hooks: PrepareHooks, rescan = false): Promise<HrStatus> {
  await prepare(hooks, rescan)
  const st = status()
  if (!broken || progress) return st
  // De kopie op deze pc is onleesbaar (andere Windows-gebruiker, oude versie): opnieuw klaarzetten als de export er is.
  await prepare(hooks, true)
  return status()
}

export function search(q: HrQuery): HrSearchResult {
  const o = current()
  // De zoektekst van notities pas laden als iemand daarin zoekt
  if (q.inNotes && !o.index.hasNotes) o.index.setNotes(mergeSearchText(o.store.searchText(), o.live, (id) => activityOf(o, id)))
  return o.index.search(q)
}

/** Notities en taken uit het dashboard staan in deze submap van de SharePoint-map. */
export const TEAM_FOLDER = 'Highrise - notities en taken'

function teamDir(): string | null {
  const root = searchFolders().find((f) => fs.existsSync(f))
  return root ? path.join(root, TEAM_FOLDER) : null
}

let team: TeamStore | null = null

/** Map even niet bereikbaar (offline, niet gesynchroniseerd): wat al ingelezen is, blijft zichtbaar. */
function teamStore(): TeamStore | null {
  const dir = teamDir()
  if (!dir) return team
  if (team?.dir !== dir) team = new TeamStore(dir)
  team.refresh()
  return team
}

function needTeam(): TeamStore {
  const t = teamDir() ? teamStore() : null
  if (!t)
    throw new Error(
      'De SharePoint-map "01 Marketing - Sales - Klanten" staat niet op deze pc, dus notities en taken kunnen niet bewaard worden. Synchroniseer die map met OneDrive.'
    )
  return t
}

const recentFile = (): string => path.join(path.dirname(dataDir()), 'highrise-recent.json')

/** "2026-12-08T13:41:05.120Z" -> "2026-12-08T14:41:05.120" (lokale tijd, zoals de datums uit de export) */
function localIso(iso: string): string {
  const d = new Date(iso)
  const p = (n: number): string => String(n).padStart(2, '0')
  // Met seconden, zodat twee notities in dezelfde minuut op de goede volgorde staan
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`
}

const newest = (a: HrActivity, b: HrActivity): number => b.written.localeCompare(a.written)

function noteView(n: TeamNote, index: HrIndex, user: string): HrActivity {
  const c = index.get(n.contactId)
  return {
    id: n.id,
    kind: 'note',
    author: n.by,
    written: localIso(n.at),
    about: c?.name ?? '',
    body: n.body,
    contactId: n.contactId,
    contactName: c?.name ?? '(onbekend contact)',
    team: true,
    ...(n.by === user ? { mine: true } : {})
  }
}

function taskView(t: TeamTask, index: HrIndex): HrTask {
  const { anchor: _anchor, ...rest } = t
  return {
    ...rest,
    ...(t.companyId ? { companyName: index.get(t.companyId)?.name ?? '(onbekende organisatie)' } : {}),
    ...(t.personId ? { personName: index.get(t.personId)?.name ?? '(onbekend)' } : {})
  }
}

/** Open taken eerst (oudste deadline bovenaan, zonder datum onderaan), dan afgeronde (laatst afgerond bovenaan). */
function byTask(a: HrTask, b: HrTask): number {
  if (!!a.doneAt !== !!b.doneAt) return a.doneAt ? 1 : -1
  if (a.doneAt && b.doneAt) return b.doneAt.localeCompare(a.doneAt)
  if (a.due !== b.due) return !a.due ? 1 : !b.due ? -1 : a.due.localeCompare(b.due)
  return b.createdAt.localeCompare(a.createdAt)
}

/** Alles van één contact, met de notities en taken uit het dashboard. Zet het contact ook bovenaan "Recent bekeken". */
export function detail(id: string, user: string): HrDetail {
  const o = current()
  const index = o.index
  const d = index.detail(id, (cid) => activityOf(o, cid))
  const ids = new Set([d.contact.id, ...d.people.map((p) => p.id)])
  const t = teamStore()
  const notes = (t?.notes() ?? []).filter((n) => ids.has(n.contactId)).map((n) => noteView(n, index, user))
  const tasks = (t?.tasks() ?? [])
    .filter((x) => (d.contact.kind === 'person' ? x.personId === id : x.companyId === id))
    .map((x) => taskView(x, index))
    .sort(byTask)
  const mails = (t?.mails() ?? []).filter((m) => m.contactIds.some((cid) => ids.has(cid))).map((m) => mailView(m, index, m.contactIds.find((cid) => ids.has(cid))!))
  try {
    addRecent(recentFile(), user, id)
  } catch {
    // niet erg
  }
  return { ...d, activity: [...notes, ...mails, ...d.activity].sort(newest), tasks }
}

/** Laatste activiteit van iedereen: de nieuwste notities en e-mails uit de export plus die uit het dashboard. */
export function feed(offset: number, limit: number, user: string): HrFeed {
  const o = current()
  const index = o.index
  const t = teamStore()
  const notes = [...(t?.notes() ?? []).map((n) => noteView(n, index, user)), ...(t?.mails() ?? []).map((m) => mailView(m, index, m.contactIds[0] ?? ''))]
  const latest: HrActivity[] = mergeLatest(o.store.index.latest, o.live, o.deleted).map((a) => ({ ...a, contactName: index.get(a.contactId)?.name ?? a.about }))
  const all = [...notes, ...latest].sort(newest)
  return { total: all.length, items: all.slice(offset, offset + limit) }
}

export function recent(user: string): HrListItem[] {
  const { index } = current()
  return recentIds(recentFile(), user)
    .map((id) => index.get(id))
    .filter((c) => !!c)
    .map((c) => index.item(c))
}

export function tasks(): HrTask[] {
  const { index } = current()
  return (teamStore()?.tasks() ?? []).map((t) => taskView(t, index)).sort(byTask)
}

const MAX_NOTE = 20_000
const MAX_TASK = 500
const DAY = /^\d{4}-\d{2}-\d{2}$/

function event<T extends TeamEvent['type']>(type: T, id: string, user: string, fields: object): TeamEvent {
  return { v: 1, type, id, at: new Date().toISOString(), by: user, ...fields } as TeamEvent
}

export function addNote(user: string, contactId: string, body: string): HrActivity {
  const { index } = current()
  if (!index.get(contactId)) throw new Error('Dit contact staat niet (meer) in de Highrise-gegevens.')
  const text = body.replace(/\r\n/g, '\n').trim()
  if (!text) throw new Error('Schrijf eerst iets in de notitie.')
  if (text.length > MAX_NOTE) throw new Error(`Een notitie mag hooguit ${MAX_NOTE.toLocaleString('nl-NL')} tekens hebben.`)
  const t = needTeam()
  const e = event('note', newId(), user, { contactId, body: text })
  t.write(e)
  return noteView(t.note(e.id)!, index, user)
}

export function deleteNote(user: string, id: string): void {
  const t = needTeam()
  const n = t.note(id)
  if (!n) throw new Error('Deze notitie bestaat niet (meer).')
  if (n.by !== user) throw new Error('Je kunt alleen je eigen notities verwijderen.')
  t.write(event('note-delete', id, user, {}))
}

function checkAssignee(a: string): string {
  const name = HR_STAFF.find((s) => s.toLowerCase() === a.trim().toLowerCase())
  if (!name) throw new Error(`Kies aan wie de taak is: ${HR_STAFF.join(', ')}.`)
  return name
}

function checkDue(due: string): string {
  if (!DAY.test(due) || Number.isNaN(new Date(`${due}T00:00`).getTime())) throw new Error('Kies een geldige datum.')
  return due
}

function checkText(text: string): string {
  const t = text.trim()
  if (!t) throw new Error('Schrijf eerst wat er moet gebeuren.')
  if (t.length > MAX_TASK) throw new Error(`Een taak mag hooguit ${MAX_TASK} tekens hebben.`)
  return t
}

function checkRepeat(r: unknown): HrRepeat {
  if (!(HR_REPEATS as readonly string[]).includes(String(r))) throw new Error('Kies hoe vaak de taak terugkomt.')
  return r as HrRepeat
}

/** De organisatie (en eventueel persoon) van een taak; zonder organisatie mag ook (een eigen taak). */
function taskAbout(index: HrIndex, companyId: unknown, personId: unknown): { companyId?: string; personId?: string } {
  const person = personId ? index.get(String(personId)) : undefined
  if (personId && (!person || person.kind !== 'person')) throw new Error('Deze persoon staat niet (meer) in CRM Icares.')
  const cid = companyId ? String(companyId) : person?.companyId
  if (!cid) return person ? { personId: person.id } : {}
  const company = index.get(cid)
  if (!company || company.kind !== 'company') throw new Error('Deze organisatie staat niet (meer) in CRM Icares.')
  return { companyId: company.id, ...(person ? { personId: person.id } : {}) }
}

export function addTask(user: string, input: HrTaskInput): HrTask {
  const { index } = current()
  const about = taskAbout(index, input.companyId, input.personId)
  const repeat = input.repeat ? checkRepeat(input.repeat) : undefined
  // Herhalend zonder datum: de eerste keer vanaf vandaag (bijv. de laatste werkdag van deze maand)
  const due = input.due ? checkDue(String(input.due)) : repeat ? firstDue(repeat, dayOf(new Date())) : undefined
  const t = needTeam()
  const e = event('task', newId(), user, {
    text: checkText(String(input.text ?? '')),
    assignee: checkAssignee(String(input.assignee ?? '')),
    ...about,
    ...(due ? { due } : {}),
    ...(repeat ? { repeat } : {})
  })
  t.write(e)
  return taskView(t.task(e.id)!, index)
}

export function updateTask(user: string, id: string, patch: HrTaskPatch): HrTask {
  const { index } = current()
  const t = needTeam()
  const task = t.task(id)
  if (!task) throw new Error('Deze taak bestaat niet (meer).')
  if (task.occurrenceOf && Object.keys(patch).some((k) => k !== 'done')) throw new Error('Dit is een afgevinkte keer van een herhalende taak; pas de taak zelf aan.')
  const fields: Partial<HrTaskPatch> = {}
  if (patch.text !== undefined) fields.text = checkText(String(patch.text))
  // Leeg = nog niemand (bijv. een support-mail die nog verdeeld moet worden)
  if (patch.assignee !== undefined) fields.assignee = patch.assignee === '' ? '' : checkAssignee(String(patch.assignee))
  if (patch.due !== undefined) fields.due = patch.due === null || patch.due === '' ? null : checkDue(String(patch.due))
  if (patch.companyId !== undefined) fields.companyId = patch.companyId === null || patch.companyId === '' ? null : taskAbout(index, patch.companyId, undefined).companyId!
  if (patch.repeat !== undefined) {
    fields.repeat = patch.repeat === null ? null : checkRepeat(patch.repeat)
    // Herhalen heeft een datum nodig: zonder datum de eerste keer vanaf vandaag
    if (fields.repeat && !task.due && !fields.due) fields.due = firstDue(fields.repeat, dayOf(new Date()))
  }
  if (fields.due === null && task.repeat && fields.repeat !== null) throw new Error('Een herhalende taak heeft een datum nodig. Zet eerst het herhalen uit.')
  if (patch.done !== undefined) fields.done = !!patch.done
  if (!Object.keys(fields).length) return taskView(task, index)
  t.write(event('task-update', id, user, fields))
  return taskView(t.task(id)!, index)
}

export function deleteTask(user: string, id: string): void {
  const t = needTeam()
  if (!t.task(id)) throw new Error('Deze taak bestaat niet (meer).')
  t.write(event('task-delete', id, user, {}))
}

/** De hele tekst van één notitie of e-mail (de lijst toont alleen het begin). */
export function body(contactId: string, activityId: string): string {
  const o = current()
  if (!o.index.get(contactId)) throw new Error('Dit contact staat niet (meer) in de Highrise-gegevens.')
  const a = activityOf(o, contactId).find((x) => x.id === activityId)
  if (a) return a.body
  const m = teamStore()?.mails().find((x) => x.id === activityId)
  if (m) return m.body
  throw new Error('Deze notitie staat niet (meer) in CRM Icares.')
}

/** Bij vergrendelen: de ontsleutelde gegevens uit het geheugen (en een ronde bijwerken stopt). */
export function forget(): void {
  close()
  liveError = undefined
}

// ---------- bijwerken via de Highrise-API ----------

let syncing: Promise<void> | null = null
let liveError: string | undefined
let liveAccount: string | undefined

const host = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

function liveView(o: Opened): HrLive {
  const st = o.live
  return {
    configured: false, // vult index.ts in (hangt af van de kluis van wie er ingelogd is)
    running: !!syncing,
    ...(liveAccount || st.account ? { account: host(liveAccount ?? st.account) } : {}),
    ...(st.lastSync ? { lastSync: st.lastSync } : {}),
    ...(st.lastChange ? { lastChange: st.lastChange } : {}),
    since: stampDate(st.start).toISOString(),
    changes: liveCounts(st),
    ...(liveError ? { error: liveError } : {})
  }
}

export interface LiveHooks {
  /** Het bijwerken begon of stopte (changed=false), of er kwam iets binnen (changed=true) */
  onUpdated(changed: boolean): void
}

/**
 * Eén ronde bijwerken: vraagt Highrise wat er sinds de vorige keer veranderd is en legt dat over de export heen.
 * Doet niets zolang de export nog klaargezet wordt of er nog niets klaarstaat. Loopt er al een ronde, dan wacht dit daarop.
 */
export function liveSync(cfg: HighriseConfig, hooks: LiveHooks): Promise<void> {
  if (syncing) return syncing
  if (progress || !Store.exists(dataDir())) return Promise.resolve()
  const gen = generation
  syncing = (async () => {
    liveAccount = cfg.url
    hooks.onUpdated(false)
    let o: Opened | null = null
    try {
      o = current()
      if (o.live.account && o.live.account !== cfg.url) {
        // Ander Highrise-account: opnieuw beginnen vanaf de export
        o.live = freshLive(o.store, cfg.url)
        rebuild(o)
      }
      o.live.account = cfg.url
      const me = o
      const api = new HighriseApi(cfg, { cancelled: () => gen !== generation || open !== me })
      await syncOnce({
        api,
        state: me.live,
        inBase: (id) => me.baseIds.has(id),
        save: () => saveLive(me),
        changed: () => {
          if (open !== me) return
          rebuild(me)
          hooks.onUpdated(true)
        }
      })
      liveError = undefined
    } catch (e) {
      if (gen === generation) liveError = e instanceof Error ? e.message : String(e)
    } finally {
      // Ook na een fout bewaren: wat al binnen is, hoeft de volgende keer niet opnieuw
      if (o && gen === generation) {
        try {
          saveLive(o)
        } catch (e) {
          liveError = `Bewaren lukte niet: ${e instanceof Error ? e.message : String(e)}`
        }
      }
      syncing = null
      hooks.onUpdated(false)
    }
  })()
  return syncing
}

// ---------- contacten en organisaties in CRM Icares ----------
// Nieuwe contacten en organisaties, en aanpassingen op bestaande (ook uit Highrise), staan in dezelfde gedeelde map als
// notities en taken (zie team.ts). Nieuwe krijgen een ID "crm-…", zodat ze nooit botsen met de nummers uit Highrise.

const MAX_NAME = 200
const MAX_FIELD = 500
const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i

function checkName(n: unknown, what: string): string {
  const s = String(n ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!s) throw new Error(`Vul de naam van de ${what} in.`)
  if (s.length > MAX_NAME) throw new Error(`Een naam mag hooguit ${MAX_NAME} tekens hebben.`)
  return s
}

const cleanTags = (tags: unknown): string[] =>
  [
    ...new Set(
      (Array.isArray(tags) ? tags : [])
        .map((t) => String(t).trim())
        .filter(Boolean)
        .map((t) => t.slice(0, 60))
    )
  ].slice(0, 30)

/** De contactgegevens uit het formulier in de lijst van het contact zetten; andere gegevens (uit Highrise) blijven staan. */
export function withFields(current: HrField[], fields: HrContactInput['fields'] | undefined): HrField[] {
  if (!fields) return current
  const out = [...current]
  for (const f of HR_CONTACT_FIELDS) {
    const raw = fields[f.key]
    if (raw === undefined) continue
    const value = String(raw).trim().slice(0, MAX_FIELD)
    if (f.key === 'email' && value && !EMAIL.test(value)) throw new Error(`"${value}" is geen geldig e-mailadres.`)
    const i = out.findIndex((x) => x.label === f.label)
    if (!value) {
      if (i >= 0) out.splice(i, 1)
      continue
    }
    const field: HrField = 'link' in f && f.link ? { label: f.label, value, link: true } : { label: f.label, value }
    if (i >= 0) out[i] = field
    else out.push(field)
  }
  return out
}

/** Bestaande organisatie, of een nieuwe aanmaken (bestaat er al een met precies die naam, dan die). */
function companyFor(index: HrIndex, t: TeamStore, user: string, companyId: unknown, newCompany: unknown): string | undefined {
  if (newCompany && String(newCompany).trim()) {
    const name = checkName(newCompany, 'organisatie')
    const existing = index.contacts.find((c) => c.kind === 'company' && c.name.toLowerCase() === name.toLowerCase())
    if (existing) return existing.id
    const id = `crm-${newId()}`
    t.write(event('contact', id, user, { kind: 'company', name, contact: [], tags: [] }))
    return id
  }
  if (!companyId) return undefined
  const org = index.get(String(companyId))
  if (!org || org.kind !== 'company') throw new Error('Deze organisatie staat niet (meer) in CRM Icares.')
  return org.id
}

export function createContact(user: string, input: HrContactInput): HrListItem {
  const { index } = current()
  const t = needTeam()
  const kind = input?.kind === 'company' ? 'company' : 'person'
  const name = checkName(input?.name, kind === 'company' ? 'organisatie' : 'persoon')
  if (kind === 'company') {
    const same = index.contacts.find((c) => c.kind === 'company' && c.name.toLowerCase() === name.toLowerCase())
    if (same) throw new Error(`Er staat al een organisatie "${same.name}" in CRM Icares.`)
  }
  const companyId = kind === 'person' ? companyFor(index, t, user, input.companyId, input.newCompany) : undefined
  const title = kind === 'person' ? String(input.title ?? '').trim() : ''
  const background = String(input.background ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
  const id = `crm-${newId()}`
  t.write(
    event('contact', id, user, {
      kind,
      name,
      ...(title ? { title: title.slice(0, MAX_FIELD) } : {}),
      ...(companyId ? { companyId } : {}),
      contact: withFields([], input.fields),
      tags: cleanTags(input.tags),
      ...(background ? { background: background.slice(0, MAX_NOTE) } : {})
    })
  )
  const now = current()
  const c = now.index.get(id)
  if (!c) throw new Error('Het contact is bewaard, maar staat nog niet in het overzicht. Probeer het zo opnieuw.')
  return now.index.item(c)
}

export function updateContact(user: string, id: string, patch: HrContactPatch): HrContact {
  const { index } = current()
  const c = index.get(id)
  if (!c) throw new Error('Dit contact staat niet (meer) in CRM Icares.')
  if (c.kind !== 'company' && c.kind !== 'person') throw new Error('Deals en cases kun je hier niet aanpassen.')
  const t = needTeam()
  const p = patch ?? {}
  const fields: Record<string, unknown> = {}
  if (p.name !== undefined) {
    const n = checkName(p.name, c.kind === 'company' ? 'organisatie' : 'persoon')
    if (n !== c.name) fields.name = n
  }
  if (p.title !== undefined && c.kind === 'person') {
    const v = String(p.title).trim().slice(0, MAX_FIELD)
    if (v !== (c.title ?? '')) fields.title = v || null
  }
  if (c.kind === 'person' && (p.companyId !== undefined || p.newCompany)) {
    const cid = p.newCompany || p.companyId ? (companyFor(index, t, user, p.companyId, p.newCompany) ?? null) : null
    if (cid !== (c.companyId ?? null)) fields.companyId = cid
  }
  if (p.fields) {
    const next = withFields(c.contact, p.fields)
    if (JSON.stringify(next) !== JSON.stringify(c.contact)) fields.contact = next
  }
  if (p.tags !== undefined) {
    const tags = cleanTags(p.tags)
    if (JSON.stringify(tags) !== JSON.stringify(c.tags)) fields.tags = tags
  }
  if (p.background !== undefined) {
    const b = String(p.background).replace(/\r\n/g, '\n').trim().slice(0, MAX_NOTE)
    if (b !== (c.background ?? '')) fields.background = b || null
  }
  if (Object.keys(fields).length) t.write(event('contact-update', id, user, fields))
  return current().index.get(id) ?? c
}

/** Alleen wat in CRM Icares gemaakt is (wat uit Highrise komt, blijft). */
export function deleteContact(user: string, id: string): void {
  const t = needTeam()
  if (!t.contact(id)?.created) throw new Error('Alleen contacten en organisaties die in CRM Icares gemaakt zijn, kun je verwijderen.')
  t.write(event('contact-delete', id, user, {}))
}

// ---------- verstuurde mails bij de juiste contacten (zie mailarchief.ts) ----------

/** Waar de bijlagen van verstuurde mails staan: naast de map met notities en taken, in dezelfde SharePoint-map */
export const FILES_FOLDER = 'CRM Icares - bestanden'

/** De SharePoint-map (01 Marketing - Sales - Klanten) op deze pc, of null als die er niet is */
function crmRoot(): string | null {
  return searchFolders().find((f) => fs.existsSync(f)) ?? null
}

/** Zo groot mag een bijlage zijn om bewaard te worden; grotere staan er alleen met de naam */
export const MAX_FILE = 15 * 1024 * 1024

const afzender = (mailbox: string): string => MAIL_MENU.find((m) => m.adres === mailbox)?.naam ?? mailbox

function mailView(m: TeamMail, index: HrIndex, contactId: string): HrActivity {
  const c = index.get(contactId)
  const long = m.body.length > BODY_PREVIEW
  const written = localIso(m.sentAt).slice(0, 19)
  return {
    id: m.id,
    kind: 'email',
    author: afzender(m.mailbox),
    written,
    about: m.to.join(', '),
    subject: m.subject || '(geen onderwerp)',
    body: long ? m.body.slice(0, BODY_PREVIEW) : m.body,
    ...(long ? { truncated: true } : {}),
    contactId,
    contactName: c?.name ?? '(onbekend contact)',
    team: true,
    ...(m.files.length ? { files: m.files.map((f) => fileView(f, written, m.subject)) } : {})
  }
}

const fileView = (f: TeamFile, written: string, subject: string): HrFile => ({ name: f.name, size: f.size, ...(f.path ? { ref: `crm:${f.path}` } : {}), written, subject })

/** Een mail die verstuurd is, zoals de map Verzonden hem geeft */
export interface ArchiefMail {
  /** Vaste ID (uit de Message-ID), zodat dezelfde mail maar één keer binnenkomt */
  id: string
  mailbox: string
  van: string
  aan: string[]
  cc: string[]
  bcc: string[]
  onderwerp: string
  tekst: string
  /** ISO */
  datum: string
  bijlagen: { naam: string; grootte: number; data?: Buffer }[]
}

/** Een vaste ID voor een mail: uit de Message-ID, of anders uit mailbox, datum en onderwerp */
export function mailId(messageId: string | undefined, mailbox: string, datum: string, onderwerp: string): string {
  return crypto
    .createHash('sha1')
    .update(messageId?.trim() || `${mailbox}|${datum}|${onderwerp}`)
    .digest('hex')
    .slice(0, 24)
}

const veilig = (naam: string): string =>
  naam
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_')
    .replace(/[. ]+$/, '')
    .slice(0, 150) || 'bijlage'

/**
 * Een verstuurde mail bij de contacten zetten waar hij naartoe ging (en onbekende ontvangers als contact toevoegen).
 * Geeft false als de mail er al stond of alleen naar Icares ging.
 */
export function archiveerMail(user: string, m: ArchiefMail): boolean {
  const t = needTeam()
  if (t.hasMail(m.id)) return false
  const ontvangers = externeOntvangers(m)
  if (!ontvangers.length) return false
  const { index } = current()
  const ids: string[] = []
  for (const s of planVoor(ontvangers, maakZoeker(index.contacts))) {
    if (s.bestaand) {
      ids.push(s.bestaand)
      continue
    }
    const p = s.persoon!
    if (p.orgNieuw)
      t.writeOnce(
        event('contact', p.orgNieuw.id, user, { kind: 'company', name: p.orgNieuw.naam, contact: [{ label: 'Website (werk)', value: p.orgNieuw.domein, link: true }], tags: [], via: 'mail' }),
        p.orgNieuw.id
      )
    const orgId = p.orgId ?? p.orgNieuw?.id
    t.writeOnce(event('contact', p.id, user, { kind: 'person', name: p.naam, ...(orgId ? { companyId: orgId } : {}), contact: [{ label: 'E-mail (werk)', value: s.adres }], tags: [], via: 'mail' }), p.id)
    ids.push(p.id)
  }
  // Bijlagen in de SharePoint-map, zodat collega's ze ook kunnen openen
  const files: TeamFile[] = []
  const root = crmRoot()
  const maand = (m.datum || new Date().toISOString()).slice(0, 7)
  for (const b of m.bijlagen) {
    if (!root || !b.data || b.data.length > MAX_FILE) {
      files.push({ name: b.naam, size: b.grootte })
      continue
    }
    const rel = [FILES_FOLDER, maand, `${m.id.slice(0, 8)} ${veilig(b.naam)}`]
    const full = path.join(root, ...rel)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    try {
      fs.writeFileSync(full, b.data, { flag: 'wx' })
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
    files.push({ name: b.naam, size: b.data.length, path: rel.join('/') })
  }
  return t.writeOnce(
    event('mail', m.id, user, {
      mailbox: m.mailbox,
      from: m.van,
      to: m.aan,
      ...(m.cc.length ? { cc: m.cc } : {}),
      subject: m.onderwerp,
      body: m.tekst.slice(0, 50_000),
      sentAt: m.datum || new Date().toISOString(),
      contactIds: [...new Set(ids)],
      ...(files.length ? { files } : {})
    }),
    m.id
  )
}

/** Het volledige pad van een bewaarde bijlage ("crm:<pad>"), alleen binnen de map met bestanden. */
export function crmFilePath(ref: string): string {
  const root = crmRoot()
  if (!root) throw new Error('De SharePoint-map "01 Marketing - Sales - Klanten" staat niet op deze pc.')
  const rel = ref.replace(/^crm:/, '')
  const base = path.resolve(root, FILES_FOLDER)
  const full = path.resolve(root, ...rel.split('/'))
  if (!full.toLowerCase().startsWith(base.toLowerCase() + path.sep)) throw new Error('Dit bestand valt buiten de map met bestanden.')
  if (!fs.existsSync(full)) throw new Error(`Het bestand is niet (meer) gevonden: ${full}`)
  return full
}

/** Bestanden bij een contact: bijlagen van verstuurde mails (CRM Icares), en waar Highrise ze kan vinden. */
export function filesFor(id: string): { files: HrFile[]; subjects: FileSubject[] } {
  const o = current()
  const c = o.index.get(id)
  if (!c) throw new Error('Dit contact staat niet (meer) in CRM Icares.')
  const people = c.kind === 'company' ? o.index.contacts.filter((p) => p.kind === 'person' && p.companyId === c.id) : []
  const ids = new Set([c.id, ...people.map((p) => p.id)])
  const files: HrFile[] = []
  for (const m of teamStore()?.mails() ?? []) {
    const cid = m.contactIds.find((x) => ids.has(x))
    if (!cid) continue
    const written = localIso(m.sentAt).slice(0, 19)
    for (const f of m.files) files.push({ ...fileView(f, written, m.subject), contactName: o.index.get(cid)?.name ?? '' })
  }
  const subjects = [c, ...people.slice(0, MAX_PEOPLE)]
    .map((x) => {
      const p = subjectPath(x.id, x.kind)
      return p ? { path: p, name: x.name } : null
    })
    .filter((x): x is FileSubject => !!x)
  return { files: files.sort((a, b) => (b.written ?? '').localeCompare(a.written ?? '')), subjects }
}


// ---------- homescreen: jouw taken, de support-mail en je eigen to-do-lijst ----------

/** "Jim Luca Widdershoven" -> "Jim" */
export const firstName = (user: string): string => String(user ?? '').trim().split(/\s+/)[0] || String(user ?? '')

const ownView = (x: TeamTask): HrTask => {
  const { anchor: _anchor, ...rest } = x
  return rest
}

export function home(user: string, canCrm: boolean, staffOverride?: string): HrHome {
  const staff = staffOverride || staffName(user)
  const base: HrHome = { firstName: firstName(user), ...(staff ? { staff } : {}), mine: [], support: [], todos: [], badge: 0, fresh: [] }
  const t = teamDir() ? teamStore() : null
  if (!t) return { ...base, note: 'De SharePoint-map "01 Marketing - Sales - Klanten" staat niet op deze pc: zonder die map zijn er geen taken en geen to-do-lijst.' }
  const todos: HrTodo[] = t
    .todos(user)
    .map(({ owner: _owner, ...x }) => x)
    .sort((a, b) => (!!a.doneAt === !!b.doneAt ? b.createdAt.localeCompare(a.createdAt) : a.doneAt ? 1 : -1))
  if (!canCrm) return { ...base, todos }
  let index: HrIndex | null = null
  try {
    index = current().index
  } catch {
    index = null // CRM nog niet klaargezet: dan zonder namen van organisaties
  }
  const view = (x: TeamTask): HrTask => (index ? taskView(x, index) : ownView(x))
  const open = t.tasks().filter((x) => !x.doneAt && !x.occurrenceOf)
  const mine = staff ? open.filter((x) => x.assignee === staff).map(view).sort(byTask) : []
  const support = open
    .filter((x) => x.source?.kind === 'support-mail')
    .map(view)
    .sort((a, b) => (b.source?.date || b.createdAt).localeCompare(a.source?.date || a.createdAt))
  // Het getal in het menu: wat iemand anders aan jou gaf en nog niet klaar is
  const fresh = mine.filter((x) => !!x.assignedBy && x.assignedBy !== user).map((x) => x.id)
  // Het getal in het menu: al je open taken, behalve een herhalende die pas later weer aan de beurt is
  const today = dayOf(new Date())
  const badge = mine.filter((x) => !(x.repeat && x.due && x.due > today)).length
  return { ...base, mine, support, todos, badge, fresh }
}

/** Nieuwe mails op support@ als taak, nog niet verdeeld. Eén taak per mail, ook als meer pc's hem tegelijk zien. */
export function supportTasks(user: string, mailbox: string, mails: { uid: number; van: string; vanAdres: string; onderwerp: string; datum: string }[]): number {
  const t = teamDir() ? teamStore() : null
  if (!t) return 0
  let n = 0
  for (const m of mails) {
    const id = supportTaskId(mailbox, m)
    if (t.task(id)) continue
    const source: HrTaskSource = { kind: 'support-mail', mailbox, uid: m.uid, from: m.van || m.vanAdres, subject: m.onderwerp, date: m.datum }
    if (t.writeOnce(event('task', id, user, { text: `Support-mail: ${m.onderwerp || '(geen onderwerp)'}`.slice(0, MAX_TASK), assignee: '', source }), id)) n++
  }
  return n
}

/** De vaste ID van de taak bij een mail (dezelfde voor elke pc) */
export const supportTaskId = (mailbox: string, m: { uid: number; datum: string; onderwerp: string }): string =>
  `sup-${crypto.createHash('sha1').update(`${mailbox}|${m.uid}|${m.datum}|${m.onderwerp}`).digest('hex').slice(0, 20)}`

/** "Toewijzen aan" bij een mail: de taak bij die mail maken (als die er nog niet is) en aan iemand geven ('' = nog niemand) */
export function mailTaak(user: string, mailbox: string, m: { uid: number; van: string; vanAdres: string; onderwerp: string; datum: string }, assignee: string): HrTask {
  needTeam()
  supportTasks(user, mailbox, [m])
  const id = supportTaskId(mailbox, m)
  if (!teamStore()?.task(id)) throw new Error('De taak bij deze mail kon niet gemaakt worden.')
  return updateTask(user, id, { assignee })
}

/** Hoe ver de mails in de lijst zijn (alleen mails waar een taak bij hoort) */
export function mailTaken(mailbox: string, koppen: { uid: number; datum: string; onderwerp: string }[]): Record<number, HrMailTaak> {
  const t = teamDir() ? teamStore() : null
  const out: Record<number, HrMailTaak> = {}
  if (!t) return out
  for (const k of koppen) {
    const x = t.task(supportTaskId(mailbox, k))
    if (x) out[k.uid] = { id: x.id, assignee: x.assignee, done: !!x.doneAt }
  }
  return out
}

const MAX_TODO = 300
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

function myTodo(t: TeamStore, user: string, id: string): void {
  const x = t.todo(id)
  if (!x || x.owner !== user) throw new Error('Dit staat niet (meer) op je to-do-lijst.')
}

export function todoAdd(user: string, text: string, day?: string): HrTodo {
  const v = String(text ?? '').trim()
  if (!v) throw new Error('Schrijf eerst wat er op je lijstje moet.')
  if (v.length > MAX_TODO) throw new Error(`Hooguit ${MAX_TODO} tekens.`)
  const d = day && DAY_RE.test(String(day)) ? String(day) : dayOf(new Date())
  const t = needTeam()
  const id = newId()
  t.write(event('todo', id, user, { text: v, day: d }))
  const x = t.todo(id)!
  return { id: x.id, text: x.text, day: x.day, createdAt: x.createdAt }
}

export function todoUpdate(user: string, id: string, patch: { done?: boolean; text?: string }): void {
  const t = needTeam()
  myTodo(t, user, id)
  const fields: Record<string, unknown> = {}
  if (patch?.done !== undefined) fields.done = !!patch.done
  if (patch?.text !== undefined) {
    const v = String(patch.text).trim()
    if (!v) throw new Error('Een leeg punt kan niet; verwijder het liever.')
    fields.text = v.slice(0, MAX_TODO)
  }
  if (Object.keys(fields).length) t.write(event('todo-update', id, user, fields))
}

export function todoDelete(user: string, id: string): void {
  const t = needTeam()
  myTodo(t, user, id)
  t.write(event('todo-delete', id, user, {}))
}
