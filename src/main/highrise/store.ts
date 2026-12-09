// Opslag van de Highrise-gegevens op deze pc: versleuteld (AES-256-GCM) en ingepakt (gzip).
// De sleutel zelf wordt met Windows versleuteld (zie service.ts); hier is hij een parameter, zodat dit testbaar is.
//
//   sleutel.bin    de sleutel, versleuteld met Windows
//   index.bin      alle organisaties en personen (zonder notities), plus waar hun notities staan
//   zoektekst.bin  notities, taken en e-mailonderwerpen per contact, om in te zoeken
//   notities.bin   per contact een blok met alle notities, e-mails en taken
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import PizZip from 'pizzip'
import type { HrContact, HrField, HrProgress, HrStatus } from '../../shared/highrise'
import { contactsFromCsv, formatAddress, linkCompanies, parseCsv, parseTxt, type StoredActivity, type TxtRecord } from './parse'

export interface Cipher {
  seal(plain: Buffer): Buffer
  open(sealed: Buffer): Buffer
}

/** AES-256-GCM: [12 bytes iv][16 bytes tag][versleutelde gegevens]. */
export function aesCipher(key: Buffer): Cipher {
  if (key.length !== 32) throw new Error('Ongeldige sleutel.')
  return {
    seal(plain) {
      const iv = crypto.randomBytes(12)
      const c = crypto.createCipheriv('aes-256-gcm', key, iv)
      const body = Buffer.concat([c.update(plain), c.final()])
      return Buffer.concat([iv, c.getAuthTag(), body])
    },
    open(sealed) {
      const d = crypto.createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12))
      d.setAuthTag(sealed.subarray(12, 28))
      return Buffer.concat([d.update(sealed.subarray(28)), d.final()])
    }
  }
}

export const pack = (c: Cipher, value: unknown): Buffer => c.seal(zlib.gzipSync(Buffer.from(JSON.stringify(value), 'utf8'), { level: 6 }))
export const unpack = <T>(c: Cipher, buf: Buffer): T => JSON.parse(zlib.gunzipSync(c.open(buf)).toString('utf8')) as T

/** Een recente notitie of e-mail voor "Laatste activiteit" (met het begin van de tekst) */
export interface LatestItem extends StoredActivity {
  contactId: string
  truncated?: boolean
}

/** Zoveel recente notities en e-mails komen in "Laatste activiteit"; zoveel tekens per stuk. */
export const LATEST_MAX = 500
export const LATEST_TEXT = 1200

export interface StoreIndex {
  version: 2
  importedAt: string
  source: string[]
  skipped: number
  contacts: HrContact[]
  /** contact-ID -> [positie, lengte] in notities.bin */
  activity: Record<string, [number, number]>
  /** De nieuwste notities en e-mails van iedereen, nieuwste eerst */
  latest: LatestItem[]
}

export interface KeyProtector {
  protect(key: Buffer): Buffer
  unprotect(data: Buffer): Buffer
}

const FILES = { key: 'sleutel.bin', index: 'index.bin', search: 'zoektekst.bin', activity: 'notities.bin' }

/** Zoektekst per contact: niet eindeloos (een paar contacten hebben duizenden e-mails). */
const MAX_SEARCH_TEXT = 40_000

/** Waarin "ook zoeken in notities" zoekt: onderwerpen van e-mails, en onderwerp en tekst van de rest. */
export function searchTextOf(items: StoredActivity[]): string {
  return items
    .map((a) => (a.kind === 'email' ? (a.subject ?? '') : [a.subject, a.body].filter(Boolean).join(' ')))
    .filter(Boolean)
    .join('\n')
    .slice(0, MAX_SEARCH_TEXT)
}

/** Een recente notitie of e-mail in de vorm van "Laatste activiteit" (met alleen het begin van de tekst). */
export function latestItem(a: StoredActivity, contactId: string): LatestItem {
  const long = a.body.length > LATEST_TEXT
  return { ...a, body: long ? a.body.slice(0, LATEST_TEXT) : a.body, contactId, ...(long ? { truncated: true } : {}) }
}

const tick = (): Promise<void> => new Promise((r) => setImmediate(r))

export interface ImportOptions {
  csv: string
  zip?: string
  dir: string
  keys: KeyProtector
  onProgress?: (p: HrProgress) => void
}

/**
 * Leest de export en schrijft een nieuwe, versleutelde kopie naar `dir`.
 * Eerst in een tijdelijke map; pas als alles gelukt is vervangt die de oude gegevens.
 */
export async function importExport(o: ImportOptions): Promise<StoreIndex> {
  const report = (stage: string, done: number, total: number): void => o.onProgress?.({ stage, done, total })
  report('Contacten lezen', 0, 1)
  await tick()
  const contacts = contactsFromCsv(parseCsv(fs.readFileSync(o.csv, 'utf8')))
  if (!contacts.length) throw new Error('In contacts.csv staan geen contacten.')
  const byId = new Map(contacts.map((c) => [c.id, c]))

  const tmp = `${o.dir}.nieuw`
  fs.rmSync(tmp, { recursive: true, force: true })
  fs.mkdirSync(tmp, { recursive: true })
  const key = crypto.randomBytes(32)
  const cipher = aesCipher(key)
  fs.writeFileSync(path.join(tmp, FILES.key), o.keys.protect(key))

  const activity: Record<string, [number, number]> = {}
  const searchText: Record<string, string> = {}
  const companyIds = new Map<string, string>()
  let latest: LatestItem[] = []
  const trimLatest = (): void => {
    latest.sort((a, b) => b.written.localeCompare(a.written))
    latest = latest.slice(0, LATEST_MAX)
  }
  let skipped = 0
  const fd = fs.openSync(path.join(tmp, FILES.activity), 'w+')
  try {
    let offset = 0
    if (o.zip) {
      report('Notities en e-mails lezen', 0, 1)
      await tick()
      const zip = new PizZip(fs.readFileSync(o.zip))
      const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir && /^(contacts|deals|cases)\/.+\.txt$/i.test(n))
      if (!names.some((n) => n.toLowerCase().startsWith('contacts/'))) throw new Error('Dit lijkt geen Highrise-export: de map "contacts" ontbreekt in de zip.')
      for (let i = 0; i < names.length; i++) {
        if (i % 150 === 0) {
          report('Notities en e-mails lezen', i, names.length)
          await tick()
        }
        const name = names[i]
        let rec: TxtRecord
        try {
          rec = parseTxt(zip.files[name].asText())
        } catch {
          skipped++
          continue
        } finally {
          delete zip.files[name] // uitgepakte tekst niet vasthouden
        }
        const addresses: HrField[] = rec.addresses.map((a) => ({ label: 'Adres', value: formatAddress(a) }))
        const folder = name.slice(0, name.indexOf('/')).toLowerCase()
        // Deals en cases hebben hun eigen nummering
        const id = folder === 'deals' ? `deal-${rec.id}` : folder === 'cases' ? `case-${rec.id}` : rec.id
        let c = byId.get(id)
        if (!c) {
          // Staat niet in de CSV (deals, cases, of een contact dat later is toegevoegd)
          c = {
            id,
            kind: folder === 'deals' ? 'deal' : folder === 'cases' ? 'case' : rec.companyId ? 'person' : 'company',
            name: rec.name || '(zonder naam)',
            tags: rec.tags,
            contact: [...addresses, ...rec.contact],
            details: [],
            counts: { notes: 0, emails: 0, tasks: 0 }
          }
          if (rec.companyName && c.kind === 'person') c.companyName = rec.companyName
          if (rec.background) c.background = rec.background
          const first = rec.addresses.find((a) => a.city)
          if (first) {
            c.city = first.city
            if (first.country) c.country = first.country
          }
          contacts.push(c)
          byId.set(c.id, c)
        } else {
          // De CSV is de bron, behalve voor adressen: die plakt meerdere adressen in één cel aan elkaar
          if (addresses.length) {
            c.contact = [...addresses, ...c.contact.filter((f) => !f.label.startsWith('Adres ('))]
            const first = rec.addresses.find((a) => a.city)
            if (first) {
              c.city = first.city
              c.country = first.country || c.country
            }
          }
          for (const f of rec.contact) if (!c.contact.some((g) => g.value.toLowerCase().includes(f.value.toLowerCase()))) c.contact.push(f)
          if (!c.background && rec.background) c.background = rec.background
        }
        if (rec.companyId) companyIds.set(c.id, rec.companyId)
        if (!rec.activity.length) continue
        // Hetzelfde contact in twee bestanden: samenvoegen, zonder dubbele notities
        const prev = activity[c.id] ? readActivity(fd, cipher, activity[c.id]) : []
        const have = new Set(prev.map((a) => `${a.kind}:${a.id}`))
        const fresh = rec.activity.filter((a) => !have.has(`${a.kind}:${a.id}`))
        const items: StoredActivity[] = [...prev, ...fresh]
        for (const a of fresh) {
          if (a.kind === 'task' || !a.written) continue
          latest.push(latestItem(a, c.id))
        }
        if (latest.length > LATEST_MAX * 4) trimLatest()
        c.counts = {
          notes: items.filter((a) => a.kind === 'note' || a.kind === 'comment').length,
          emails: items.filter((a) => a.kind === 'email').length,
          tasks: items.filter((a) => a.kind === 'task').length
        }
        const block = pack(cipher, items)
        fs.writeSync(fd, block, 0, block.length, offset)
        activity[c.id] = [offset, block.length]
        offset += block.length
        searchText[c.id] = searchTextOf(items)
      }
      report('Notities en e-mails lezen', names.length, names.length)
    }
  } finally {
    fs.closeSync(fd)
  }

  report('Opslaan', 0, 1)
  await tick()
  linkCompanies(contacts, companyIds)
  trimLatest()
  const index: StoreIndex = {
    version: 2,
    importedAt: new Date().toISOString(),
    source: [o.csv, ...(o.zip ? [o.zip] : [])].map((p) => path.basename(p)),
    skipped,
    contacts,
    activity,
    latest
  }
  fs.writeFileSync(path.join(tmp, FILES.index), pack(cipher, index))
  fs.writeFileSync(path.join(tmp, FILES.search), pack(cipher, searchText))

  // Wisselen: oude gegevens pas weg als de nieuwe klaarstaan
  const old = `${o.dir}.oud`
  fs.rmSync(old, { recursive: true, force: true })
  if (fs.existsSync(o.dir)) fs.renameSync(o.dir, old)
  fs.renameSync(tmp, o.dir)
  fs.rmSync(old, { recursive: true, force: true })
  report('Klaar', 1, 1)
  return index
}

function readActivity(fd: number, cipher: Cipher, [offset, length]: [number, number]): StoredActivity[] {
  const buf = Buffer.alloc(length)
  fs.readSync(fd, buf, 0, length, offset)
  return unpack<StoredActivity[]>(cipher, buf)
}

/** Een geopende kopie: de index staat in het geheugen, notities worden per contact gelezen. */
export class Store {
  readonly index: StoreIndex
  private readonly cipher: Cipher
  /** notities.bin blijft open zolang deze kopie open is (één keer openen is sneller dan per contact) */
  private fd: number | null = null

  private constructor(
    private readonly dir: string,
    cipher: Cipher
  ) {
    this.cipher = cipher
    this.index = unpack<StoreIndex>(cipher, fs.readFileSync(path.join(dir, FILES.index)))
    if (this.index.version !== 2) throw new Error('Deze Highrise-gegevens komen uit een andere versie van het dashboard.')
  }

  static exists(dir: string): boolean {
    return fs.existsSync(path.join(dir, FILES.index)) && fs.existsSync(path.join(dir, FILES.key))
  }

  static open(dir: string, keys: KeyProtector): Store {
    let key: Buffer
    try {
      key = keys.unprotect(fs.readFileSync(path.join(dir, FILES.key)))
    } catch {
      throw new Error('De Highrise-gegevens op deze pc kunnen niet geopend worden (andere Windows-gebruiker?). Ze worden opnieuw klaargezet zodra de export gevonden is.')
    }
    return new Store(dir, aesCipher(key))
  }

  /** Is er een kopie die deze Windows-gebruiker kan openen? (Zonder alles te ontsleutelen.) */
  static usable(dir: string, keys: KeyProtector): boolean {
    if (!Store.exists(dir)) return false
    try {
      keys.unprotect(fs.readFileSync(path.join(dir, FILES.key)))
      return true
    } catch {
      return false
    }
  }

  activity(id: string): StoredActivity[] {
    const at = this.index.activity[id]
    if (!at) return []
    this.fd ??= fs.openSync(path.join(this.dir, FILES.activity), 'r')
    return readActivity(this.fd, this.cipher, at)
  }

  /** Nodig voor opnieuw importeren of verwijderen: Windows laat een geopend bestand niet verplaatsen. */
  close(): void {
    if (this.fd !== null) fs.closeSync(this.fd)
    this.fd = null
  }

  searchText(): Record<string, string> {
    return unpack<Record<string, string>>(this.cipher, fs.readFileSync(path.join(this.dir, FILES.search)))
  }

  /** Versleutelen met dezelfde sleutel (voor wat er via de API bijkomt, zie live.ts) */
  seal(value: unknown): Buffer {
    return pack(this.cipher, value)
  }

  unseal<T>(buf: Buffer): T {
    return unpack<T>(this.cipher, buf)
  }
}

export function statusOf(index: StoreIndex): HrStatus {
  const counts = { company: 0, person: 0, deal: 0, case: 0, notes: 0, emails: 0, tasks: 0 }
  const tags = new Map<string, number>()
  for (const c of index.contacts) {
    counts[c.kind]++
    counts.notes += c.counts.notes
    counts.emails += c.counts.emails
    counts.tasks += c.counts.tasks
    for (const t of c.tags) tags.set(t, (tags.get(t) ?? 0) + 1)
  }
  return {
    imported: true,
    importedAt: index.importedAt,
    source: index.source,
    skipped: index.skipped,
    counts,
    tags: [...tags].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
  }
}
