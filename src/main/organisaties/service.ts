// Organisaties en verbruik: verbindt kluis, tunnel, gegevensbron, klantmappen, correcties en prijzen.
// De database wordt alleen gelezen. Met ICARES_ORG_FIXTURE komen de gegevens uit een testbestand.
import { periodesVoor, vandaagLokaal } from '../../shared/organisaties/periode'
import { benodigdBereik, maakDetail, maakRegel, maakRegels, metGeldendeStart } from '../../shared/organisaties/samenstellen'
import type { OrgCorrectie, OrgDetail, OrgOverzicht, PeriodeKeuze } from '../../shared/organisaties/types'
import { dbLogin, ensureOpen, tunnel } from '../db/service'
import { connect } from '../ipi/db'
import { laadPrijzen } from '../prijzen/opslag'
import { loadSettings } from '../settings'
import type { VaultSession } from '../vault/vault'
import { fixtureBron, mysqlBron, type OrgBron } from './bron'
import { onderwijsMappen } from './klantmappen'
import { controleerInvoer, laadCorrecties, slaCorrectieOp } from './opslag'

function vriendelijk(e: unknown): Error {
  const err = e as { code?: string; message?: string }
  if (err?.code === 'ER_ACCESS_DENIED_ERROR') return new Error('De database weigert de gebruikersnaam of het wachtwoord uit de kluis.')
  if (typeof err?.code === 'string' && err.code.startsWith('ER_')) return new Error(`Databasefout: ${err.message}`)
  return e instanceof Error ? e : new Error(String(e))
}

async function metBron<T>(s: VaultSession, doe: (b: OrgBron) => Promise<T>): Promise<T> {
  const fixture = process.env.ICARES_ORG_FIXTURE
  if (fixture) return doe(fixtureBron(fixture))
  await ensureOpen(s)
  let conn: Awaited<ReturnType<typeof connect>>
  try {
    conn = await connect(tunnel, dbLogin(s))
  } catch (e) {
    throw vriendelijk(e)
  }
  try {
    await conn.query('SET SESSION TRANSACTION READ ONLY')
    return await doe(mysqlBron(conn))
  } catch (e) {
    throw vriendelijk(e)
  } finally {
    await conn.end().catch(() => conn.destroy())
  }
}

/** Wat niet uit de database komt: correcties, klantmappen en prijzen (met eventuele waarschuwingen). */
function bestanden(): { root: string; correcties: Record<number, OrgCorrectie>; mappen: string[]; tabel: ReturnType<typeof laadPrijzen>['tabel']; waarschuwingen: string[] } {
  const root = loadSettings().salesRoot
  const c = laadCorrecties(root)
  const p = laadPrijzen(root)
  return { root, correcties: c.correcties, mappen: onderwijsMappen(root), tabel: p.tabel, waarschuwingen: [c.waarschuwing, p.waarschuwing].filter((w): w is string => !!w) }
}

export async function overzicht(s: VaultSession, keuze: PeriodeKeuze): Promise<OrgOverzicht> {
  const vandaag = vandaagLokaal()
  const f = bestanden()
  return metBron(s, async (b) => {
    const orgs = await b.organisaties()
    const clienten = await b.nieuweClienten(benodigdBereik(metGeldendeStart(orgs, f.correcties), keuze, vandaag))
    const professionals = await b.professionals()
    const info = await b.info()
    const regels = maakRegels({ orgs, clienten, professionals, correcties: f.correcties, onderwijsMappen: f.mappen, tabel: f.tabel, keuze, vandaag })
    return { regels, bron: info, waarschuwingen: f.waarschuwingen }
  })
}

export async function detail(s: VaultSession, orgId: number, keuze: PeriodeKeuze): Promise<OrgDetail> {
  const vandaag = vandaagLokaal()
  const f = bestanden()
  return metBron(s, async (b) => {
    const org = (await b.organisaties()).find((o) => o.id === orgId)
    if (!org) throw new Error('Deze organisatie staat niet (meer) in het platform.')
    const { nu, vorig } = periodesVoor(keuze, metGeldendeStart([org], f.correcties)[0], vandaag)
    const bereik = { van: vorig.van, tot: nu.tot }
    const clienten = (await b.nieuweClienten(bereik)).filter((c) => c.orgId === orgId)
    const professionals = (await b.professionals()).filter((p) => p.orgId === orgId)
    const regel = maakRegel({ org, clienten, professionals, correctie: f.correcties[orgId] ?? null, onderwijsMappen: f.mappen, tabel: f.tabel, keuze, vandaag })
    const d = maakDetail(regel, await b.afnames(orgId, bereik), keuze, await b.mensen(orgId))
    return { ...d, waarschuwingen: [...f.waarschuwingen, ...d.waarschuwingen] }
  })
}

/** Correctie opslaan (null = terug naar voorstel). */
export function aanpassen(s: VaultSession, orgId: number, correctie: unknown, vorigeOp: string | null): OrgCorrectie | null {
  return slaCorrectieOp(loadSettings().salesRoot, orgId, controleerInvoer(correctie), vorigeOp, s.info().name)
}
