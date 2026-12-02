// De gegevensbron, met een nagebootste databaseverbinding (geen echte database nodig).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { fixtureBron, mysqlBron, naarDag, type OrgFixture } from '../src/main/organisaties/bron'

type Rij = Record<string, unknown>

function nepVerbinding(kolommen: string[], antwoorden: { patroon: RegExp; rijen: Rij[] }[]) {
  const vragen: { sql: string; params: unknown[] }[] = []
  const conn = {
    query: async (q: { sql: string; values?: unknown[] }) => {
      vragen.push({ sql: q.sql, params: q.values ?? [] })
      if (/information_schema/.test(q.sql)) return [kolommen.map((k) => ({ t: k.split('.')[0].toUpperCase(), c: k.split('.')[1] }))]
      const a = antwoorden.find((x) => x.patroon.test(q.sql))
      return [a?.rijen ?? []]
    }
  }
  return { conn: conn as never, vragen }
}

const ALLE = ['organizations.id', 'organizations.name', 'organizations.status', 'organizations.license_type', 'organizations.license_start_date', 'organizations.notes', 'users.deleted_at']

describe('mysqlBron', () => {
  it('organisaties met alle kolommen', async () => {
    const { conn, vragen } = nepVerbinding(ALLE, [
      {
        patroon: /from organizations o/,
        rijen: [
          { id: 79, name: Buffer.from('Solutions! vpr '), status: 'active', license_type: 'normal', license_start_date: '2019-03-01 00:00:00', ipi: 0 },
          { id: 5n, name: '', status: 'inactive', license_type: null, license_start_date: '0000-00-00', ipi: 1 }
        ]
      }
    ])
    const b = mysqlBron(conn)
    expect(await b.organisaties()).toEqual([
      { id: 79, naam: 'Solutions! vpr', status: 'active', licentietype: 'normal', licentieStart: '2019-03-01', ipiPrijs: false },
      { id: 5, naam: 'Organisatie 5', status: 'inactive', licentietype: null, licentieStart: null, ipiPrijs: true }
    ])
    const sql = vragen.at(-1)!.sql
    expect(sql).toContain('o.status as status')
    expect(sql).toContain('o.license_type as license_type')
    expect(sql).toContain('<IPIPrice>')
    expect(await b.info()).toEqual({ heeftStatus: true, heeftLicentietype: true, heeftVerwijderd: true })
    expect(vragen.filter((v) => /information_schema/.test(v.sql))).toHaveLength(1)
  })

  it('zonder status, licentietype, notities en deleted_at', async () => {
    const { conn, vragen } = nepVerbinding(['organizations.id', 'organizations.name'], [
      { patroon: /from organizations o/, rijen: [{ id: 1, name: 'Icares', status: null, license_type: null, license_start_date: null, ipi: 0 }] },
      { patroon: /role = 'professional'/, rijen: [{ org: 1, aangemaakt: '2020-01-01', verwijderd: null }] }
    ])
    const b = mysqlBron(conn)
    expect((await b.organisaties())[0]).toMatchObject({ status: null, licentietype: null, licentieStart: null, ipiPrijs: false })
    expect(await b.professionals()).toEqual([{ orgId: 1, aangemaakt: '2020-01-01', verwijderd: null }])
    const sqls = vragen.map((v) => v.sql).join('\n')
    expect(sqls).not.toContain('o.status')
    expect(sqls).not.toContain('o.license_type')
    expect(sqls).not.toContain('deleted_at')
    expect(sqls).not.toContain('IPIPrice')
    expect(await b.info()).toEqual({ heeftStatus: false, heeftLicentietype: false, heeftVerwijderd: false })
  })

  it('nieuwe cliënten per organisatie per dag, met het bereik als parameters', async () => {
    const { conn, vragen } = nepVerbinding(ALLE, [
      { patroon: /role = 'client'/, rijen: [{ org: 79, dag: '2026-02-01', n: 3n }, { org: 79, dag: null, n: 1 }] }
    ])
    expect(await mysqlBron(conn).nieuweClienten({ van: '2025-01-01', tot: '2027-03-01' })).toEqual([{ orgId: 79, dag: '2026-02-01', aantal: 3 }])
    expect(vragen.at(-1)!.params).toEqual(['2025-01-01', '2027-03-01'])
  })

  it('professionals met verwijderdatum', async () => {
    const { conn, vragen } = nepVerbinding(ALLE, [
      { patroon: /role = 'professional'/, rijen: [{ org: 79, aangemaakt: '2020-01-01', verwijderd: '2025-06-30' }, { org: 79, aangemaakt: null, verwijderd: null }] }
    ])
    expect(await mysqlBron(conn).professionals()).toEqual([
      { orgId: 79, aangemaakt: '2020-01-01', verwijderd: '2025-06-30' },
      { orgId: 79, aangemaakt: '1900-01-01', verwijderd: null }
    ])
    expect(vragen.at(-1)!.sql).toContain('date(u.deleted_at)')
  })

  it('afnames van één organisatie', async () => {
    const { conn, vragen } = nepVerbinding(ALLE, [
      { patroon: /from users_tests/, rijen: [{ type: Buffer.from('career_choice_test'), gestart: '2026-03-01', afgerond: null }] }
    ])
    expect(await mysqlBron(conn).afnames(79, { van: '2025-01-01', tot: '2027-01-01' })).toEqual([{ type: 'career_choice_test', gestart: '2026-03-01', afgerond: null }])
    expect(vragen.at(-1)!.params).toEqual([79, '2025-01-01', '2027-01-01', '2025-01-01', '2027-01-01'])
  })

  it('mensen: organisatiemanagers en professionals', async () => {
    const { conn, vragen } = nepVerbinding([...ALLE, 'users.last_login'], [
      {
        patroon: /role in \('organization manager', 'professional'\)/,
        rijen: [
          { id: 5, role: 'organization manager', status: 'active', firstname: 'Anna', middlename: 'de', lastname: 'Vries', email: 'anna@x.nl', created_at: '2020-01-02 10:00:00', last_login: '2026-11-30 08:00:00', clienten: 3n },
          { id: 6, role: 'professional', status: 'inactive', firstname: '', middlename: null, lastname: null, email: 'p@x.nl', created_at: null, last_login: null, clienten: 0 }
        ]
      }
    ])
    expect(await mysqlBron(conn).mensen(79)).toEqual([
      { id: 5, rol: 'organization manager', status: 'active', naam: 'Anna de Vries', email: 'anna@x.nl', aangemaakt: '2020-01-02', laatstIngelogd: '2026-11-30', clienten: 3 },
      { id: 6, rol: 'professional', status: 'inactive', naam: 'p@x.nl', email: 'p@x.nl', aangemaakt: null, laatstIngelogd: null, clienten: 0 }
    ])
    const v = vragen.at(-1)!
    expect(v.params).toEqual([79])
    expect(v.sql).toContain('u.last_login as last_login')
    expect(v.sql).toContain('u.deleted_at is null')
  })

  it('mensen zonder last_login en deleted_at', async () => {
    const { conn, vragen } = nepVerbinding(['organizations.id'], [])
    await mysqlBron(conn).mensen(1)
    expect(vragen.at(-1)!.sql).toContain('null as last_login')
    expect(vragen.at(-1)!.sql).not.toContain('deleted_at')
  })

  it('naarDag', () => {
    expect(naarDag('2026-12-02 13:45:00')).toBe('2026-12-02')
    expect(naarDag(new Date(2026, 11, 2, 23, 30))).toBe('2026-12-02')
    expect(naarDag('0000-00-00 00:00:00')).toBeNull()
    expect(naarDag(null)).toBeNull()
  })
})

describe('fixtureBron', () => {
  it('leest en filtert het testbestand', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'org-fixture-'))
    const bestand = path.join(dir, 'fixture.json')
    const f: OrgFixture = {
      info: { heeftStatus: false },
      organisaties: [{ id: 1, naam: 'Icares', status: null, licentietype: null, licentieStart: null, ipiPrijs: false }],
      clienten: [{ orgId: 1, dag: '2026-01-01', aantal: 2 }, { orgId: 1, dag: '2024-01-01', aantal: 9 }],
      professionals: [{ orgId: 1, aangemaakt: '2020-01-01', verwijderd: null }],
      afnames: [
        { orgId: 1, type: 'oasez_test', gestart: '2026-01-02', afgerond: null },
        { orgId: 2, type: 'oasez_test', gestart: '2026-01-02', afgerond: null },
        { orgId: 1, type: 'taco_test', gestart: '2024-01-02', afgerond: '2026-01-03' }
      ]
    }
    fs.writeFileSync(bestand, JSON.stringify(f))
    const b = fixtureBron(bestand)
    const bereik = { van: '2025-01-01', tot: '2027-01-01' }
    expect(await b.info()).toEqual({ heeftStatus: false, heeftLicentietype: true, heeftVerwijderd: true })
    expect(await b.nieuweClienten(bereik)).toEqual([{ orgId: 1, dag: '2026-01-01', aantal: 2 }])
    expect((await b.afnames(1, bereik)).map((a) => a.type)).toEqual(['oasez_test', 'taco_test'])
    fs.rmSync(dir, { recursive: true, force: true })
  })
})
