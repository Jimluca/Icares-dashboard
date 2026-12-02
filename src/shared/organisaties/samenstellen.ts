// Van ruwe rijen naar de regels van de lijst en het detailscherm. Zuivere code.
import type { Prijstabel } from '../prijzen/types'
import { periodesVoor, plusDagen } from './periode'
import { buitenPakket, pakketInhoud } from './instrumenten'
import type { AfnameRij, ClientDag, OrgCorrectie, OrgDetail, OrgPersoon, OrgRegel, OrgRij, Periode, PeriodeKeuze, ProfRij } from './types'
import { extraVerbruik, prijsExtra100, telAfnames, telClienten, telProfessionals } from './verbruik'
import { groepVan, voorstelAfgenomen, voorstelProduct } from './voorstel'

export const INDICATIE = 'Het afgenomen aantal geldt per licentiejaar; dit bedrag is alleen een indicatie.'

/** Het kleinste bereik dat bij alle organisaties de vorige en de huidige periode omvat (voor de cliëntenquery). */
export function benodigdBereik(orgs: { licentieStart: string | null }[], keuze: PeriodeKeuze, vandaag: string): Periode {
  const lijst = orgs.length ? orgs : [{ licentieStart: null }]
  let van = ''
  let tot = ''
  for (const o of lijst) {
    const p = periodesVoor(keuze, o, vandaag)
    if (!van || p.vorig.van < van) van = p.vorig.van
    if (!tot || p.nu.tot > tot) tot = p.nu.tot
  }
  return { van, tot }
}

/** Organisaties met de begindatum die geldt: de aangepaste (uit de correctie) of die uit het platform. */
export function metGeldendeStart(orgs: OrgRij[], correcties: Record<number, OrgCorrectie>): OrgRij[] {
  return orgs.map((o) => (correcties[o.id]?.licentieStart ? { ...o, licentieStart: correcties[o.id].licentieStart! } : o))
}

export interface RegelInvoer {
  org: OrgRij
  /** Alleen de rijen van deze organisatie. */
  clienten: ClientDag[]
  professionals: ProfRij[]
  correctie: OrgCorrectie | null
  onderwijsMappen: string[]
  tabel: Prijstabel
  keuze: PeriodeKeuze
  vandaag: string
}

export function maakRegel(i: RegelInvoer): OrgRegel {
  const { correctie, vandaag } = i
  const org = { ...i.org, licentieStart: correctie?.licentieStart ?? i.org.licentieStart }
  const { nu, vorig } = periodesVoor(i.keuze, org, vandaag)
  const clienten = { nu: telClienten(i.clienten, nu), vorig: telClienten(i.clienten, vorig) }
  const professionals = { nu: telProfessionals(i.professionals, nu, vandaag), vorig: telProfessionals(i.professionals, vorig, vandaag) }
  const professionalsVandaag = telProfessionals(i.professionals, { van: '1900-01-01', tot: plusDagen(vandaag, 1) }, vandaag)

  const voorgesteld = voorstelProduct(org, i.onderwijsMappen)
  const product = correctie?.product ?? voorgesteld
  const voorstelAantal = voorstelAfgenomen(product, professionalsVandaag)
  const afgenomenAangepast = typeof correctie?.afgenomen === 'number'
  const afgenomen = afgenomenAangepast ? correctie!.afgenomen! : voorstelAantal
  const pakket = correctie?.pakket ?? null
  const prijs = product ? prijsExtra100(i.tabel, product, Number(nu.van.slice(0, 4))) : null

  return {
    id: org.id,
    naam: org.naam,
    status: org.status,
    licentietype: org.licentietype,
    licentieStart: org.licentieStart,
    licentieStartAangepast: !!correctie?.licentieStart,
    licentieStartPlatform: i.org.licentieStart,
    product,
    productAangepast: !!correctie?.product,
    groep: groepVan(product),
    periode: nu,
    vorige: vorig,
    clienten,
    professionals,
    professionalsVandaag,
    afgenomen,
    afgenomenAangepast,
    voorstel: { product: voorgesteld, afgenomen: voorstelAantal },
    correctie,
    extra: extraVerbruik(product, clienten.nu, afgenomen, prijs),
    pakket,
    inPakket: pakketInhoud(pakket, correctie?.instrumenten)
  }
}

export interface LijstInvoer {
  orgs: OrgRij[]
  clienten: ClientDag[]
  professionals: ProfRij[]
  correcties: Record<number, OrgCorrectie>
  onderwijsMappen: string[]
  tabel: Prijstabel
  keuze: PeriodeKeuze
  vandaag: string
}

const perOrg = <T extends { orgId: number }>(rijen: T[]): Map<number, T[]> => {
  const m = new Map<number, T[]>()
  for (const r of rijen) {
    const l = m.get(r.orgId)
    if (l) l.push(r)
    else m.set(r.orgId, [r])
  }
  return m
}

/** Alle regels, A–Z op naam. */
export function maakRegels(i: LijstInvoer): OrgRegel[] {
  const c = perOrg(i.clienten)
  const p = perOrg(i.professionals)
  return i.orgs
    .map((org) =>
      maakRegel({
        org,
        clienten: c.get(org.id) ?? [],
        professionals: p.get(org.id) ?? [],
        correctie: i.correcties[org.id] ?? null,
        onderwijsMappen: i.onderwijsMappen,
        tabel: i.tabel,
        keuze: i.keuze,
        vandaag: i.vandaag
      })
    )
    .sort((a, b) => a.naam.localeCompare(b.naam, 'nl', { sensitivity: 'base' }) || a.id - b.id)
}

export function maakDetail(regel: OrgRegel, afnames: AfnameRij[], keuze: PeriodeKeuze, mensen: OrgPersoon[] = []): OrgDetail {
  const eigenPeriode = keuze.soort === 'eigen'
  const waarschuwingen: string[] = []
  if (eigenPeriode && (regel.extra.soort === 'bedrag' || regel.extra.soort === 'geen-prijs')) waarschuwingen.push(INDICATIE)
  const instrumenten = telAfnames(afnames, regel.periode, regel.vorige)
  const opNaam = (a: OrgPersoon, b: OrgPersoon): number => a.naam.localeCompare(b.naam, 'nl', { sensitivity: 'base' }) || a.id - b.id
  return {
    regel,
    instrumenten,
    buitenPakket: buitenPakket(instrumenten, regel.inPakket),
    mensen: [...mensen].sort(opNaam),
    eigenPeriode,
    waarschuwingen
  }
}
