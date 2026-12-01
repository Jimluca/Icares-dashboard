// Prijstabellen samenvoegen en een nieuw jaar maken. Zuivere code.
import type { Jaarprijzen, Prijstabel } from './types'

const kopie = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T

/** Gedeelde prijzen gaan vóór de ingebouwde, per jaar en per product. */
export function samenvoegen(ingebouwd: Prijstabel, gedeeld: Prijstabel | null): Prijstabel {
  const jaren = new Map<number, Jaarprijzen>()
  for (const j of ingebouwd.jaren) jaren.set(j.jaar, kopie(j))
  for (const j of gedeeld?.jaren ?? []) {
    const bestaand = jaren.get(j.jaar)
    jaren.set(j.jaar, { jaar: j.jaar, producten: { ...(bestaand?.producten ?? {}), ...kopie(j.producten) } })
  }
  return {
    jaren: [...jaren.values()].sort((a, b) => a.jaar - b.jaar),
    ...(gedeeld?.bijgewerkt ? { bijgewerkt: gedeeld.bijgewerkt } : {})
  }
}

/** Bedragen vanaf € 5 op hele euro's, kleinere (bijv. per km) op hele centen. */
function verhoog(centen: number, factor: number): number {
  const nieuw = centen * factor
  return centen >= 500 ? Math.round(nieuw / 100) * 100 : Math.round(nieuw)
}

function verhoogAlles(x: unknown, factor: number): unknown {
  if (Array.isArray(x)) return x.map((v) => verhoogAlles(v, factor))
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>
    // Een Prijs: nieuw bedrag, WeFact-code wissen (een nieuw jaar krijgt nieuwe codes)
    if (typeof o.centen === 'number' && Object.keys(o).every((k) => k === 'centen' || k === 'wefact')) return { centen: verhoog(o.centen, factor) }
    const uit: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(o)) {
      if (k === 'index' && typeof v === 'number') uit[k] = Math.round(v * factor * 10000) / 10000
      else if (k === 'wefact') continue
      else uit[k] = verhoogAlles(v, factor)
    }
    return uit
  }
  return x
}

/** Controleert een prijstabel van buiten (scherm of gedeeld bestand) voordat die wordt opgeslagen. */
export function controleerPrijstabel(t: unknown): asserts t is Prijstabel {
  const tabel = t as Prijstabel
  if (!tabel || !Array.isArray(tabel.jaren)) throw new Error('De prijstabel is ongeldig (geen jaren).')
  const jaren = new Set<number>()
  for (const j of tabel.jaren) {
    if (!Number.isInteger(j.jaar) || j.jaar < 2000 || j.jaar > 2100) throw new Error(`Ongeldig jaar: ${String(j.jaar)}.`)
    if (jaren.has(j.jaar)) throw new Error(`Het jaar ${j.jaar} staat dubbel in de prijstabel.`)
    jaren.add(j.jaar)
    const loop = (x: unknown, waar: string): void => {
      if (Array.isArray(x)) return x.forEach((v, i) => loop(v, `${waar}[${i}]`))
      if (!x || typeof x !== 'object') return
      for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
        if (k === 'centen' && (!Number.isInteger(v) || (v as number) < 0)) throw new Error(`Ongeldig bedrag bij ${waar} (${j.jaar}).`)
        if (k === 'wefact' && v !== undefined && (typeof v !== 'string' || v.length > 40)) throw new Error(`Ongeldige WeFact-code bij ${waar} (${j.jaar}).`)
        loop(v, `${waar}.${k}`)
      }
    }
    loop(j.producten, 'prijzen')
  }
}

/** Maakt `naarJaar` als kopie van `vanJaar`, met alle bedragen `procent` hoger. */
export function nieuwJaar(t: Prijstabel, vanJaar: number, naarJaar: number, procent: number): Prijstabel {
  const bron = t.jaren.find((j) => j.jaar === vanJaar)
  if (!bron) throw new Error(`Er zijn geen prijzen voor ${vanJaar} om van uit te gaan.`)
  if (t.jaren.some((j) => j.jaar === naarJaar)) throw new Error(`${naarJaar} bestaat al. Pas de prijzen van dat jaar aan.`)
  if (!Number.isFinite(procent) || procent < -50 || procent > 100) throw new Error('Kies een percentage tussen -50 en 100.')
  const nieuw: Jaarprijzen = { jaar: naarJaar, producten: verhoogAlles(bron.producten, 1 + procent / 100) as Jaarprijzen['producten'] }
  return { ...kopie(t), jaren: [...kopie(t.jaren), nieuw].sort((a, b) => a.jaar - b.jaar) }
}
