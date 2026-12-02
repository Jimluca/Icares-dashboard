// Periodes rekenen: licentiejaar, eigen periode en de periode ervoor. Zuivere code.
// Alle datums als 'YYYY-MM-DD'; een Periode loopt van `van` tot (niet t/m) `tot`.
import type { Periode, PeriodeKeuze } from './types'

const RE = /^(\d{4})-(\d{2})-(\d{2})$/
const pad = (n: number, l = 2): string => String(n).padStart(l, '0')

export function isDag(s: unknown): s is string {
  if (typeof s !== 'string') return false
  const m = RE.exec(s)
  if (!m) return false
  const [j, mnd, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(Date.UTC(j, mnd - 1, d))
  return j >= 1900 && dt.getUTCFullYear() === j && dt.getUTCMonth() === mnd - 1 && dt.getUTCDate() === d
}

function ontleed(dag: string): { j: number; m: number; d: number } {
  if (!isDag(dag)) throw new Error(`Ongeldige datum: ${dag}`)
  const [j, m, d] = dag.split('-').map(Number)
  return { j, m, d }
}

const naarDag = (dt: Date): string => `${pad(dt.getUTCFullYear(), 4)}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`

export function plusDagen(dag: string, n: number): string {
  const { j, m, d } = ontleed(dag)
  return naarDag(new Date(Date.UTC(j, m - 1, d + n)))
}

/** Aantal dagen van a tot b (b − a). */
export function dagenTussen(a: string, b: string): number {
  const x = ontleed(a)
  const y = ontleed(b)
  return Math.round((Date.UTC(y.j, y.m - 1, y.d) - Date.UTC(x.j, x.m - 1, x.d)) / 86_400_000)
}

const dagenInMaand = (j: number, m: number): number => new Date(Date.UTC(j, m, 0)).getUTCDate()

/** De verjaardag van `start` in `jaar`; 29 februari wordt 28 februari in een gewoon jaar. */
export function verjaardag(start: string, jaar: number): string {
  const { m, d } = ontleed(start)
  return `${pad(jaar, 4)}-${pad(m)}-${pad(Math.min(d, dagenInMaand(jaar, m)))}`
}

/** Vandaag volgens de klok van deze pc (niet UTC). */
export function vandaagLokaal(nu = new Date()): string {
  return `${pad(nu.getFullYear(), 4)}-${pad(nu.getMonth() + 1)}-${pad(nu.getDate())}`
}

export interface Periodes {
  nu: Periode
  vorig: Periode
}

/** Het licentiejaar waarin `vandaag` valt, en het jaar ervoor. Zonder (geldige) startdatum: het kalenderjaar. */
export function licentiejaar(start: string | null, vandaag: string): Periodes {
  const jv = ontleed(vandaag).j
  if (!start || !isDag(start)) {
    return { nu: { van: `${jv}-01-01`, tot: `${jv + 1}-01-01` }, vorig: { van: `${jv - 1}-01-01`, tot: `${jv}-01-01` } }
  }
  let j = jv
  if (verjaardag(start, j) > vandaag) j--
  return {
    nu: { van: verjaardag(start, j), tot: verjaardag(start, j + 1) },
    vorig: { van: verjaardag(start, j - 1), tot: verjaardag(start, j) }
  }
}

/**
 * Zelf gekozen periode (`tot` inclusief). De vorige periode ligt direct ervoor en is even lang:
 * bij hele maanden (bijv. een heel jaar of kwartaal) evenveel maanden, anders evenveel dagen.
 */
export function eigenPeriode(van: string, totInclusief: string): Periodes {
  if (!isDag(van) || !isDag(totInclusief)) throw new Error('Vul een geldige datum in bij "van" en "tot".')
  if (van > totInclusief) throw new Error('De datum "van" ligt na de datum "tot".')
  const tot = plusDagen(totInclusief, 1)
  const a = ontleed(van)
  const b = ontleed(tot)
  if (a.d === 1 && b.d === 1) {
    const maanden = (b.j - a.j) * 12 + (b.m - a.m)
    const begin = new Date(Date.UTC(a.j, a.m - 1 - maanden, 1))
    return { nu: { van, tot }, vorig: { van: naarDag(begin), tot: van } }
  }
  const lengte = dagenTussen(van, tot)
  return { nu: { van, tot }, vorig: { van: plusDagen(van, -lengte), tot: van } }
}

export function periodesVoor(keuze: PeriodeKeuze, org: { licentieStart: string | null }, vandaag: string): Periodes {
  return keuze.soort === 'eigen' ? eigenPeriode(keuze.van, keuze.tot) : licentiejaar(org.licentieStart, vandaag)
}

// ---------- periodes in woorden (voor het scherm) ----------

const MAANDEN = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']

/** 'YYYY-MM-DD' → '1-3-2026' */
export function datumTekst(dag: string): string {
  const { j, m, d } = ontleed(dag)
  return `${d}-${m}-${j}`
}

/** Met de laatste dag erbij: "1-3-2026 t/m 28-2-2027". */
export function periodeTekst(p: Periode): string {
  return `${datumTekst(p.van)} t/m ${datumTekst(plusDagen(p.tot, -1))}`
}

/**
 * Korte naam voor in kolomkoppen en "t.o.v.":
 * - precies een kalenderjaar: "2026"
 * - hele maanden: "aug 2025 – jul 2026", "jan – mrt 2026" of "mei 2026"
 * - anders de datums: "10-1-2026 t/m 19-1-2026"
 */
export function periodeNaam(p: Periode): string {
  const a = ontleed(p.van)
  const b = ontleed(p.tot)
  if (a.d !== 1 || b.d !== 1) return periodeTekst(p)
  if (a.m === 1 && b.m === 1 && b.j === a.j + 1) return String(a.j)
  const laatste = ontleed(plusDagen(p.tot, -1))
  const begin = MAANDEN[a.m - 1]
  const eind = MAANDEN[laatste.m - 1]
  if (a.j === laatste.j && a.m === laatste.m) return `${begin} ${a.j}`
  if (a.j === laatste.j) return `${begin} – ${eind} ${a.j}`
  return `${begin} ${a.j} – ${eind} ${laatste.j}`
}

/** Controleert een periodekeuze die van buiten komt (IPC). */
export function controleerKeuze(k: unknown): PeriodeKeuze {
  const x = k as { soort?: unknown; van?: unknown; tot?: unknown } | null
  if (x?.soort === 'licentiejaar') return { soort: 'licentiejaar' }
  if (x?.soort === 'eigen' && typeof x.van === 'string' && typeof x.tot === 'string') {
    eigenPeriode(x.van, x.tot)
    if (dagenTussen(x.van, x.tot) > 3660) throw new Error('Kies een periode van hoogstens 10 jaar.')
    return { soort: 'eigen', van: x.van, tot: x.tot }
  }
  throw new Error('Ongeldige periode.')
}
