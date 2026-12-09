import { describe, expect, it } from 'vitest'
import type { HrContact } from '../src/shared/highrise'
import { accountUrl, HighriseApi, HighriseFout, HIGHRISE_URL, kiesHighriseSleutel } from '../src/main/highrise/api'
import {
  apiStamp,
  emptyState,
  mergeActivity,
  mergeContacts,
  mergeLatest,
  mergeSearchText,
  partyContact,
  recordingOf,
  startFromExport,
  stampDate,
  syncOnce,
  type LiveState,
  type SyncApi
} from '../src/main/highrise/live'
import type { StoredActivity } from '../src/main/highrise/parse'
import { parseXml, txt, type XmlNode } from '../src/main/highrise/xml'

describe('XML', () => {
  it('leest elementen, attributen, entiteiten, CDATA en nil', () => {
    const x = parseXml(`<?xml version="1.0" encoding="UTF-8"?>
<!-- commentaar -->
<person a="1 &amp; 2">
  <id type="integer">7</id>
  <name>Jan &amp; Piet &lt;BV&gt; &#233;&#x20AC;</name>
  <body><![CDATA[<b>vet</b> & zo]]></body>
  <company-id type="integer" nil="true"></company-id>
  <empty/>
</person>`)
    expect(x.name).toBe('person')
    expect(x.attrs.a).toBe('1 & 2')
    expect(txt(x, 'id')).toBe('7')
    expect(txt(x, 'name')).toBe('Jan & Piet <BV> é€')
    expect(txt(x, 'body')).toBe('<b>vet</b> & zo')
    expect(txt(x, 'company-id')).toBe('')
    expect(x.children.map((c) => c.name)).toEqual(['id', 'name', 'body', 'company-id', 'empty'])
  })

  it('is vergevingsgezind bij een sluittag die niet klopt (zoals in de documentatie)', () => {
    const x = parseXml('<note><collection-id type="integer">1</subject-id><body>Hoi</body></note>')
    expect(x.name).toBe('note')
    expect(txt(x, 'collection-id')).toBe('1')
  })

  it('een ">" in een attribuut breekt de tag niet af', () => {
    expect(parseXml('<a title="x > y"><b>1</b></a>').attrs.title).toBe('x > y')
  })
})

describe('sleutel en adres', () => {
  it('kiest de vermelding met Highrise (en bij voorkeur API) in de titel', () => {
    const k = kiesHighriseSleutel([
      { title: 'Highrise (inloggen)', password: 'wachtwoord', urls: [] },
      { title: 'Highrise API', password: ' token123 ', urls: [] },
      { title: 'WeFact API', password: 'x', urls: [] }
    ])
    expect(k).toEqual({ url: HIGHRISE_URL, token: 'token123', entry: 'Highrise API' })
    expect(kiesHighriseSleutel([{ title: 'Highrise API', password: '', urls: [] }])).toBeNull()
    // Het inlogwachtwoord van Highrise is geen API-sleutel
    expect(kiesHighriseSleutel([{ title: 'Highrise', password: 'mijn-wachtwoord', urls: [] }])).toBeNull()
    expect(kiesHighriseSleutel([{ title: 'Highrise token (Jim)', password: 't', urls: [] }])?.token).toBe('t')
  })

  it('gebruikt alleen een https-adres op highrisehq.com uit de kluis', () => {
    expect(accountUrl('icares.highrisehq.com/start')).toBe('https://icares.highrisehq.com')
    expect(accountUrl('https://Icares.HighriseHQ.com')).toBe('https://icares.highrisehq.com')
    expect(accountUrl('http://icares.highrisehq.com')).toBeNull()
    expect(accountUrl('https://highrisehq.com.example.org')).toBeNull()
    expect(accountUrl('https://evil.example/icares.highrisehq.com')).toBeNull()
    const k = kiesHighriseSleutel([{ title: 'Highrise API', password: 't', urls: ['https://evil.example', 'https://ander.highrisehq.com/'] }])
    expect(k?.url).toBe('https://ander.highrisehq.com')
  })
})

describe('API-client', () => {
  const xml = (body: string, status = 200, headers: Record<string, string> = {}): Response => new Response(body, { status, headers })

  it('stuurt de token als Basic-login, volgt geen omleidingen en wacht bij 503 zo lang als Highrise vraagt', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const waits: number[] = []
    const answers = [xml('', 503, { 'Retry-After': '3' }), xml('<people type="array"><person><id>1</id></person></people>')]
    const api = new HighriseApi(
      { url: 'https://icares.highrisehq.com', token: 'geheim' },
      {
        fetch: (async (url: string, init: RequestInit) => {
          calls.push({ url, init })
          return answers.shift()!
        }) as unknown as typeof fetch,
        wait: async (ms) => void waits.push(ms)
      }
    )
    const doc = await api.get('/people.xml', { since: '20260101000000' })
    expect(doc.children).toHaveLength(1)
    expect(calls[0].url).toBe('https://icares.highrisehq.com/people.xml?since=20260101000000')
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from('geheim:X').toString('base64')}`)
    expect(calls[0].init.redirect).toBe('manual')
    expect(waits).toEqual([3000])
  })

  it('geeft duidelijke fouten bij een geweigerde sleutel, een omleiding en HTML', async () => {
    const one = (r: Response): HighriseApi => new HighriseApi({ url: 'https://x.highrisehq.com', token: 't' }, { fetch: (async () => r) as unknown as typeof fetch, wait: async () => {} })
    await expect(one(xml('', 401)).get('/users.xml')).rejects.toThrow(/weigert de API-sleutel/)
    await expect(one(xml('', 302, { Location: 'https://elders' })).get('/users.xml')).rejects.toThrow(/ander adres/)
    await expect(one(xml('<!DOCTYPE html><html></html>')).get('/users.xml')).rejects.toThrow(/geen XML/)
    const e = await one(xml('', 404))
      .get('/notes/1.xml')
      .catch((x: unknown) => x)
    expect(e).toBeInstanceOf(HighriseFout)
    expect((e as HighriseFout).status).toBe(404)
  })

  it('houdt minstens een seconde tussen twee vragen naar /recordings.xml', async () => {
    const waits: number[] = []
    const api = new HighriseApi(
      { url: 'https://x.highrisehq.com', token: 't' },
      { fetch: (async () => xml('<recordings type="array"/>')) as unknown as typeof fetch, wait: async (ms) => void waits.push(ms) }
    )
    await api.get('/recordings.xml')
    await api.get('/recordings.xml')
    await api.get('/people.xml')
    expect(waits).toHaveLength(1)
    expect(waits[0]).toBeGreaterThan(900)
  })

  it('stopt als het dashboard vergrendeld wordt', async () => {
    const api = new HighriseApi({ url: 'https://x.highrisehq.com', token: 't' }, { fetch: (async () => xml('<a/>')) as unknown as typeof fetch, cancelled: () => true })
    await expect(api.get('/users.xml')).rejects.toThrow(/gestopt/)
  })
})

// ---------- een nagebootste Highrise in het geheugen ----------

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const el = (name: string, value: string | number | undefined): string => (value === undefined || value === '' ? '' : `<${name}>${esc(String(value))}</${name}>`)

interface FakePerson {
  id: number
  first: string
  last: string
  title?: string
  companyId?: number
  companyName?: string
  email?: string
  city?: string
  updated: string
  custom?: [string, string][]
  tags?: string[]
}
interface FakeRec {
  type: 'Note' | 'Email' | 'Comment'
  id: number
  body: string
  title?: string
  author: number
  subjectType?: 'Party' | 'Deal' | 'Kase'
  subjectId?: number
  subjectName?: string
  parentId?: number
  created: string
  updated: string
}

class FakeHighrise implements SyncApi {
  users = [
    { id: 1, name: 'Jim Luca Widdershoven' },
    { id: 2, name: 'Karin Verbaandert' }
  ]
  people: FakePerson[] = []
  companies: { id: number; name: string; updated: string }[] = []
  recordings: FakeRec[] = []
  deletions: { type: string; id: number; at: string }[] = []
  calls: string[] = []

  personXml(p: FakePerson): string {
    return `<person>${el('id', p.id)}${el('first-name', p.first)}${el('last-name', p.last)}${el('title', p.title)}${el('company-id', p.companyId)}${el('company-name', p.companyName)}<created-at>${p.updated}</created-at><updated-at>${p.updated}</updated-at><author-id>1</author-id><contact-data>${p.email ? `<email-addresses><email-address><address>${esc(p.email)}</address><location>Work</location></email-address></email-addresses>` : ''}${p.city ? `<addresses><address><street>Straat 1</street><city>${esc(p.city)}</city><zip>1234 AB</zip><state></state><country>Netherlands</country><location>Work</location></address></addresses>` : ''}</contact-data>${p.custom ? `<subject_datas type="array">${p.custom.map(([l, v]) => `<subject_data><value>${esc(v)}</value><subject_field_label>${esc(l)}</subject_field_label></subject_data>`).join('')}</subject_datas>` : ''}<tags type="array">${(p.tags ?? []).map((t) => `<tag><name>${esc(t)}</name></tag>`).join('')}</tags></person>`
  }

  recXml(r: FakeRec, tag = 'recording'): string {
    return `<${tag} type="${r.type}">${el('id', r.id)}${el('title', r.title)}${el('body', r.body)}${el('author-id', r.author)}${el('subject-id', r.subjectId)}${el('subject-type', r.subjectType)}${el('subject-name', r.subjectName)}${el('parent-id', r.parentId)}<created-at>${r.created}</created-at><updated-at>${r.updated}</updated-at></${tag}>`
  }

  page<T extends { updated?: string; at?: string }>(list: T[], q: Record<string, string | number>, size: number, stamp: (t: T) => string): T[] {
    const since = String(q.since ?? '00000000000000')
    return list
      .filter((x) => apiStamp(new Date(stamp(x))) >= since)
      .sort((a, b) => stamp(a).localeCompare(stamp(b)))
      .slice(Number(q.n ?? 0), Number(q.n ?? 0) + size)
  }

  async get(path: string, q: Record<string, string | number> = {}): Promise<XmlNode> {
    this.calls.push(`${path}${q.since ? `?since=${q.since}` : ''}${q.n ? `&n=${q.n}` : ''}`)
    const body = this.respond(path, q)
    if (body === null) throw new HighriseFout('Niet gevonden in Highrise.', 404)
    return parseXml(body)
  }

  respond(path: string, q: Record<string, string | number>): string | null {
    if (path === '/users.xml') return `<users type="array">${this.users.map((u) => `<user>${el('id', u.id)}${el('name', u.name)}</user>`).join('')}</users>`
    if (path === '/people.xml') return `<people type="array">${this.page(this.people, q, 500, (p) => p.updated).map((p) => this.personXml(p)).join('')}</people>`
    if (path === '/companies.xml')
      return `<companies type="array">${this.page(this.companies, q, 500, (c) => c.updated)
        .map((c) => `<company>${el('id', c.id)}${el('name', c.name)}<updated-at>${c.updated}</updated-at><contact-data/></company>`)
        .join('')}</companies>`
    if (path === '/deals.xml') return null // deals staan uit in dit account
    if (path === '/recordings.xml') return `<recordings type="array">${this.page(this.recordings, q, 25, (r) => r.updated).map((r) => this.recXml(r)).join('')}</recordings>`
    if (path === '/deletions.xml')
      return `<deletions type="array">${this.page(this.deletions, q, 500, (d) => d.at)
        .map((d) => `<deletion type="${d.type}">${el('id', d.id)}<deleted-at>${d.at}</deleted-at></deletion>`)
        .join('')}</deletions>`
    let m = /^\/(notes|emails)\/(\d+)\.xml$/.exec(path)
    if (m) {
      const r = this.recordings.find((x) => x.id === Number(m![2]) && x.type === (m![1] === 'notes' ? 'Note' : 'Email'))
      return r ? this.recXml(r, m[1] === 'notes' ? 'note' : 'email') : null
    }
    m = /^\/people\/(\d+)\.xml$/.exec(path)
    if (m) {
      const p = this.people.find((x) => x.id === Number(m![1]))
      return p ? this.personXml(p) : null
    }
    m = /^\/companies\/(\d+)\.xml$/.exec(path)
    if (m) return m[1] === '4242' ? `<company><id>4242</id><name>Verborgen B.V.</name><updated-at>2020-01-01T00:00:00Z</updated-at></company>` : null
    return null
  }
}

const T = (min: number): string => new Date(Date.UTC(2026, 11, 9, 9, min, 0)).toISOString().replace('.000Z', 'Z')

/** Een kleine export: Summa College (1001) met notitie 5001, Imke (1002) bij Summa. */
function base(): { contacts: HrContact[]; activity: Record<string, StoredActivity[]> } {
  const c = (id: string, kind: HrContact['kind'], name: string, extra: Partial<HrContact> = {}): HrContact => ({
    id,
    kind,
    name,
    tags: [],
    contact: [],
    details: [],
    counts: { notes: 0, emails: 0, tasks: 0 },
    ...extra
  })
  return {
    contacts: [
      c('1001', 'company', 'Summa College', { counts: { notes: 1, emails: 0, tasks: 0 }, updated: '2026-12-01T10:00' }),
      c('1002', 'person', 'Imke van Gerven', { companyId: '1001', companyName: 'Summa College', details: [{ label: 'Datums', value: 'Verjaardag: 1 mei' }] })
    ],
    activity: {
      '1001': [{ id: '5001', kind: 'note', author: 'Karin V.', written: '2026-12-01T10:00', about: 'Summa College', body: 'Licentie verlengd' }]
    }
  }
}

function harness(fake: FakeHighrise, st?: LiveState) {
  const b = base()
  const state = st ?? emptyState('export-1', '20261201000000', 'https://icares.highrisehq.com')
  const ids = new Set(b.contacts.map((c) => c.id))
  let changed = 0
  let saved = 0
  const deleted = (): Set<string> => new Set(state.deletedActivity)
  const activityOf = (id: string): StoredActivity[] => mergeActivity(b.activity[id] ?? [], id, state, deleted())
  return {
    state,
    get changed() {
      return changed
    },
    get saved() {
      return saved
    },
    run: () => syncOnce({ api: fake, state, inBase: (id) => ids.has(id), save: () => void saved++, changed: () => void changed++, now: () => new Date('2026-12-09T10:00:00Z') }),
    contacts: () => mergeContacts(b.contacts, state, activityOf),
    activityOf,
    latest: () =>
      mergeLatest(
        Object.entries(b.activity).flatMap(([cid, l]) => l.map((a) => ({ ...a, contactId: cid }))),
        state,
        deleted()
      )
  }
}

describe('bijwerken via de API', () => {
  it('haalt nieuwe en gewijzigde contacten, notities, e-mails en reacties op', async () => {
    const fake = new FakeHighrise()
    fake.people.push({ id: 1002, first: 'Imke', last: 'van Gerven', title: 'Teamleider', companyId: 1001, companyName: 'Summa College', email: 'imke@summa.example', updated: T(1), custom: [['2. Department', 'Loopbaan'], ['1. Gender', 'F']], tags: ['IP'] })
    fake.people.push({ id: 2001, first: 'Nieuwe', last: 'Collega', companyId: 1001, companyName: 'Summa College', city: 'Eindhoven', updated: T(2) })
    fake.recordings.push({ type: 'Note', id: 9001, body: 'Gebeld over de verlenging', author: 1, subjectType: 'Party', subjectId: 1001, subjectName: 'Summa College', created: T(3), updated: T(3) })
    fake.recordings.push({ type: 'Email', id: 9002, title: 'Offerte 2027', body: 'Zie bijlage', author: 2, subjectType: 'Party', subjectId: 2001, subjectName: 'Nieuwe Collega', created: T(4), updated: T(4) })
    // Reactie op een oude notitie uit de export (niet gewijzigd): het dashboard zoekt op bij welk contact die hoort
    fake.recordings.push({ type: 'Note', id: 5001, body: 'Licentie verlengd', author: 2, subjectType: 'Party', subjectId: 1001, subjectName: 'Summa College', created: '2026-11-01T09:00:00Z', updated: '2026-11-01T09:00:00Z' })
    fake.recordings.push({ type: 'Comment', id: 9003, body: 'Prima!', author: 1, parentId: 5001, created: T(5), updated: T(5) })
    const h = harness(fake)
    const r = await h.run()
    expect(r).toEqual({ contacts: 2, activity: 3, deleted: 0 })
    expect(fake.calls).toContain('/notes/5001.xml')

    const imke = h.state.contacts['1002']
    expect(imke).toMatchObject({ kind: 'person', name: 'Imke van Gerven', title: 'Teamleider', companyId: '1001', tags: ['IP'], addedBy: 'Jim Luca Widdershoven' })
    expect(imke.contact).toEqual([{ label: 'E-mail (werk)', value: 'imke@summa.example' }])
    // Eigen velden in dezelfde volgorde en zonder nummer, zoals uit de export
    expect(imke.details).toEqual([
      { label: 'Gender', value: 'F' },
      { label: 'Department', value: 'Loopbaan' }
    ])
    expect(h.state.contacts['2001']).toMatchObject({ name: 'Nieuwe Collega', city: 'Eindhoven', country: 'Netherlands' })
    expect(h.state.contacts['2001'].contact[0]).toEqual({ label: 'Adres (werk)', value: 'Straat 1, 1234 AB Eindhoven, Netherlands' })

    const summa = h.activityOf('1001')
    expect(summa.map((a) => `${a.kind}:${a.id}`).sort()).toEqual(['comment:9003', 'note:5001', 'note:9001'])
    expect(summa.find((a) => a.id === '9001')).toMatchObject({ author: 'Jim Luca Widdershoven', about: 'Summa College', body: 'Gebeld over de verlenging' })
    expect(summa.find((a) => a.id === '9003')).toMatchObject({ kind: 'comment', body: 'Prima!' })
    expect(h.activityOf('2001')[0]).toMatchObject({ kind: 'email', subject: 'Offerte 2027' })

    const contacts = h.contacts()
    expect(contacts.map((c) => c.id).sort()).toEqual(['1001', '1002', '2001'])
    // "Datums" uit de export blijft staan; tellingen kloppen met export + API
    expect(contacts.find((c) => c.id === '1002')!.details.at(-1)).toEqual({ label: 'Datums', value: 'Verjaardag: 1 mei' })
    expect(contacts.find((c) => c.id === '1001')!.counts).toEqual({ notes: 3, emails: 0, tasks: 0 })
    expect(contacts.find((c) => c.id === '2001')!.counts).toEqual({ notes: 0, emails: 1, tasks: 0 })
    expect(h.latest()[0]).toMatchObject({ id: '9003', contactId: '1001' })

    // Tijdstempels schoven op tot (een seconde voor) het nieuwste
    expect(h.state.cursors.people).toBe(apiStamp(new Date(new Date(T(2)).getTime() - 1000)))
    expect(h.state.cursors.recordings).toBe(apiStamp(new Date(new Date(T(5)).getTime() - 1000)))
    expect(h.state.lastSync).toBe('2026-12-09T10:00:00.000Z')
    expect(h.state.lastChange).toBe('2026-12-09T10:00:00.000Z')
    expect(h.changed).toBeGreaterThan(0)
  })

  it('een in Highrise aangepaste notitie uit de export vervangt die (niet dubbel)', async () => {
    const fake = new FakeHighrise()
    fake.recordings.push({ type: 'Note', id: 5001, body: 'Licentie verlengd tot 2028', author: 2, subjectType: 'Party', subjectId: 1001, subjectName: 'Summa College', created: '2026-11-01T09:00:00Z', updated: T(6) })
    const h = harness(fake)
    await h.run()
    const summa = h.activityOf('1001')
    expect(summa).toHaveLength(1)
    expect(summa[0]).toMatchObject({ id: '5001', body: 'Licentie verlengd tot 2028', author: 'Karin Verbaandert' })
    expect(h.latest().filter((a) => a.id === '5001')).toHaveLength(1)
  })

  it('een tweede ronde zonder wijzigingen verandert niets', async () => {
    const fake = new FakeHighrise()
    fake.people.push({ id: 2001, first: 'Nieuwe', last: 'Collega', updated: T(2) })
    fake.recordings.push({ type: 'Note', id: 9001, body: 'Hoi', author: 1, subjectType: 'Party', subjectId: 1001, created: T(3), updated: T(3) })
    const h = harness(fake)
    await h.run()
    const before = JSON.stringify(h.state)
    const changed = h.changed
    const r = await h.run()
    expect(r).toEqual({ contacts: 0, activity: 0, deleted: 0 })
    expect(h.changed).toBe(changed)
    expect(JSON.stringify({ ...h.state, lastSync: '' })).toBe(JSON.stringify({ ...JSON.parse(before), lastSync: '' }))
  })

  it('verwerkt verwijderingen: uit de export en uit wat eerder via de API kwam', async () => {
    const fake = new FakeHighrise()
    fake.recordings.push({ type: 'Note', id: 9001, body: 'Komt en gaat', author: 1, subjectType: 'Party', subjectId: 1001, created: T(3), updated: T(3) })
    fake.people.push({ id: 2001, first: 'Nieuwe', last: 'Collega', updated: T(2) })
    const h = harness(fake)
    await h.run()
    expect(h.activityOf('1001')).toHaveLength(2)
    fake.deletions.push({ type: 'Note', id: 5001, at: T(10) }, { type: 'Note', id: 9001, at: T(11) }, { type: 'Person', id: 1002, at: T(12) }, { type: 'Person', id: 2001, at: T(13) })
    const r = await h.run()
    expect(r.deleted).toBe(4)
    expect(h.activityOf('1001')).toEqual([])
    expect(h.contacts().map((c) => c.id)).toEqual(['1001'])
    expect(h.latest()).toEqual([])
    expect(h.state.contacts['2001']).toBeUndefined()
    // Een verwijderd contact komt niet terug als het later nog eens langskomt
    fake.people.find((p) => p.id === 2001)!.updated = T(20)
    await h.run()
    expect(h.state.contacts['2001']).toBeUndefined()
  })

  it('bladert door lange lijsten (25 notities per keer) zonder iets over te slaan, ook bij gelijke tijden', async () => {
    const fake = new FakeHighrise()
    for (let i = 0; i < 60; i++)
      fake.recordings.push({ type: 'Note', id: 10_000 + i, body: `Notitie ${i}`, author: 1, subjectType: 'Party', subjectId: 1001, created: T(30), updated: T(i < 40 ? 30 : 31) })
    const h = harness(fake)
    const r = await h.run()
    expect(r.activity).toBe(60)
    expect(new Set(h.activityOf('1001').map((a) => a.id)).size).toBe(61)
    expect(fake.calls.filter((c) => c.startsWith('/recordings.xml')).length).toBeGreaterThan(2)
  })

  it('haalt een contact op dat niet in de export staat (en slaat onbekende over)', async () => {
    const fake = new FakeHighrise()
    fake.recordings.push({ type: 'Note', id: 9100, body: 'Over een verborgen organisatie', author: 1, subjectType: 'Party', subjectId: 4242, created: T(3), updated: T(3) })
    fake.recordings.push({ type: 'Note', id: 9101, body: 'Over iets dat er niet meer is', author: 1, subjectType: 'Party', subjectId: 7777, created: T(4), updated: T(4) })
    const h = harness(fake)
    await h.run()
    expect(fake.calls).toEqual(expect.arrayContaining(['/people/4242.xml', '/companies/4242.xml']))
    expect(h.state.contacts['4242']).toMatchObject({ kind: 'company', name: 'Verborgen B.V.' })
    expect(h.contacts().find((c) => c.id === '4242')!.counts.notes).toBe(1)
    // Highrise kent 7777 niet (meer): die notitie komt nergens
    expect(h.state.activity['7777']).toBeUndefined()
    expect(h.latest().map((a) => a.id)).toEqual(['9100', '5001'])
  })

  it('een geweigerde sleutel stopt de ronde met een duidelijke melding', async () => {
    const api: SyncApi = {
      get: async () => {
        throw new HighriseFout('Highrise weigert de API-sleutel uit de kluis.', 401)
      }
    }
    const st = emptyState('export-1', '20261201000000')
    await expect(syncOnce({ api, state: st, inBase: () => false, save: () => {}, changed: () => {} })).rejects.toThrow(/weigert/)
    expect(st.lastSync).toBeUndefined()
  })
})

describe('samenvoegen en tijd', () => {
  it('begint twee dagen voor het nieuwste moment in de export', () => {
    const s = startFromExport([{ updated: '2024-02-02T12:00' }, { updated: 'onbekend' }], [{ written: '2023-01-01T00:00' }], '2026-12-09T08:00:00Z')
    const d = stampDate(s)
    expect(new Date('2024-02-02T12:00').getTime() - d.getTime()).toBe(2 * 86_400_000)
    expect(startFromExport([], [], '2026-12-09T08:00:00Z')).toBe('20261207080000')
  })

  it('een notitie die naar een ander contact verplaatst is, staat alleen nog daar', () => {
    const st = emptyState('b', '20260101000000')
    const moved: StoredActivity = { id: '5001', kind: 'note', author: '', written: '2026-12-09T10:00', about: '', body: 'x' }
    st.activity['1002'] = [moved]
    st.owner['5001'] = '1002'
    const fromExport = [{ ...moved, body: 'oud' }]
    expect(mergeActivity(fromExport, '1001', st, new Set())).toEqual([])
    expect(mergeActivity([], '1002', st, new Set())).toEqual([moved])
  })

  it('zoekt in notities die via de API binnenkwamen', () => {
    const st = emptyState('b', '20260101000000')
    st.activity['1001'] = [{ id: '9', kind: 'note', author: '', written: '2026-12-09T10:00', about: '', body: 'arbeidsmarktscan besproken' }]
    st.deletedContacts.push('1002')
    const text = mergeSearchText({ '1001': 'oud', '1002': 'weg' }, st, (id) => st.activity[id] ?? [])
    expect(text['1001']).toContain('arbeidsmarktscan')
    expect(text['1002']).toBeUndefined()
  })

  it('leest een losse notitie, e-mail en reactie', () => {
    const users = { '1': 'Jim' }
    const n = recordingOf(parseXml('<note><id>3</id><body>Hoi</body><author-id>1</author-id><subject-id>9</subject-id><subject-type>Deal</subject-type><created-at>2026-12-09T09:00:00Z</created-at><attachments><attachment><name>a.pdf</name></attachment></attachments></note>'), users)
    expect(n).toMatchObject({ contactId: 'deal-9', a: { kind: 'note', author: 'Jim', body: 'Hoi\n\nBijlage: a.pdf' } })
    expect(recordingOf(parseXml('<recording type="Comment"><id>4</id><parent-id>3</parent-id><body>Ja</body></recording>'), users)).toMatchObject({ parentId: '3', a: { kind: 'comment' } })
    expect(recordingOf(parseXml('<recording type="TaskRecording"><id>5</id></recording>'), users)).toBeNull()
  })

  it('leest een persoon met adres, telefoon, website en LinkedIn', () => {
    const p = partyContact(
      parseXml(
        '<person><id>1</id><first-name>Jan</first-name><last-name>Jansen</last-name><linkedin-url>https://linkedin.example/jan</linkedin-url><contact-data><phone-numbers><phone-number><number>040-123</number><location>Mobile</location></phone-number></phone-numbers><web-addresses><web-address><url>https://jan.example</url><location>Work</location></web-address></web-addresses></contact-data></person>'
      ),
      {}
    )
    expect(p.contact).toEqual([
      { label: 'Telefoon (mobiel)', value: '040-123' },
      { label: 'Website (werk)', value: 'https://jan.example', link: true },
      { label: 'LinkedIn', value: 'https://linkedin.example/jan', link: true }
    ])
  })
})

// Zorgt dat txt() ook werkt op een element zonder kinderen
it('txt van het element zelf', () => {
  const x: XmlNode = parseXml('<a> b </a>')
  expect(txt(x)).toBe('b')
})
