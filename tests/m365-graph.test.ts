import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { OFFLINE_MESSAGE, RECONNECT_MESSAGE, type Library } from '../src/shared/m365'
import { createCachePlugin } from '../src/main/m365/cache'
import { changed, fetchItems, recent, search } from '../src/main/m365/documents'
import { createGraph, GraphError, retryDelayMs, type GraphClient } from '../src/main/m365/graph'
import { discoverLibraries, mergeLibraries } from '../src/main/m365/libraries'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

describe('verbinding met Graph', () => {
  it('stuurt het token mee', async () => {
    let auth = ''
    const g = createGraph(async () => 'abc', {
      base: () => 'https://graph.test/v1.0',
      fetch: (async (_url: string, init: RequestInit) => {
        auth = (init.headers as Record<string, string>).Authorization
        return json({ ok: 1 })
      }) as typeof fetch
    })
    await expect(g.get('/me')).resolves.toEqual({ ok: 1 })
    expect(auth).toBe('Bearer abc')
  })

  it('wacht bij afremmen (429) de opgegeven tijd en probeert opnieuw', async () => {
    const waits: number[] = []
    let calls = 0
    const g = createGraph(async () => 't', {
      base: () => 'https://graph.test',
      sleep: async (ms) => void waits.push(ms),
      fetch: (async () => (++calls === 1 ? json({}, 429, { 'Retry-After': '2' }) : json({ ok: true }))) as typeof fetch
    })
    await expect(g.get('/x')).resolves.toEqual({ ok: true })
    expect(waits).toEqual([2000])
  })

  it('geeft na drie keer afremmen een nette melding', async () => {
    const g = createGraph(async () => 't', { base: () => 'https://graph.test', sleep: async () => {}, fetch: (async () => json({}, 429)) as typeof fetch })
    await expect(g.get('/x')).rejects.toMatchObject({ code: 'throttled' })
  })

  it('vertaalt geen internet en een verlopen koppeling naar gewone taal', async () => {
    const offline = createGraph(async () => 't', { base: () => 'https://graph.test', fetch: (async () => Promise.reject(new TypeError('fetch failed'))) as typeof fetch })
    await expect(offline.get('/x')).rejects.toThrow(OFFLINE_MESSAGE)
    const revoked = createGraph(async () => 't', { base: () => 'https://graph.test', fetch: (async () => json({}, 401)) as typeof fetch })
    await expect(revoked.get('/x')).rejects.toThrow(RECONNECT_MESSAGE)
  })

  it('geeft null voor een foto die er niet is', async () => {
    const g = createGraph(async () => 't', { base: () => 'https://graph.test', fetch: (async () => json({}, 404)) as typeof fetch })
    await expect(g.getBinary('/users/1/photo/$value')).resolves.toBeNull()
  })

  it('begrenst de wachttijd tot 10 seconden', () => {
    expect(retryDelayMs('120', 1)).toBe(10_000)
    expect(retryDelayMs(null, 2)).toBe(2000)
  })
})

describe('sleutelcache', () => {
  const crypto = { encrypt: (s: string) => Buffer.from(`enc:${Buffer.from(s).toString('base64')}`), decrypt: (b: Buffer) => Buffer.from(b.toString().slice(4), 'base64').toString() }
  const ctx = (initial: string, changed: boolean) => {
    let stored = initial
    return {
      cacheHasChanged: changed,
      tokenCache: { serialize: () => stored, deserialize: (s: string) => void (stored = s) },
      get stored() {
        return stored
      }
    }
  }

  it('schrijft versleuteld en leest het weer terug', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'm365-')), 'cache.bin')
    const plugin = createCachePlugin(file, crypto)
    const write = ctx('{"geheim":"token-123"}', true)
    await plugin.afterCacheAccess(write as never)
    expect(fs.readFileSync(file, 'utf8')).not.toContain('token-123')
    const read = ctx('', false)
    await plugin.beforeCacheAccess(read as never)
    expect(read.stored).toBe('{"geheim":"token-123"}')
  })

  it('gooit een onleesbare cache weg in plaats van vast te lopen', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'm365-')), 'cache.bin')
    fs.writeFileSync(file, 'rommel')
    const plugin = createCachePlugin(file, { ...crypto, decrypt: () => { throw new Error('kapot') } })
    await plugin.beforeCacheAccess(ctx('', false) as never)
    expect(fs.existsSync(file)).toBe(false)
  })
})

/** Een nep-Graph die per adres een antwoord geeft. */
function fakeGraph(routes: Record<string, unknown>, posts: Record<string, (body: unknown) => unknown> = {}): GraphClient {
  return {
    async get<T>(p: string): Promise<T> {
      const key = Object.keys(routes).find((k) => p.startsWith(k))
      if (!key) throw new GraphError('niet gevonden', 'notfound', 404)
      const v = routes[key]
      if (v instanceof GraphError) throw v
      return v as T
    },
    async post<T>(p: string, body: unknown): Promise<T> {
      return posts[p](body) as T
    },
    async getBinary() {
      return null
    }
  }
}

const MT: Library = { id: 'b!mt', name: 'MT', siteUrl: 'https://t.sharepoint.com/sites/MT', webUrl: 'https://t.sharepoint.com/sites/MT/Shared%20Documents', localFolder: 'MT - Documents' }

describe('bibliotheken', () => {
  it('vindt sites op naam en slaat sites zonder toegang over', async () => {
    const g = fakeGraph({
      '/sites?search=MT': { value: [{ id: 's-mt', displayName: 'MT', webUrl: 'https://t.sharepoint.com/sites/MT/' }] },
      '/sites/s-mt/drive': { id: 'b!mt', name: 'Documents', webUrl: MT.webUrl },
      '/sites?search=Personeel': { value: [{ id: 's-p', displayName: 'Personeel', webUrl: 'https://t.sharepoint.com/sites/Personeel' }] },
      '/sites/s-p/drive': new GraphError('geen toegang', 'forbidden', 403),
      '/sites?search=Company': { value: [] }
    })
    const found = await discoverLibraries(g, ['Company', 'MT', 'Personeel'])
    expect(found).toEqual([{ ...MT }])
  })

  it('vraagt de bekende Icares-sites eerst op hun vaste adres op', async () => {
    const company = { id: 's-c', displayName: 'Company', webUrl: 'https://icaresbvehv.sharepoint.com/sites/companysharepoint' }
    const g = fakeGraph({
      '/sites/icaresbvehv.sharepoint.com:/sites/companysharepoint?': company,
      '/sites/s-c/drive': { id: 'b!c', name: 'Documenten', webUrl: `${company.webUrl}/Shared%20Documents` },
      // MT op het vaste adres: geen toegang → terugvallen op zoeken, dat ook niets vindt
      '/sites/icaresbvehv.sharepoint.com:/sites/mtsharepoint?': new GraphError('geen toegang', 'forbidden', 403),
      '/sites?search=MT': { value: [] }
    })
    const found = await discoverLibraries(g, ['Company', 'MT'])
    expect(found).toEqual([
      { id: 'b!c', name: 'Company', siteUrl: company.webUrl, webUrl: `${company.webUrl}/Shared%20Documents`, localFolder: 'Company - Documenten' }
    ])
  })

  it('voegt nieuwe bibliotheken toe en werkt bestaande bij', () => {
    const merged = mergeLibraries([MT], [{ ...MT, name: 'MT nieuw' }, { ...MT, id: 'b!d', name: 'Directie' }])
    expect(merged.map((l) => l.name)).toEqual(['MT nieuw', 'Directie'])
  })
})

describe('documenten', () => {
  const batch = (body: unknown) => {
    const reqs = (body as { requests: { id: string; url: string }[] }).requests
    return {
      responses: reqs.map((r) => ({
        id: r.id,
        status: 200,
        body: { id: r.url.split('/items/')[1].split('?')[0], name: 'Notulen MT.docx', parentReference: { driveId: 'b!mt', path: '/drives/b!mt/root:/Notulen' }, file: {} }
      }))
    }
  }

  it('zoekt, houdt alleen hits uit de bibliotheken en vult het pad aan', async () => {
    const g = fakeGraph({}, {
      '/search/query': () => ({
        value: [
          {
            hitsContainers: [
              {
                hits: [
                  { summary: 'de <c0>notulen</c0>', resource: { id: 'i1', name: 'Notulen MT.docx', parentReference: { driveId: 'b!mt' } } },
                  { summary: 'elders', resource: { id: 'i2', name: 'Prive.docx', parentReference: { driveId: 'b!onedrive' } } }
                ]
              }
            ]
          }
        ]
      }),
      '/$batch': batch
    })
    const r = await search(g, [MT], { text: 'notulen', libraries: [], kinds: [] })
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ itemId: 'i1', location: 'MT › Notulen', snippet: [{ text: 'de ', hit: false }, { text: 'notulen', hit: true }] })
  })

  it('slaat /$batch over als het zoekresultaat zelf compleet is', async () => {
    let batched: string[] = []
    const g = fakeGraph({}, {
      '/search/query': () => ({
        value: [
          {
            hitsContainers: [
              {
                hits: [
                  { summary: 'tekst', resource: { id: 'i1', name: 'Plan.xlsx', webUrl: `${MT.webUrl}/Planning/Plan.xlsx`, parentReference: { driveId: 'b!mt' } } },
                  { summary: 'map', resource: { id: 'i2', name: 'Notulen', parentReference: { driveId: 'b!mt' } } }
                ]
              }
            ]
          }
        ]
      }),
      '/$batch': (body) => {
        batched = (body as { requests: { url: string }[] }).requests.map((r) => r.url.split('?')[0])
        return batch(body)
      }
    })
    const stats = { hits: 0, fetched: 0 }
    const r = await search(g, [MT], { text: 'plan', libraries: [], kinds: [] }, stats)
    expect(r.map((d) => d.location)).toEqual(['MT › Planning', 'MT › Notulen'])
    expect(batched).toEqual(['/drives/b!mt/items/i2']) // alleen het item zonder extensie
    expect(stats).toEqual({ hits: 2, fetched: 1 })
  })

  it('meldt items die niet meer bestaan', async () => {
    const g = fakeGraph({}, {
      '/$batch': (body) => ({
        responses: (body as { requests: { id: string }[] }).requests.map((r) => (r.id === '0' ? { id: r.id, status: 404, body: {} } : { id: r.id, status: 200, body: { id: 'b', name: 'b.docx' } }))
      })
    })
    const missing = new Set<string>()
    const full = await fetchItems(g, [{ driveId: 'b!mt', itemId: 'a' }, { driveId: 'b!mt', itemId: 'b' }], missing)
    expect([...missing]).toEqual(['b!mt/a'])
    expect([...full.keys()]).toEqual(['b!mt/b'])
  })

  it('zoekt niets bij een lege zoekopdracht', async () => {
    const g = fakeGraph({})
    await expect(search(g, [MT], { text: '   ', libraries: [], kinds: [] })).resolves.toEqual([])
  })

  it('toont bij recent alleen bestanden uit de bibliotheken, zonder dubbele', async () => {
    const g = fakeGraph(
      {
        '/me/insights/used': {
          value: [
            { resourceReference: { id: 'drives/b!mt/items/a' } },
            { resourceReference: { id: 'drives/b!onedrive/items/b' } },
            { resourceReference: { id: 'drives/b!mt/items/a' } },
            { resourceReference: { id: 'drives/b!mt/items/c' } }
          ]
        }
      },
      { '/$batch': batch }
    )
    const r = await recent(g, [MT])
    expect(r.map((d) => d.itemId)).toEqual(['a', 'c'])
  })

  it('laat mappen weg bij pas gewijzigd', async () => {
    const g = fakeGraph({}, {
      '/search/query': () => ({
        value: [{ hitsContainers: [{ hits: [{ resource: { id: 'f', name: 'Map', folder: {}, parentReference: { driveId: 'b!mt' } } }, { resource: { id: 'x', name: 'a.docx', parentReference: { driveId: 'b!mt' } } }] }] }]
      }),
      '/$batch': batch
    })
    const r = await changed(g, [MT])
    expect(r.map((d) => d.itemId)).toEqual(['x'])
  })
})
