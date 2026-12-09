// Highrise in het dashboard: de export uit de SharePoint-map halen en klaarzetten, zoeken en bekijken,
// plus nieuwe notities en taken (gedeeld via dezelfde SharePoint-map, zie team.ts).
// De klaargezette kopie van de export staat alleen op deze pc, versleuteld met Windows.
import fs from 'node:fs'
import path from 'node:path'
import { safeStorage } from 'electron'
import {
  HR_STAFF,
  type HrActivity,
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
import { newId, TeamStore, type TeamEvent, type TeamNote, type TeamTask } from './team'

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
  /** Export en API samen */
  index: HrIndex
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

/** Het overzicht (opnieuw) opbouwen uit de export en wat er via de API bijkwam. */
function rebuild(o: Opened): void {
  o.deleted = new Set(o.live.deletedActivity)
  o.index = new HrIndex(mergeContacts(o.store.index.contacts, o.live, (id) => activityOf(o, id)))
}

function current(): Opened {
  if (open) return open
  if (progress) throw new Error('Highrise wordt nog klaargezet. Een ogenblik.')
  if (!Store.exists(dataDir())) throw new Error('De Highrise-gegevens staan nog niet klaar op deze pc.')
  const store = Store.open(dataDir(), windowsKeys)
  const o: Opened = { store, live: loadLive(store), deleted: new Set(), baseIds: new Set(store.index.contacts.map((c) => c.id)), index: new HrIndex([]) }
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
  return {
    ...t,
    companyName: index.get(t.companyId)?.name ?? '(onbekende organisatie)',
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
  try {
    addRecent(recentFile(), user, id)
  } catch {
    // niet erg
  }
  return { ...d, activity: [...notes, ...d.activity].sort(newest), tasks }
}

/** Laatste activiteit van iedereen: de nieuwste notities en e-mails uit de export plus die uit het dashboard. */
export function feed(offset: number, limit: number, user: string): HrFeed {
  const o = current()
  const index = o.index
  const notes = (teamStore()?.notes() ?? []).map((n) => noteView(n, index, user))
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

export function addTask(user: string, input: HrTaskInput): HrTask {
  const { index } = current()
  const company = index.get(String(input.companyId ?? ''))
  if (!company || company.kind !== 'company') throw new Error('Kies de organisatie waar de taak over gaat.')
  const person = input.personId ? index.get(String(input.personId)) : undefined
  if (input.personId && (!person || person.kind !== 'person')) throw new Error('Deze persoon staat niet (meer) in de Highrise-gegevens.')
  const t = needTeam()
  const e = event('task', newId(), user, {
    text: checkText(String(input.text ?? '')),
    assignee: checkAssignee(String(input.assignee ?? '')),
    companyId: company.id,
    ...(person ? { personId: person.id } : {}),
    ...(input.due ? { due: checkDue(String(input.due)) } : {})
  })
  t.write(e)
  return taskView(t.task(e.id)!, index)
}

export function updateTask(user: string, id: string, patch: HrTaskPatch): HrTask {
  const { index } = current()
  const t = needTeam()
  if (!t.task(id)) throw new Error('Deze taak bestaat niet (meer).')
  const fields: Partial<HrTaskPatch> = {}
  if (patch.text !== undefined) fields.text = checkText(String(patch.text))
  if (patch.assignee !== undefined) fields.assignee = checkAssignee(String(patch.assignee))
  if (patch.due !== undefined) fields.due = patch.due === null || patch.due === '' ? null : checkDue(String(patch.due))
  if (patch.done !== undefined) fields.done = !!patch.done
  if (!Object.keys(fields).length) return taskView(t.task(id)!, index)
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
  if (!a) throw new Error('Deze notitie staat niet (meer) in de Highrise-gegevens.')
  return a.body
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
