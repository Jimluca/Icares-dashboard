// Waar de ruwe gegevens vandaan komen: de platformdatabase (alleen lezen) of een testbestand.
// Het rekenwerk gebeurt in src/shared/organisaties; hier alleen ophalen en omzetten.
import fs from 'node:fs'
import type mysql from 'mysql2/promise'
import { isDag } from '../../shared/organisaties/periode'
import type { AfnameRij, BronInfo, ClientDag, OrgPersoon, OrgRij, Periode, ProfRij } from '../../shared/organisaties/types'

export interface OrgBron {
  info(): Promise<BronInfo>
  organisaties(): Promise<OrgRij[]>
  /** Nieuwe cliëntaccounts per organisatie per dag, aangemaakt binnen het bereik. */
  nieuweClienten(bereik: Periode): Promise<ClientDag[]>
  professionals(): Promise<ProfRij[]>
  /** Afnames door cliënten van de organisatie, gestart of afgerond binnen het bereik. */
  afnames(orgId: number, bereik: Periode): Promise<AfnameRij[]>
  /** Organisatiemanagers en professionals van de organisatie (niet verwijderd). */
  mensen(orgId: number): Promise<OrgPersoon[]>
}

type Verbinding = Pick<mysql.Connection, 'query'>
type Rij = Record<string, unknown>

const tekst = (v: unknown): string | null => {
  if (v === null || v === undefined) return null
  if (Buffer.isBuffer(v)) return v.toString('utf8')
  return String(v)
}

/** Datum (of datum-tijd) als 'YYYY-MM-DD'; ongeldige datums (zoals 0000-00-00) worden null. */
export const naarDag = (v: unknown): string | null => {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null
    const d = `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`
    return isDag(d) ? d : null
  }
  const s = tekst(v)?.slice(0, 10) ?? null
  return s && isDag(s) ? s : null
}

const getal = (v: unknown): number => Number(typeof v === 'bigint' ? Number(v) : (tekst(v) ?? 0))

async function rijen(conn: Verbinding, sql: string, params: unknown[] = []): Promise<Rij[]> {
  const [r] = await conn.query({ sql, values: params, timeout: 120000 })
  return r as Rij[]
}

/** Platformdatabase. Kijkt eerst welke kolommen er zijn, zodat ontbrekende kolommen geen fout geven. */
export function mysqlBron(conn: Verbinding): OrgBron {
  let kolommen: Promise<Set<string>> | null = null
  const heeft = async (tabel: string, kolom: string): Promise<boolean> => {
    kolommen ??= rijen(
      conn,
      "select table_name as t, column_name as c from information_schema.columns where table_schema = database() and table_name in ('organizations', 'users')"
    ).then((r) => new Set(r.map((x) => `${String(x.t).toLowerCase()}.${String(x.c).toLowerCase()}`)))
    return (await kolommen).has(`${tabel}.${kolom}`)
  }

  return {
    async info() {
      return {
        heeftStatus: await heeft('organizations', 'status'),
        heeftLicentietype: await heeft('organizations', 'license_type'),
        heeftVerwijderd: await heeft('users', 'deleted_at')
      }
    },

    async organisaties() {
      const status = (await heeft('organizations', 'status')) ? 'o.status' : 'null'
      const type = (await heeft('organizations', 'license_type')) ? 'o.license_type' : 'null'
      const start = (await heeft('organizations', 'license_start_date')) ? 'o.license_start_date' : 'null'
      const ipi = (await heeft('organizations', 'notes')) ? "(o.notes regexp '<IPIPrice>[^<]+</IPIPrice>')" : '0'
      const r = await rijen(conn, `select o.id, o.name, ${status} as status, ${type} as license_type, ${start} as license_start_date, ${ipi} as ipi from organizations o`)
      return r.map((x) => ({
        id: getal(x.id),
        naam: (tekst(x.name) ?? '').trim() || `Organisatie ${getal(x.id)}`,
        status: tekst(x.status),
        licentietype: tekst(x.license_type),
        licentieStart: naarDag(x.license_start_date),
        ipiPrijs: getal(x.ipi) === 1
      }))
    },

    async nieuweClienten(bereik) {
      const r = await rijen(
        conn,
        `select u.organization_id as org, date(u.created_at) as dag, count(*) as n
         from users u
         where u.role = 'client' and u.organization_id is not null and u.created_at >= ? and u.created_at < ?
         group by u.organization_id, date(u.created_at)`,
        [bereik.van, bereik.tot]
      )
      return r.flatMap((x) => {
        const dag = naarDag(x.dag)
        return dag ? [{ orgId: getal(x.org), dag, aantal: getal(x.n) }] : []
      })
    },

    async professionals() {
      const verwijderd = (await heeft('users', 'deleted_at')) ? 'date(u.deleted_at)' : 'null'
      const r = await rijen(
        conn,
        `select u.organization_id as org, date(u.created_at) as aangemaakt, ${verwijderd} as verwijderd
         from users u
         where u.role = 'professional' and u.organization_id is not null`
      )
      return r.map((x) => ({ orgId: getal(x.org), aangemaakt: naarDag(x.aangemaakt) ?? '1900-01-01', verwijderd: naarDag(x.verwijderd) }))
    },

    async afnames(orgId, bereik) {
      const r = await rijen(
        conn,
        `select t.type as type, date(ut.started_at) as gestart, date(ut.finished_at) as afgerond
         from users_tests ut
         join tests t on t.id = ut.test_id
         join users u on u.id = ut.user_id
         where u.organization_id = ? and u.role = 'client'
           and ((ut.started_at >= ? and ut.started_at < ?) or (ut.finished_at >= ? and ut.finished_at < ?))`,
        [orgId, bereik.van, bereik.tot, bereik.van, bereik.tot]
      )
      return r.map((x) => ({ type: tekst(x.type) ?? 'onbekend', gestart: naarDag(x.gestart), afgerond: naarDag(x.afgerond) }))
    },

    async mensen(orgId) {
      const laatst = (await heeft('users', 'last_login')) ? 'u.last_login' : 'null'
      const nietVerwijderd = (await heeft('users', 'deleted_at')) ? 'and u.deleted_at is null' : ''
      const r = await rijen(
        conn,
        `select u.id, u.role, u.status, u.firstname, u.middlename, u.lastname, u.email, u.created_at, ${laatst} as last_login,
                (select count(*) from clients_professionals cp where cp.professional_user_id = u.id) as clienten
         from users u
         where u.organization_id = ? and u.role in ('organization manager', 'professional') ${nietVerwijderd}`,
        [orgId]
      )
      return r.map((x) => {
        const email = tekst(x.email)?.trim() ?? ''
        const naam = [x.firstname, x.middlename, x.lastname].map((v) => tekst(v)?.trim() ?? '').filter(Boolean).join(' ')
        return {
          id: getal(x.id),
          rol: tekst(x.role) === 'professional' ? ('professional' as const) : ('organization manager' as const),
          status: tekst(x.status) ?? '',
          naam: naam || email || `Gebruiker ${getal(x.id)}`,
          email,
          aangemaakt: naarDag(x.created_at),
          laatstIngelogd: naarDag(x.last_login),
          clienten: getal(x.clienten)
        }
      })
    }
  }
}

/** Inhoud van een testbestand (ICARES_ORG_FIXTURE): dezelfde rijen als uit de database. */
export interface OrgFixture {
  info?: Partial<BronInfo>
  organisaties: OrgRij[]
  clienten: ClientDag[]
  professionals: ProfRij[]
  afnames: (AfnameRij & { orgId: number })[]
  mensen?: (OrgPersoon & { orgId: number })[]
}

/** Testgegevens uit een JSON-bestand, voor tests en demo's zonder database. */
export function fixtureBron(bestand: string): OrgBron {
  const lees = (): OrgFixture => JSON.parse(fs.readFileSync(bestand, 'utf8')) as OrgFixture
  const binnen = (d: string | null, b: Periode): boolean => !!d && d >= b.van && d < b.tot
  return {
    info: async () => ({ heeftStatus: true, heeftLicentietype: true, heeftVerwijderd: true, ...lees().info }),
    organisaties: async () => lees().organisaties,
    nieuweClienten: async (b) => lees().clienten.filter((c) => binnen(c.dag, b)),
    professionals: async () => lees().professionals,
    afnames: async (orgId, b) =>
      lees()
        .afnames.filter((a) => a.orgId === orgId && (binnen(a.gestart, b) || binnen(a.afgerond, b)))
        .map((a) => ({ type: a.type, gestart: a.gestart, afgerond: a.afgerond })),
    mensen: async (orgId) =>
      (lees().mensen ?? [])
        .filter((m) => m.orgId === orgId)
        .map((m) => ({ id: m.id, rol: m.rol, status: m.status, naam: m.naam, email: m.email, aangemaakt: m.aangemaakt, laatstIngelogd: m.laatstIngelogd, clienten: m.clienten }))
  }
}
