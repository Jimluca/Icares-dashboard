// Nagebootste Microsoft Graph voor de end-to-end-test: vaste antwoorden, geen echte tenant of bestanden.
import http from 'node:http'

const SITE = 'https://icarestest.sharepoint.com/sites'
const drives = {
  'b!company': { site: 'Company', name: 'Documenten', access: true },
  'b!mt': { site: 'MT', name: 'Documents', access: true },
  'b!personeel': { site: 'Personeel', name: 'Documents', access: false } // gevonden, maar deze medewerker mag er niet in
}
const now = Date.now()
const ago = (h) => new Date(now - h * 3600_000).toISOString()

/** Alle bestanden en mappen, per drive-id/item-id. */
const items = {
  'b!company/offertes': { id: 'offertes', name: 'Offertes', folder: {}, parent: 'b!company', path: '' },
  'b!company/off1': { id: 'off1', name: 'Offerte Summa College.docx', file: {}, parent: 'b!company', path: 'Offertes', modified: ago(5), by: 'Sanne de Vries', text: 'Offerte voor loopbaanbegeleiding in het nieuwe schooljaar' },
  'b!company/prijs': { id: 'prijs', name: 'Prijslijst 2026.pdf', file: {}, parent: 'b!company', path: 'Offertes', modified: ago(30), by: 'Ruud van Dam', text: 'Prijzen van trainingen en workshops' },
  'b!mt/notulen': { id: 'notulen', name: 'Notulen', folder: {}, parent: 'b!mt', path: '' },
  'b!mt/not1': { id: 'not1', name: 'Notulen MT 28-11.docx', file: {}, parent: 'b!mt', path: 'Notulen', modified: ago(2), by: 'Ruud van Dam' },
  'b!mt/plan': { id: 'plan', name: 'Planning Q1.xlsx', file: {}, parent: 'b!mt', path: '', modified: ago(50), by: 'Jim Luca' }
}

function driveItem(key) {
  const i = items[key]
  const base = `${SITE}/${drives[i.parent].site}`
  return {
    id: i.id,
    name: i.name,
    webUrl: `${base}/${encodeURIComponent(drives[i.parent].name)}/${i.path ? `${encodeURIComponent(i.path)}/` : ''}${encodeURIComponent(i.name)}`,
    lastModifiedDateTime: i.modified ?? ago(100),
    lastModifiedBy: { user: { displayName: i.by ?? 'Icares' } },
    parentReference: { driveId: i.parent, id: i.path ? i.path.toLowerCase() : 'root', path: `/drives/${i.parent}/root:${i.path ? `/${i.path}` : ''}` },
    ...(i.folder ? { folder: { childCount: 1 } } : { file: {} })
  }
}

const colleagues = [
  { id: '11111111-1111-1111-1111-111111111111', displayName: 'Sanne de Vries', jobTitle: 'Loopbaanadviseur', department: 'Begeleiding', mail: 'sanne@icares.test', businessPhones: [], mobilePhone: '06 1234 5678' },
  { id: '22222222-2222-2222-2222-222222222222', displayName: 'Ruud van Dam', jobTitle: 'Directeur', department: 'MT', mail: 'ruud@icares.test', businessPhones: ['040 123 45 67'], mobilePhone: null },
  { id: '33333333-3333-3333-3333-333333333333', displayName: 'Vergaderruimte Zon', jobTitle: null, department: null, mail: null, businessPhones: [], mobilePhone: null }
]

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
  res.end(body === undefined ? '' : JSON.stringify(body))
}

function route(method, url, body) {
  const u = new URL(url, 'http://x')
  const p = decodeURIComponent(u.pathname.replace(/^\/v1\.0/, ''))
  let m
  if (method === 'GET' && p === '/sites') {
    const q = (u.searchParams.get('search') ?? '').toLowerCase()
    const hit = Object.entries(drives).find(([, d]) => d.site.toLowerCase() === q)
    return [200, { value: hit ? [{ id: `site-${hit[1].site}`, displayName: hit[1].site, webUrl: `${SITE}/${hit[1].site}` }] : [] }]
  }
  if (method === 'GET' && (m = /^\/sites\/site-(\w+)\/drive$/.exec(p))) {
    const [id, d] = Object.entries(drives).find(([, d]) => d.site === m[1])
    return [200, { id, name: d.name, webUrl: `${SITE}/${d.site}/${encodeURIComponent(d.name)}` }]
  }
  if (method === 'GET' && (m = /^\/drives\/([^/]+)$/.exec(p))) return drives[m[1]]?.access ? [200, { id: m[1] }] : [403, { error: { code: 'accessDenied' } }]
  if (method === 'GET' && (m = /^\/drives\/([^/]+)\/root\/children$/.exec(p)))
    return [200, { value: Object.keys(items).filter((k) => items[k].parent === m[1] && items[k].path === '').map(driveItem) }]
  if (method === 'GET' && (m = /^\/drives\/([^/]+)\/items\/([^/]+)\/children$/.exec(p))) {
    const folder = items[`${m[1]}/${m[2]}`]
    return [200, { value: Object.keys(items).filter((k) => items[k].parent === m[1] && items[k].path === folder?.name).map(driveItem) }]
  }
  if (method === 'GET' && (m = /^\/drives\/([^/]+)\/items\/([^/]+)$/.exec(p))) {
    if (m[2] === 'root' || m[2] === 'offertes-parent') return [200, { id: 'root', webUrl: `${SITE}/${drives[m[1]].site}` }]
    return items[`${m[1]}/${m[2]}`] ? [200, driveItem(`${m[1]}/${m[2]}`)] : [404, {}]
  }
  if (method === 'POST' && p === '/$batch') {
    return [
      200,
      {
        responses: body.requests.map((r) => {
          const mm = /^\/drives\/([^/]+)\/items\/([^/?]+)/.exec(r.url)
          const key = mm && `${mm[1]}/${mm[2]}`
          return items[key] ? { id: r.id, status: 200, body: driveItem(key) } : { id: r.id, status: 404, body: {} }
        })
      }
    ]
  }
  if (method === 'POST' && p === '/search/query') {
    const q = body.requests[0].query.queryString.toLowerCase()
    const pdfOnly = q.includes('filetype:pdf') && !q.includes('filetype:docx')
    let keys = Object.keys(items).filter((k) => items[k].file)
    // Zoeken zoals Microsoft: in de naam én in de tekst; "woord*" = begin van een woord.
    const term = q.split(' ')[0]
    const prefix = term.endsWith('*')
    const word = term.replace(/\*$/, '')
    const words = (s) => (s ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    const matches = (s) => words(s).some((w) => (prefix ? w.startsWith(word) : w === word))
    if (body.requests[0].sortProperties) keys.sort((a, b) => items[b].modified.localeCompare(items[a].modified))
    else keys = keys.filter((k) => matches(items[k].name) || matches(items[k].text))
    if (pdfOnly) keys = keys.filter((k) => items[k].name.endsWith('.pdf'))
    const highlight = (s) => s.replace(/[A-Za-z0-9]+/g, (w) => ((prefix ? w.toLowerCase().startsWith(word) : w.toLowerCase() === word) ? `<c0>${w}</c0>` : w))
    // Zoals Graph: naam, webadres en wijziginfo, maar geen pad. Bestanden met een extensie maakt het dashboard
    // daarmee zelf compleet; "Notulen MT 28-11.docx" krijgt hier bewust geen webadres (dan via /$batch).
    const hits = keys.map((k) => {
      const full = driveItem(k)
      return {
        hitId: items[k].id,
        summary: `${highlight(items[k].text ?? items[k].name)}<ddd/>`,
        resource: {
          id: items[k].id,
          name: items[k].name,
          ...(k === 'b!mt/not1' ? {} : { webUrl: decodeURIComponent(full.webUrl) }),
          lastModifiedDateTime: full.lastModifiedDateTime,
          lastModifiedBy: full.lastModifiedBy,
          parentReference: { driveId: items[k].parent }
        }
      }
    })
    return [200, { value: [{ hitsContainers: [{ hits, total: hits.length }] }] }]
  }
  if (method === 'GET' && p === '/me/insights/used') {
    return [200, { value: [{ resourceReference: { id: 'drives/b!mt/items/plan' } }, { resourceReference: { id: 'drives/b!elders/items/x' } }, { resourceReference: { id: 'drives/b!company/items/off1' } }] }]
  }
  if (method === 'GET' && p === '/users') return [200, { value: colleagues }]
  if (method === 'GET' && /^\/users\/[^/]+\/photos\/96x96\/\$value$/.test(p)) return [404, {}]
  return [404, { error: { code: 'itemNotFound', message: `${method} ${p}` } }]
}

/** Start de nepserver; geeft het Graph-adres en een lijst met alle aanvragen terug. */
export async function startFakeGraph() {
  const requests = []
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      requests.push(`${req.method} ${req.url}`)
      if (req.headers.authorization !== 'Bearer test-token') return send(res, 401, { error: { code: 'InvalidAuthenticationToken' } })
      const [status, body] = route(req.method, req.url, raw ? JSON.parse(raw) : undefined)
      send(res, status, body)
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  return { url: `http://127.0.0.1:${port}/v1.0`, requests, close: () => new Promise((r) => server.close(r)) }
}
