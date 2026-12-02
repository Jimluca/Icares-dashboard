// De rekenhulp: van keuzes naar factuurregels en totalen, volgens de prijslijsten.
// Zuivere code zonder I/O; gebruikt door het scherm, de documenten en de WeFact-concepten.
import { IP_MODULES, productInfo } from './catalogus'
import type {
  BasisInhoud,
  Btw,
  BtwSoort,
  Keuze,
  PakketPrijzen,
  Prijs,
  Prijstabel,
  ProductPrijzen,
  Regel,
  StudyNiveau,
  Uitkomst
} from './types'

/** "€ 1.234,50" */
export function euroTekst(centen: number): string {
  const neg = centen < 0
  const abs = Math.abs(Math.round(centen))
  const euros = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${neg ? '- ' : ''}€ ${euros},${String(abs % 100).padStart(2, '0')}`
}

const aantal = (n: number | undefined): number => (Number.isFinite(n) && (n as number) > 0 ? Math.floor(n as number) : 0)

class Fout extends Error {}

/** Basisstaffel van Icares Study: prijs in hele euro's vóór indexering. */
function studyBasis(niveau: StudyNiveau, n: number): number {
  let c = 300
  for (let i = 2; i <= n; i++) {
    if (i <= 3) c += niveau === 'MBO' ? 100 : 150
    else if (i <= 8) c += 90
    else if (i <= 10) c += 80
    else if (i <= 20) c += 50
    else if (i <= 29) c += 30
    else if (i <= 88) c += 25
    else if (i <= 149) c += 20
    else if (i <= 219) c += 15
    else c += 10
  }
  return c
}

/** Prijs van n gekoppelde opleidingen: index × basisstaffel, afgerond op 10 cent (half naar boven). */
export function studyCenten(niveau: StudyNiveau, n: number, index: number): number {
  const idx = Math.round(index * 10000) // 1,03 -> 10300, zonder afrondingsfouten van kommagetallen
  const tienden = Math.floor((studyBasis(niveau, n) * idx + 500) / 1000)
  return tienden * 10
}

/** Kortingspercentage op de IPO-pakketprijs bij Quest: 10% per 100 leerlingen boven de 100, boven 1000 gratis. */
export function questKorting(leerlingen: number): number {
  if (leerlingen <= 100) return 0
  if (leerlingen > 1000) return 100
  return Math.floor((leerlingen - 1) / 100) * 10
}

function regel(omschrijving: string, n: number, prijs: Prijs, soort: BtwSoort): Regel {
  return { omschrijving, aantal: n, stukCenten: prijs.centen, bedragCenten: n * prijs.centen, wefact: prijs.wefact, btw: soort === '21' ? 21 : 0, btwSoort: soort }
}

/** De BTW-soort die bij de standaard van een product hoort. */
export const standaardSoort = (std: Btw): BtwSoort => (std === 21 ? '21' : 'vrijgesteld')

/** Teksten en WeFact-BTW-codes per BTW-soort. */
export const BTW_SOORTEN: Record<BtwSoort, { keuze: string; kort: string; tekst: string; wefact: string }> = {
  '21': { keuze: '21% BTW', kort: '21% BTW', tekst: '21% BTW', wefact: 'V21' },
  vrijgesteld: { keuze: 'Vrijgesteld van BTW (CRKBO)', kort: 'vrijgesteld', tekst: 'Vrijgesteld van BTW i.v.m. CRKBO-registratie', wefact: 'VNO' },
  eu: { keuze: '0% – verkoop binnen de EU (BTW verlegd)', kort: 'BTW verlegd (EU)', tekst: 'BTW verlegd (0%, verkoop binnen de EU)', wefact: 'VEU' },
  'buiten-eu': { keuze: '0% – verkoop buiten de EU', kort: '0% buiten EU', tekst: '0% BTW (verkoop buiten de EU)', wefact: 'VNONEU' }
}

function prijzenVoor(k: Keuze, t: Prijstabel): ProductPrijzen {
  const naam = productInfo(k.product).naam
  const p = t.jaren.find((j) => j.jaar === k.jaar)?.producten[k.product]
  if (!p) throw new Fout(`Voor ${k.jaar} is nog geen prijs voor ${naam} ingevuld.`)
  return p
}

// ---------- pakketten (Standaard, Light, Onderwijs, MEE, Solo) ----------

interface PakketBron {
  naam: string
  btw: Btw
  basis: Prijs
  basisInhoud: BasisInhoud
  groot?: Prijs
  compleet: Prijs
  instrument: Prijs
  module: Prijs
  skillsMatch: Prijs
}

/** Hoeveel gekozen instrumenten en modules er bovenop het Basispakket komen. */
function extraBijBasis(inhoud: BasisInhoud, instrumenten: string[], modules: string[]): { instr: number; mod: number } {
  let instr = instrumenten.filter((i) => !(inhoud.vast ?? []).includes(i))
  if (inhoud.eenVan?.length) {
    const gekozen = instr.filter((i) => inhoud.eenVan!.includes(i))
    if (gekozen.length > 0) instr = instr.filter((i) => i !== gekozen[0])
  }
  let mod = modules.length
  const vrij = inhoud.vrij ?? 0
  if (vrij > 0) {
    // Een module is duurder dan een instrument: laat een gekozen module een vrije plek innemen.
    const modInPakket = Math.min(mod, 1)
    mod -= modInPakket
    const instrInPakket = Math.min(instr.length, vrij - modInPakket)
    return { instr: instr.length - instrInPakket, mod }
  }
  return { instr: instr.length, mod }
}

function pakketRegels(k: Keuze, b: PakketBron, btw: BtwSoort, meldingen: string[]): Regel[] {
  const pakket = k.pakket ?? 'basis'
  const instrumenten = [...new Set(k.instrumenten ?? [])]
  const modules = [...new Set(k.modules ?? [])].filter((m) => (IP_MODULES as readonly string[]).includes(m))
  const regels: Regel[] = []
  if (pakket === 'groot' && !b.groot) throw new Fout(`${b.naam} heeft geen Groot pakket. Kies Basis of Compleet.`)

  if (pakket === 'basis') {
    regels.push(regel(`${b.naam} Basispakket`, 1, b.basis, btw))
    const extra = extraBijBasis(b.basisInhoud, instrumenten, modules)
    if (extra.instr) regels.push(regel('Extra instrument', extra.instr, b.instrument, btw))
    if (extra.mod) regels.push(regel('Extra module', extra.mod, b.module, btw))
    if (k.skillsMatch) regels.push(regel('Skills Match', 1, b.skillsMatch, btw))
    const nu = regels.reduce((s, r) => s + r.bedragCenten, 0)
    const groot = b.groot ? b.groot.centen + (k.skillsMatch ? b.skillsMatch.centen : 0) : Infinity
    const compleet = b.compleet.centen
    const beste = groot < compleet ? { naam: 'Groot pakket', prijs: groot } : { naam: 'Compleet pakket', prijs: compleet }
    if (beste.prijs < nu) meldingen.push(`Let op: ${beste.naam} is ${euroTekst(nu - beste.prijs)} goedkoper dan deze keuze.`)
  } else if (pakket === 'groot') {
    regels.push(regel(`${b.naam} Groot pakket`, 1, b.groot!, btw))
    if (k.skillsMatch) {
      regels.push(regel('Skills Match', 1, b.skillsMatch, btw))
      if (b.compleet.centen <= b.groot!.centen + b.skillsMatch.centen)
        meldingen.push(`Let op: Compleet pakket (met Skills Match) is ${euroTekst(b.groot!.centen + b.skillsMatch.centen - b.compleet.centen)} goedkoper.`)
    }
  } else {
    regels.push(regel(`${b.naam} Compleet pakket`, 1, b.compleet, btw))
  }
  return regels
}

function extraAccountRegels(k: Keuze, p: PakketPrijzen, btw: BtwSoort): Regel[] {
  const r: Regel[] = []
  const prof = aantal(k.extraProfessionals)
  if (prof) r.push(regel(k.product === 'ip-light' ? 'Extra professional account (10 cliënten)' : 'Extra professional account (100 cliënten)', prof, p.extraProfessional, btw))
  const x100 = aantal(k.extra100)
  // Extra verbruik: per overschrijding van 100 cliënten; zonder eigen prijs geldt de prijs van een extra professional
  if (x100) r.push(regel('Extra verbruik: overschrijding per 100 cliënten', x100, p.extra100 ?? p.extraProfessional, btw))
  const sets = aantal(k.beroepensets)
  if (sets && p.beroepenset) r.push(regel('Extra beroepenset (andere taal of land)', sets, p.beroepenset, btw))
  return r
}

function ipPakket(k: Keuze, p: PakketPrijzen, naam: string, meldingen: string[]): Regel[] {
  const btw: BtwSoort = k.btw ?? standaardSoort(p.btw)
  return [...pakketRegels(k, { naam, ...p }, btw, meldingen), ...extraAccountRegels(k, p, btw)]
}

function onderwijsVariant(k: Keuze, pp: ProductPrijzen): PakketPrijzen {
  if (pp.soort !== 'onderwijs') throw new Fout('Prijzen voor IP Onderwijs ontbreken.')
  const variant = k.variant ?? 'bestaand'
  const p = pp.varianten[variant]
  if (!p) throw new Fout(`Voor ${k.jaar} is nog geen prijs voor IP Onderwijs (${variant === 'nieuw' ? 'nieuwe klant' : 'bestaande klant'}) ingevuld.`)
  return p
}

// ---------- hoofdfunctie ----------

function regelsVoor(k: Keuze, t: Prijstabel, meldingen: string[]): Regel[] {
  const pp = prijzenVoor(k, t)
  const naam = productInfo(k.product).naam
  const btw = (std: Btw): BtwSoort => k.btw ?? standaardSoort(std)

  switch (pp.soort) {
    case 'pakket':
      return ipPakket(k, pp, naam, meldingen)

    case 'onderwijs':
      return ipPakket(k, onderwijsVariant(k, pp), naam, meldingen)

    case 'solo': {
      if (!k.staffel || !pp.staffels[k.staffel]) throw new Fout('Kies het aantal cliënten (12, 25 of 50).')
      const s = pp.staffels[k.staffel]
      return pakketRegels(k, { naam: `${naam} ${k.staffel} cliënten`, btw: pp.btw, basisInhoud: { vrij: 3 }, ...s }, btw(pp.btw), meldingen)
    }

    case 'vijf': {
      const soort = k.vijf ?? 'basis'
      if (soort === 'basis') {
        const instr = (k.instrumenten ?? []).length
        const mod = (k.modules ?? []).length
        if (mod > 1 || instr + mod > 3) throw new Fout('Bij Vijf Basis kies je 3 instrumenten, of 2 instrumenten en 1 module. Kies Compleet voor meer.')
      }
      const label = { enkel: 'Enkel (Beroepentest)', basis: 'Basis', compleet: 'Compleet' }[soort]
      return [regel(`${naam} ${label} (5 cliënten)`, 1, pp[soort], btw(pp.btw))]
    }

    case 'ipi': {
      const opties = k.opties ?? 0
      if (!Number.isInteger(opties) || opties < 0 || opties > 9) throw new Fout('Kies 0 tot en met 9 opties.')
      const n = aantal(k.clienten)
      if (!n) throw new Fout('Vul het aantal cliënten in.')
      const oms = opties === 0 ? 'Beroepentest' : `Beroepentest + ${opties} ${opties === 1 ? 'optie' : 'opties'}`
      return [regel(`${naam}: ${oms} (per cliënt)`, n, pp.perOpties[opties], btw(pp.btw))]
    }

    case 'quest': {
      const n = aantal(k.leerlingen)
      if (!n) throw new Fout('Vul het aantal leerlingen in.')
      const regels =
        n <= pp.startTot
          ? [regel(`${naam}: startbedrag (tot en met ${pp.startTot} leerlingen, ${n} leerlingen)`, 1, pp.start, btw(pp.btw))]
          : [regel(`${naam}: per leerling`, n, pp.perLeerling, btw(pp.btw))]
      if (k.metIpo) {
        const ipoKeuze: Keuze = { ...k.metIpo, jaar: k.jaar, product: 'ip-onderwijs', btw: k.btw ?? k.metIpo.btw }
        const ipo = ipPakket(ipoKeuze, onderwijsVariant(ipoKeuze, prijzenVoor(ipoKeuze, t)), productInfo('ip-onderwijs').naam, meldingen)
        regels.push(...ipo)
        const pct = questKorting(n)
        const pakketRegel = ipo[0]
        if (pct > 0) {
          const korting = Math.round((pakketRegel.bedragCenten * pct) / 100)
          regels.push({
            omschrijving: pct === 100 ? 'Korting Quest: IPO-pakket gratis (meer dan 1000 leerlingen)' : `Korting Quest: ${pct}% korting op het IPO-pakket`,
            aantal: 1,
            stukCenten: -korting,
            bedragCenten: -korting,
            btw: pakketRegel.btw,
            btwSoort: pakketRegel.btwSoort
          })
        }
      }
      return regels
    }

    case 'bundel': {
      const b = k.bundel ?? 'bundel'
      const combi = b === 'combi' || b === 'combi-mini'
      const instr = (k.instrumenten ?? []).length
      const mod = (k.modules ?? []).length
      if (!combi && instr + mod > 0) throw new Fout('Extra instrumenten en modules kan alleen bij een Combi-bundel (Skills Match met Beroepentest).')
      const label = {
        bundel: 'Bundel, testinzet voor 100 cliënten',
        mini: 'Mini Bundel, testinzet voor 20 cliënten',
        combi: 'Combi Bundel met Beroepentest, testinzet voor 100 cliënten',
        'combi-mini': 'Combi Mini Bundel met Beroepentest, testinzet voor 20 cliënten'
      }[b]
      const prijs = { bundel: pp.bundel, mini: pp.mini, combi: pp.combi, 'combi-mini': pp.combiMini }[b]
      const regels = [regel(`${naam} ${label}`, 1, prijs, btw(pp.btw))]
      if (instr) regels.push(regel('Extra instrument', instr, pp.instrument, btw(pp.btw)))
      if (mod) regels.push(regel('Extra module', mod, pp.module, btw(pp.btw)))
      return regels
    }

    case 'study': {
      const niveau = k.niveau
      if (!niveau) throw new Fout('Kies het niveau (MBO, HBO of WO).')
      const n = aantal(k.opleidingen)
      if (!n) throw new Fout('Vul het aantal gekoppelde opleidingen in.')
      if (n > pp.max[niveau]) throw new Fout(`Voor ${niveau} gaat de staffel tot maximaal ${pp.max[niveau]} opleidingen. Overleg een prijs voor meer.`)
      const c = studyCenten(niveau, n, pp.index)
      return [regel(`${naam} ${niveau}: ${n} gekoppelde ${n === 1 ? 'opleiding' : 'opleidingen'}`, 1, { centen: c, wefact: pp.wefact }, btw(pp.btw))]
    }

    case 'training': {
      if ((k.training ?? 'locatie') === 'locatie') {
        const r = [regel('Training Icares Professional incompany (± 3 uur)', 1, pp.incompany, btw(pp.btw))]
        const km = aantal(k.km)
        if (km) r.push(regel('Reiskosten trainer (km)', km, pp.perKm, btw(pp.btw)))
        return r
      }
      const n = aantal(k.personen)
      if (!n) throw new Fout('Vul het aantal personen in.')
      return [regel('Training Icares Professional bij Icares (per persoon)', n, pp.perPersoon, btw(pp.btw))]
    }
  }
}

export function bereken(k: Keuze, t: Prijstabel): Uitkomst {
  const meldingen: string[] = []
  try {
    const regels = regelsVoor(k, t, meldingen)
    const subtotaal = regels.reduce((s, r) => s + r.bedragCenten, 0)
    // BTW per tarief over het totaal van dat tarief (zoals WeFact)
    const per21 = regels.filter((r) => r.btw === 21).reduce((s, r) => s + r.bedragCenten, 0)
    const btwBedrag = Math.round((per21 * 21) / 100)
    return { regels, subtotaal, btwBedrag, totaal: subtotaal + btwBedrag, meldingen }
  } catch (e) {
    if (e instanceof Fout) return { regels: [], subtotaal: 0, btwBedrag: 0, totaal: 0, meldingen, fout: e.message }
    throw e
  }
}
