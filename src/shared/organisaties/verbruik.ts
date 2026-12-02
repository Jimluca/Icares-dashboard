// Tellen per periode, stijging/daling en extra verbruik boven het afgenomen aantal. Zuivere code.
import type { Prijstabel } from '../prijzen/types'
import { instrumentInfo } from './instrumenten'
import { plusDagen } from './periode'
import type { AfnameRij, ClientDag, ExtraVerbruik, InstrumentTelling, OrgProduct, Periode, ProfRij, Telling } from './types'

const binnen = (dag: string | null, p: Periode): boolean => !!dag && dag >= p.van && dag < p.tot

/** Nieuwe cliëntaccounts in de periode (rijen van één organisatie). */
export function telClienten(dagen: ClientDag[], p: Periode): number {
  let n = 0
  for (const d of dagen) if (binnen(d.dag, p)) n += d.aantal
  return n
}

/**
 * Professionalaccounts op de einddatum: aangemaakt vóór de peildatum en toen nog niet verwijderd.
 * Ligt het einde in de toekomst, dan telt de stand van vandaag.
 */
export function telProfessionals(rijen: ProfRij[], p: Periode, vandaag: string): number {
  const morgen = plusDagen(vandaag, 1)
  const peil = p.tot > morgen ? morgen : p.tot
  return rijen.filter((r) => r.aangemaakt < peil && (!r.verwijderd || r.verwijderd >= peil)).length
}

export interface Verandering {
  verschil: number
  /** Afgerond op hele procenten; null als het vorige aantal 0 was. */
  procent: number | null
  soort: 'stijging' | 'daling' | 'gelijk' | 'nieuw'
}

export function verandering(t: Telling): Verandering {
  const verschil = t.nu - t.vorig
  if (t.vorig === 0) return { verschil, procent: null, soort: t.nu > 0 ? 'nieuw' : 'gelijk' }
  const procent = Math.round((verschil / t.vorig) * 100) || 0
  return { verschil, procent, soort: verschil > 0 ? 'stijging' : verschil < 0 ? 'daling' : 'gelijk' }
}

/** Producten met een prijs voor extra verbruik, met de standaardprijs (centen) als de prijstabel er geen heeft. */
const MET_EXTRA: Partial<Record<OrgProduct, number>> = {
  'ip-standaard': 25000,
  'ip-light': 25000,
  'ip-onderwijs': 15000,
  'ip-mee': 15000
}

export interface PrijsExtra {
  centen: number
  uitleg: string
}

/**
 * Prijs voor 100 extra cliënten. Jaar: het gevraagde jaar, anders het dichtstbijzijnde eerdere jaar,
 * anders het eerste jaar. Zonder prijs in de tabel: de standaardprijs. Andere producten: null.
 */
export function prijsExtra100(tabel: Prijstabel, product: OrgProduct, jaar: number): PrijsExtra | null {
  const standaard = MET_EXTRA[product]
  if (standaard === undefined) return null
  const jaren = [...tabel.jaren].sort((a, b) => a.jaar - b.jaar)
  const j = jaren.find((x) => x.jaar === jaar) ?? [...jaren].reverse().find((x) => x.jaar < jaar) ?? jaren[0]
  const p = j?.producten[product as keyof typeof j.producten]
  let centen: number | undefined
  if (p?.soort === 'pakket') centen = p.extra100?.centen
  else if (p?.soort === 'onderwijs') centen = (p.varianten.bestaand?.extra100 ?? p.varianten.nieuw?.extra100)?.centen
  if (j && centen !== undefined) return { centen, uitleg: `prijstabel ${j.jaar}` }
  return { centen: standaard, uitleg: 'standaardprijs (staat niet in de prijstabel)' }
}

/** Extra verbruik: elke begonnen 100 cliënten boven het afgenomen aantal. */
export function extraVerbruik(product: OrgProduct | null, clienten: number, afgenomen: number | null, prijs: PrijsExtra | null): ExtraVerbruik {
  if (product === 'ip-solo' || product === 'ip-vijf') {
    if (afgenomen === null) return { soort: 'geen-afgenomen' }
    return { soort: 'geen-prijs', clienten, afgenomen, teVeel: Math.max(0, clienten - afgenomen) }
  }
  if (!product || MET_EXTRA[product] === undefined || !prijs) return { soort: 'nvt' }
  if (afgenomen === null) return { soort: 'geen-afgenomen' }
  const teVeel = Math.max(0, clienten - afgenomen)
  const keer = Math.ceil(teVeel / 100)
  return { soort: 'bedrag', clienten, afgenomen, teVeel, keer, prijsCenten: prijs.centen, bedragCenten: keer * prijs.centen, prijsUitleg: prijs.uitleg }
}

/** Afnames per instrument: gestart en afgerond, in deze en de vorige periode. Begeleidingsinstrumenten eerst. */
export function telAfnames(rijen: AfnameRij[], nu: Periode, vorig: Periode): InstrumentTelling[] {
  const per = new Map<string, InstrumentTelling>()
  for (const r of rijen) {
    let t = per.get(r.type)
    if (!t) {
      const info = instrumentInfo(r.type)
      t = { type: r.type, naam: info.naam, begeleiding: info.begeleiding, gestart: { nu: 0, vorig: 0 }, afgerond: { nu: 0, vorig: 0 } }
      per.set(r.type, t)
    }
    if (binnen(r.gestart, nu)) t.gestart.nu++
    if (binnen(r.gestart, vorig)) t.gestart.vorig++
    if (binnen(r.afgerond, nu)) t.afgerond.nu++
    if (binnen(r.afgerond, vorig)) t.afgerond.vorig++
  }
  return [...per.values()]
    .filter((t) => t.gestart.nu + t.gestart.vorig + t.afgerond.nu + t.afgerond.vorig > 0)
    .sort((a, b) => Number(b.begeleiding) - Number(a.begeleiding) || a.naam.localeCompare(b.naam, 'nl'))
}
