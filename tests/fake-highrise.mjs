// Nagebootste Highrise-API voor de end-to-end-test van "Highrise live". Draait alleen op 127.0.0.1.
// Geeft XML zoals de echte API (zie docs/highrise-api) en onthoudt welke aanvragen er kwamen (zonder de token).
import http from 'node:http'

export const TEST_TOKEN = 'test-highrise-token'

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const el = (name, value) => (value === undefined || value === null || value === '' ? '' : `<${name}>${esc(value)}</${name}>`)
const p2 = (n) => String(n).padStart(2, '0')
const stamp = (iso) => {
  const d = new Date(iso)
  return `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}`
}
/** Nu, zoals Highrise tijden schrijft */
export const nowIso = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z')

function personXml(p) {
  const email = p.email ? `<email-addresses><email-address><address>${esc(p.email)}</address><location>Work</location></email-address></email-addresses>` : ''
  return `<person>${el('id', p.id)}${el('first-name', p.first)}${el('last-name', p.last)}${el('title', p.title)}${el('company-id', p.companyId)}${el('company-name', p.companyName)}<created-at type="datetime">${p.updated}</created-at><updated-at type="datetime">${p.updated}</updated-at><author-id type="integer">1</author-id><contact-data>${email}</contact-data><tags type="array">${(p.tags ?? []).map((t) => `<tag><name>${esc(t)}</name></tag>`).join('')}</tags></person>`
}

function companyXml(c) {
  return `<company>${el('id', c.id)}${el('name', c.name)}<created-at type="datetime">${c.updated}</created-at><updated-at type="datetime">${c.updated}</updated-at><contact-data></contact-data><tags type="array"></tags></company>`
}

let baseUrl = ''
function recXml(r, tag = 'recording') {
  const files = (r.attachments ?? []).map((a) => `<attachment><id type="integer">${a.id}</id><url>${baseUrl}/files/${a.id}</url><name>${esc(a.name)}</name><size type="integer">${Buffer.byteLength(a.data)}</size></attachment>`).join('')
  return `<${tag} type="${r.type}">${el('id', r.id)}${el('title', r.title)}${el('body', r.body)}${el('author-id', r.author)}${el('subject-id', r.subjectId)}${el('subject-type', r.subjectType)}${el('subject-name', r.subjectName)}${el('parent-id', r.parentId)}<visible-to>Everyone</visible-to><created-at type="datetime">${r.created}</created-at><updated-at type="datetime">${r.updated}</updated-at>${files ? `<attachments>${files}</attachments>` : ''}</${tag}>`
}

export async function startFakeHighrise() {
  const data = {
    users: [
      { id: 1, name: 'Jim Luca Widdershoven' },
      { id: 2, name: 'Karin Verbaandert' }
    ],
    people: [],
    companies: [],
    recordings: [],
    deletions: []
  }
  const requests = []
  let reject = false

  const page = (list, q, size, at) =>
    list
      .filter((x) => stamp(at(x)) >= (q.get('since') ?? '00000000000000'))
      .sort((a, b) => at(a).localeCompare(at(b)))
      .slice(Number(q.get('n') ?? 0), Number(q.get('n') ?? 0) + size)

  const respond = (path, q) => {
    if (path === '/users.xml') return `<users type="array">${data.users.map((u) => `<user>${el('id', u.id)}${el('name', u.name)}</user>`).join('')}</users>`
    if (path === '/people.xml') return `<people type="array">${page(data.people, q, 500, (p) => p.updated).map(personXml).join('')}</people>`
    if (path === '/companies.xml') return `<companies type="array">${page(data.companies, q, 500, (c) => c.updated).map(companyXml).join('')}</companies>`
    if (path === '/deals.xml') return '<deals type="array"></deals>'
    if (path === '/recordings.xml') return `<recordings type="array">${page(data.recordings, q, 25, (r) => r.updated).map((r) => recXml(r)).join('')}</recordings>`
    if (path === '/deletions.xml')
      return `<deletions type="array">${page(data.deletions, q, 500, (d) => d.at)
        .map((d) => `<deletion type="${d.type}"><id type="integer">${d.id}</id><deleted-at type="datetime">${d.at}</deleted-at></deletion>`)
        .join('')}</deletions>`
    // E-mails en notities van één contact (voor het tabblad Bestanden)
    let m = /^\/(people|companies)\/(\d+)\/(emails|notes)\.xml$/.exec(path)
    if (m) {
      const type = m[3] === 'emails' ? 'Email' : 'Note'
      const list = data.recordings.filter((r) => r.type === type && r.subjectId === Number(m[2])).slice(Number(q.get('n') ?? 0), Number(q.get('n') ?? 0) + 25)
      return `<${m[3]} type="array">${list.map((r) => recXml(r, type === 'Email' ? 'email' : 'note')).join('')}</${m[3]}>`
    }
    m = /^\/(notes|emails)\/(\d+)\.xml$/.exec(path)
    if (m) {
      const r = data.recordings.find((x) => x.id === Number(m[2]) && x.type === (m[1] === 'notes' ? 'Note' : 'Email'))
      return r ? recXml(r, m[1] === 'notes' ? 'note' : 'email') : null
    }
    m = /^\/people\/(\d+)\.xml$/.exec(path)
    if (m) {
      const p = data.people.find((x) => x.id === Number(m[1]))
      return p ? personXml(p) : null
    }
    m = /^\/companies\/(\d+)\.xml$/.exec(path)
    if (m) {
      const c = data.companies.find((x) => x.id === Number(m[1]))
      return c ? companyXml(c) : null
    }
    return null
  }

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1')
    const auth = req.headers.authorization ?? ''
    const good = auth === `Basic ${Buffer.from(`${TEST_TOKEN}:X`).toString('base64')}`
    requests.push({ path: u.pathname, query: u.search, auth: good, agent: req.headers['user-agent'] ?? '' })
    const send = (status, body, type = 'application/xml; charset=utf-8') => {
      res.writeHead(status, { 'content-type': type })
      res.end(body)
    }
    if (reject || !good) return send(401, 'HTTP Basic: Access denied.\n', 'text/plain')
    const file = /^\/files\/(\d+)$/.exec(u.pathname)
    if (file) {
      const a = data.recordings.flatMap((r) => r.attachments ?? []).find((x) => x.id === Number(file[1]))
      return a ? send(200, a.data, 'application/octet-stream') : send(404, '')
    }
    const body = respond(u.pathname, u.searchParams)
    if (body === null) return send(404, '')
    send(200, `<?xml version="1.0" encoding="UTF-8"?>\n${body}`)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}`
  baseUrl = url
  let nextId = 9000

  return {
    url,
    data,
    requests,
    setReject: (v) => void (reject = v),
    /** Een e-mail (met bijlagen) bij een contact, zoals via de dropbox in Highrise kwam */
    addEmail(subjectId, subjectName, title, attachments = []) {
      const t = nowIso()
      const r = { type: 'Email', id: ++nextId, title, body: '', author: 1, subjectType: 'Party', subjectId, subjectName, created: t, updated: t, attachments: attachments.map((a) => ({ ...a, id: ++nextId })) }
      data.recordings.push(r)
      return r.id
    },
    addNote(subjectId, subjectName, body, author = 1) {
      const t = nowIso()
      const r = { type: 'Note', id: ++nextId, body, author, subjectType: 'Party', subjectId, subjectName, created: t, updated: t }
      data.recordings.push(r)
      return r.id
    },
    addPerson(p) {
      data.people.push({ ...p, updated: nowIso() })
    },
    remove(type, id) {
      data.deletions.push({ type, id, at: nowIso() })
      data.recordings = data.recordings.filter((r) => !(r.id === id && r.type === type))
      data.people = data.people.filter((p) => !(p.id === id && type === 'Person'))
    },
    close: () => new Promise((r) => server.close(r))
  }
}
