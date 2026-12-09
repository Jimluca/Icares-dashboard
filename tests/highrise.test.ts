import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import PizZip from 'pizzip'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hrDate } from '../src/shared/highrise'
import { cleanBody, contactsFromCsv, fixPsychYaml, linkCompanies, parseCsv, parseTxt, parseTxtAddress, formatAddress, uniqueParts } from '../src/main/highrise/parse'
import { aesCipher, importExport, LATEST_TEXT, pack, statusOf, Store, unpack, type KeyProtector } from '../src/main/highrise/store'
import { BODY_PREVIEW, HrIndex } from '../src/main/highrise/search'
import { exportIn, findExport, isHighriseCsv, newestOf, sourceKey } from '../src/main/highrise/source'
import { LONG_EMAIL_END, NOTE_WORD, writeHighriseExport } from './helpers/highrise-export'

const plainKeys: KeyProtector = { protect: (k) => Buffer.from(k), unprotect: (d) => Buffer.from(d) }

let tmp: string
const opened: Store[] = []
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'highrise-'))
})
afterEach(() => {
  for (const s of opened.splice(0)) s.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('CSV', () => {
  it('leest aanhalingstekens, komma\'s en regeleinden binnen een veld', () => {
    const rows = parseCsv('\ufeffa,b,c\r\n1,"x, ""y""\r\nz",\r\n2,,"laatste"')
    expect(rows).toEqual([
      ['a', 'b', 'c'],
      ['1', 'x, "y"\r\nz', ''],
      ['2', '', 'laatste']
    ])
  })

  it('maakt contacten met nette labels en eigen velden op volgorde', () => {
    const csv = parseCsv(fs.readFileSync(writeHighriseExport(tmp).csv, 'utf8'))
    const contacts = contactsFromCsv(csv)
    expect(contacts).toHaveLength(5)
    const summa = contacts.find((c) => c.id === '1001')!
    expect(summa.kind).toBe('company')
    expect(summa.tags).toEqual(['IP', 'NL', 'VO'])
    expect(summa.city).toBe('Eindhoven') // "Eindhoven, Eindhoven" uit de cel met twee adressen
    expect(summa.details.map((f) => f.label)).toEqual(['Organisation type', 'License month', 'KvK'])
    expect(summa.contact.find((f) => f.label === 'Website (werk)')).toMatchObject({ link: true })
    expect(summa.created).toBe('2013-04-10T14:07')
    const imke = contacts.find((c) => c.id === '1002')!
    expect(imke).toMatchObject({ kind: 'person', title: 'Decaan', companyName: 'Summa College' })
    expect(() => contactsFromCsv([['Naam', 'Iets']])).toThrow(/Highrise ID/)
  })

  it('koppelt personen aan hun organisatie en bewaart organisatiegegevens alleen als die organisatie ontbreekt', () => {
    const contacts = contactsFromCsv(parseCsv(fs.readFileSync(writeHighriseExport(tmp).csv, 'utf8')))
    linkCompanies(contacts, new Map())
    const imke = contacts.find((c) => c.id === '1002')!
    expect(imke.companyId).toBe('1001')
    expect(imke.contact.some((f) => f.label.includes('organisatie'))).toBe(false)
    const jan = contacts.find((c) => c.id === '1003')!
    expect(jan.companyId).toBeUndefined()
    expect(jan.contact).toContainEqual({ label: 'Telefoon organisatie (werk)', value: '040-1234567' })
  })
})

describe('tekstbestanden uit de zip', () => {
  it('zet de inspringgetallen van Ruby om', () => {
    expect(fixPsychYaml('    Body: |6+\n- Background: |4-\n      - |10-\n    Body: |-\n')).toBe('    Body: |2+\n- Background: |2-\n      - |4-\n    Body: |2-\n')
  })

  it('leest een notitie met "|6+", een reactie en de organisatie apart van het contact', () => {
    const txt = fs.readFileSync(path.join(import.meta.dirname, 'helpers', 'highrise-export.ts'), 'utf8')
    expect(txt).toContain('|6+') // de test gebruikt echt de lastige vorm
    const zipDir = writeHighriseExport(tmp)
    const zip = new PizZip(fs.readFileSync(zipDir.zip))
    const imke = parseTxt(zip.file('contacts/Imke van Gerven.txt')!.asText())
    expect(imke.id).toBe('1002') // niet het ID van de organisatie eronder
    expect(imke.name).toBe('Imke van Gerven')
    expect(imke).toMatchObject({ companyId: '1001', companyName: 'Summa College' })
    expect(imke.activity.map((a) => a.kind)).toEqual(['note', 'comment'])
    expect(imke.activity[0].body).toBe(`Gebeld over de ${NOTE_WORD}.\n  Ze komt erop terug.`)
    expect(imke.activity[0].written).toBe('2023-01-02T11:05')

    const sandra = parseTxt(zip.file('contacts/Sandra Sánchez López.txt')!.asText())
    expect(sandra.activity[0].body).toBe('2015') // blijft tekst, geen getal of datum
    expect(sandra.addresses.map(formatAddress)).toEqual(['Calle Mayor 1, 28013 Madrid, Spain'])

    const deal = parseTxt(zip.file('deals/Offerte IPO.txt')!.asText())
    expect(deal.activity[0].body).toBe('Deal {"Body"=>"lost"}')
    expect(() => parseTxt(zip.file('contacts/kapot.txt')!.asText())).toThrow()
  })

  it('adressen, datums en tekst', () => {
    expect(formatAddress(parseTxtAddress('Sterrenlaan 10, Eindhoven, , 5631 KA, Netherlands'))).toBe('Sterrenlaan 10, 5631 KA Eindhoven, Netherlands')
    expect(formatAddress(parseTxtAddress(', Hoorn, , , '))).toBe('Hoorn')
    expect(formatAddress(parseTxtAddress('Postbus 1, kamer 2, Utrecht, UT, 3500 AA, Netherlands'))).toBe('Postbus 1, kamer 2, 3500 AA Utrecht, UT, Netherlands')
    expect(uniqueParts('Eindhoven, EINDHOVEN, Veldhoven')).toBe('Eindhoven, Veldhoven')
    expect(hrDate('August 30, 2020 18:02')).toBe('2020-08-30T18:02')
    expect(hrDate('2013-04-10 14:07:33')).toBe('2013-04-10T14:07')
    expect(hrDate('onbekend')).toBe('onbekend')
    expect(cleanBody('a   \n \n\n\n\nb\r\nc ')).toBe('a\n\nb\nc')
  })
})

describe('versleuteling', () => {
  it('pakt in en uit, en merkt geknoei op', () => {
    const c = aesCipher(Buffer.alloc(32, 7))
    const sealed = pack(c, { a: 'geheim' })
    expect(sealed.includes(Buffer.from('geheim'))).toBe(false)
    expect(unpack(c, sealed)).toEqual({ a: 'geheim' })
    sealed[sealed.length - 1] ^= 1
    expect(() => unpack(c, sealed)).toThrow()
    expect(() => unpack(aesCipher(Buffer.alloc(32, 8)), pack(c, 1))).toThrow()
  })
})

describe('importeren en zoeken', () => {
  const load = async (): Promise<{ store: Store; index: HrIndex; dir: string }> => {
    const src = writeHighriseExport(path.join(tmp, 'export'))
    const dir = path.join(tmp, 'data')
    const stages: string[] = []
    await importExport({ ...src, dir, keys: plainKeys, onProgress: (p) => stages.push(p.stage) })
    expect(stages).toContain('Notities en e-mails lezen')
    expect(stages.at(-1)).toBe('Klaar')
    const store = Store.open(dir, plainKeys)
    opened.push(store)
    return { store, index: new HrIndex(store.index.contacts), dir }
  }

  it('telt alles en slaat niets leesbaar op', async () => {
    const { store, dir } = await load()
    const s = statusOf(store.index)
    expect(s.counts).toEqual({ company: 2, person: 3, deal: 1, case: 0, notes: 6, emails: 1, tasks: 1 })
    expect(s.skipped).toBe(1)
    expect(s.source).toEqual(['contacts.csv', 'highrise-export-test.zip'])
    expect(s.tags?.[0]).toEqual({ tag: 'IP', count: 2 })
    for (const f of fs.readdirSync(dir)) {
      const raw = fs.readFileSync(path.join(dir, f))
      for (const word of ['Summa', NOTE_WORD, 'imke@']) expect(raw.includes(Buffer.from(word)), `${f} bevat ${word}`).toBe(false)
    }
    expect(fs.existsSync(`${dir}.nieuw`)).toBe(false)
  })

  it('houdt de nieuwste notities en e-mails apart bij voor "Laatste activiteit" (zonder taken)', async () => {
    const { store } = await load()
    const latest = store.index.latest
    expect(store.index.version).toBe(2)
    expect(latest.length).toBeGreaterThan(3)
    expect(latest.some((a) => a.kind === 'task')).toBe(false)
    expect(latest.map((a) => a.written)).toEqual([...latest.map((a) => a.written)].sort().reverse())
    for (const a of latest) expect(store.index.contacts.some((c) => c.id === a.contactId)).toBe(true)
    const mail = latest.find((a) => a.kind === 'email')!
    expect(mail.contactId).toBe('1001')
    expect(mail.body.length).toBeLessThanOrEqual(LATEST_TEXT)
    expect(!!mail.truncated).toBe(mail.body.length === LATEST_TEXT)
  })

  it('neemt adressen apart over uit de zip en houdt de deal los van het contact met hetzelfde nummer', async () => {
    const { index } = await load()
    const summa = index.get('1001')!
    expect(summa.contact.filter((f) => f.label === 'Adres').map((f) => f.value)).toEqual(['Sterrenlaan 10, 5631 KA Eindhoven, Netherlands', 'Postbus 6101, 5600 HC Eindhoven, Netherlands'])
    expect(summa.contact.some((f) => f.label.startsWith('Adres ('))).toBe(false)
    expect(index.get('deal-1001')).toMatchObject({ kind: 'deal', name: 'Offerte IPO' })
    expect(index.get('1002')!.companyId).toBe('1001')
  })

  it('zoekt op naam, zonder accenten, op soort, tag en in notities', async () => {
    const { index, store } = await load()
    const q = { text: '', kind: 'all' as const, inNotes: false, sort: 'name' as const, limit: 50 }
    expect(index.search({ ...q, text: 'summa' }).items.map((i) => i.name)).toEqual(['Summa College', 'Imke van Gerven']) // naam eerst, dan "bij Summa"
    expect(index.search({ ...q, text: 'een & ander' }).items[0].name).toBe('Één & Ander B.V.')
    expect(index.search({ ...q, text: 'sanchez' }).total).toBe(1)
    expect(index.search({ ...q, kind: 'company' }).items.map((i) => i.name)).toEqual(['Één & Ander B.V.', 'Summa College'])
    expect(index.search({ ...q, tag: 'IP lead' }).items.map((i) => i.name)).toEqual(['Jan Jansen'])
    expect(index.search({ ...q, text: 'imke@summacollege' }).items.map((i) => i.name)).toEqual(['Imke van Gerven'])
    expect(index.search({ ...q, sort: 'updated', kind: 'person' }).items[0].name).toBe('Imke van Gerven')
    expect(index.search({ ...q, text: NOTE_WORD }).total).toBe(0)
    index.setNotes(store.searchText())
    const hit = index.search({ ...q, text: NOTE_WORD, inNotes: true })
    expect(hit.items.map((i) => i.name)).toEqual(['Imke van Gerven'])
    expect(hit.items[0].snippet).toContain(NOTE_WORD)
    expect(index.search({ ...q, text: 'offerte icares study', inNotes: true }).items.map((i) => i.name)).toContain('Summa College') // e-mailonderwerp
    expect(index.search({ ...q, limit: 2 })).toMatchObject({ total: 6 })
    expect(index.search({ ...q, limit: 2 }).items).toHaveLength(2)
  })

  it('toont bij een organisatie ook de personen en hun notities, nieuwste eerst, en lange teksten ingekort', async () => {
    const { index, store } = await load()
    const d = index.detail('1001', (id) => store.activity(id))
    expect(d.people.map((p) => p.name)).toEqual(['Imke van Gerven'])
    expect(d.activity.map((a) => `${a.kind}:${a.contactName}`)).toEqual([
      'comment:Imke van Gerven',
      'note:Imke van Gerven',
      'email:Summa College',
      'task:Summa College',
      'note:Summa College'
    ])
    const mail = d.activity.find((a) => a.kind === 'email')!
    expect(mail.truncated).toBe(true)
    expect(mail.body).toHaveLength(BODY_PREVIEW)
    expect(mail.body.startsWith('Beste Imke,\n\nRegel 1')).toBe(true)
    const full = store.activity('1001').find((a) => a.id === mail.id)!.body
    expect(full.endsWith(LONG_EMAIL_END)).toBe(true)
    store.close()

    const imke = index.detail('1002', (id) => store.activity(id))
    expect(imke.company?.name).toBe('Summa College')
    expect(imke.activity.every((a) => a.contactId === '1002')).toBe(true)
    expect(() => index.detail('bestaat-niet', () => [])).toThrow(/staat niet/)
  })

  it('opnieuw importeren vervangt de oude gegevens; een andere sleutel opent ze niet', async () => {
    const { dir, store: old } = await load()
    expect(old.activity('1001')).toHaveLength(3)
    old.close() // anders laat Windows de map niet vervangen
    const src = writeHighriseExport(path.join(tmp, 'export2'))
    await importExport({ csv: src.csv, dir, keys: plainKeys }) // nu zonder zip
    const store = Store.open(dir, plainKeys)
    expect(statusOf(store.index).counts?.notes).toBe(0)
    expect(store.index.source).toEqual(['contacts.csv'])
    const wrong: KeyProtector = { protect: (k) => k, unprotect: () => Buffer.alloc(32, 1) }
    expect(() => Store.open(dir, wrong)).toThrow()
    const broken: KeyProtector = { protect: (k) => k, unprotect: () => { throw new Error('dpapi') } }
    expect(() => Store.open(dir, broken)).toThrow(/andere Windows-gebruiker/)
  })

  it('weigert iets wat geen Highrise-export is', async () => {
    const csv = path.join(tmp, 'iets.csv')
    fs.writeFileSync(csv, 'Naam,Plaats\nPiet,Ede\n')
    await expect(importExport({ csv, dir: path.join(tmp, 'data'), keys: plainKeys })).rejects.toThrow(/Highrise ID/)
    expect(fs.existsSync(path.join(tmp, 'data'))).toBe(false)
  })
})

describe('de export zelf vinden', () => {
  const age = (file: string, daysAgo: number): void => {
    const t = new Date(Date.now() - daysAgo * 86_400_000)
    fs.utimesSync(file, t, t)
  }

  it('herkent een Highrise-CSV en niet die van Outlook', async () => {
    const { csv } = writeHighriseExport(path.join(tmp, 'export'))
    const outlook = path.join(tmp, 'contacts.csv')
    fs.writeFileSync(outlook, ['First Name,Last Name,E-mail Address', 'Jan,Jansen,jan@example.com', ''].join('\r\n'))
    expect(await isHighriseCsv(csv)).toBe(true)
    expect(await isHighriseCsv(outlook)).toBe(false)
    expect(await isHighriseCsv(path.join(tmp, 'bestaat-niet.csv'))).toBe(false)
    expect(await exportIn(tmp)).toBeNull()
  })

  it('vindt de export in een submap, en de nieuwste als er meer zijn', async () => {
    const root = path.join(tmp, '01 Marketing - Sales - Klanten')
    const oud = writeHighriseExport(path.join(root, 'Oud'))
    const nieuw = writeHighriseExport(path.join(root, 'Highrise'))
    for (const f of [oud.csv, oud.zip]) age(f, 30)
    // "contacts (1).csv" na een tweede download telt ook
    fs.renameSync(nieuw.csv, path.join(root, 'Highrise', 'contacts (1).csv'))
    fs.mkdirSync(path.join(root, 'Leeg'))
    const found = (await findExport([path.join(tmp, 'bestaat-niet'), root]))!
    expect(found.csv.path).toBe(path.join(root, 'Highrise', 'contacts (1).csv'))
    expect(found.zip?.path).toBe(nieuw.zip)
    expect(newestOf(found)).toBeGreaterThan(newestOf((await exportIn(path.join(root, 'Oud')))!))
    // dieper dan één laag submappen wordt niet gezocht
    expect(await findExport([tmp])).toBeNull()
  })

  it('dezelfde export op een andere plek heeft dezelfde sleutel; een nieuwere niet', async () => {
    const a = writeHighriseExport(path.join(tmp, 'a'))
    for (const f of [a.csv, a.zip]) age(f, 2)
    fs.cpSync(path.join(tmp, 'a'), path.join(tmp, 'b'), { recursive: true, preserveTimestamps: true })
    const one = (await exportIn(path.join(tmp, 'a')))!
    const two = (await exportIn(path.join(tmp, 'b')))!
    expect(sourceKey(two)).toBe(sourceKey(one))
    age(two.zip!.path, 0)
    expect(sourceKey((await exportIn(path.join(tmp, 'b')))!)).not.toBe(sourceKey(one))
  })

  it('zonder zip telt alleen contacts.csv', async () => {
    const { zip } = writeHighriseExport(tmp)
    fs.rmSync(zip)
    const found = (await exportIn(tmp))!
    expect(found.zip).toBeUndefined()
    expect(sourceKey(found)).toMatch(/\|-$/)
  })
})
