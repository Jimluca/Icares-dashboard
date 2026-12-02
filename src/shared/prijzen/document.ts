// Gegevens voor de Word-sjablonen (offertes en licenties) en welk sjabloon bij welk product hoort.
// De veldnamen staan ook in "Dashboard-sjablonen\LEESMIJ - velden.docx".
import { BTW_SOORTEN, euroTekst } from './bereken'
import { productInfo } from './catalogus'
import type { Keuze, Prijs, Prijstabel, ProductPrijzen, SoloStaffel, Uitkomst } from './types'

export type Soort = 'offerte' | 'licentie'

export interface Klantgegevens {
  /** Organisatienaam */
  naam: string
  /** Contactpersoon (t.a.v.) */
  aan: string
  /** Optioneel: tweede contactpersoon (t.a.v.) */
  aan2?: string
  adres: string
  postcode: string
  plaats: string
  telefoon: string
  email: string
  /** Debiteurcode in WeFact, als de klant daaruit komt */
  debiteurCode?: string
}

export interface Datums {
  datum: Date
  ingangsdatum: Date
  /** Alleen offertes; standaard een maand na de datum. */
  geldigTot?: Date
}

/** Wat het scherm vraagt om een offerte of licentie te maken. */
export interface DocumentOpdracht {
  soort: Soort
  keuze: Keuze
  klant: Klantgegevens
  /** jjjj-mm-dd */
  datum: string
  ingangsdatum: string
  geldigTot?: string
}

export interface DocumentResultaat {
  docx: string
  pdf?: string
  /** Bijv. als de PDF niet gemaakt kon worden; het Word-bestand staat er dan wel. */
  waarschuwing?: string
  klantmapNieuw: boolean
  /** Aantal tekstvakken waarin de letter kleiner is gemaakt zodat lange tekst past. */
  passend?: number
}

export const SJABLOON_MAP = 'Dashboard-sjablonen'
export const ALGEMENE_OFFERTE = 'algemeen-offerte.docx'

const combi = (k: Keuze): boolean => k.bundel === 'combi' || k.bundel === 'combi-mini'

/** Bestandsnaam van het sjabloon in `04 Offertes en contracten\Dashboard-sjablonen`, of null als er geen is. */
export function sjabloonVoor(k: Keuze, soort: Soort): string | null {
  if (soort === 'licentie') {
    switch (k.product) {
      case 'study':
      case 'training':
        return null
      case 'skills-match':
        return combi(k) ? 'licentie-skills-match-combi.docx' : 'licentie-skills-match.docx'
      default:
        return `licentie-${k.product}.docx`
    }
  }
  switch (k.product) {
    case 'ip-solo':
    case 'ip-light':
    case 'training':
      return `offerte-${k.product}.docx`
    case 'skills-match':
      return combi(k) ? 'offerte-skills-match-combi.docx' : 'offerte-skills-match.docx'
    default:
      return ALGEMENE_OFFERTE
  }
}

/** Waarom er geen sjabloon is (voor een uitgeschakelde knop). */
export function geenSjabloonReden(k: Keuze, soort: Soort): string | null {
  if (sjabloonVoor(k, soort)) return null
  return `Voor ${productInfo(k.product).naam} is er geen ${soort === 'licentie' ? 'licentie' : 'offerte'}sjabloon. Maak een offerte.`
}

const MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december']
export const lange_datum = (d: Date): string => `${d.getDate()} ${MAANDEN[d.getMonth()]} ${d.getFullYear()}`

/** Bedrag zoals in de sjablonen ("2150", "0,50"); zonder euroteken. */
export function prijsTekst(centen: number): string {
  return centen % 100 === 0 ? String(centen / 100) : (centen / 100).toFixed(2).replace('.', ',')
}

/** Bedrag met duizendtallen en centen ("2.930,00"), zonder euroteken. */
const bedrag = (centen: number): string => euroTekst(centen).replace('€ ', '')

function prijsVelden(pp: ProductPrijzen | undefined, k: Keuze): Record<string, string> {
  const v: Record<string, string> = {}
  const zet = (veld: string, p: Prijs | undefined): void => {
    v[veld] = p ? prijsTekst(p.centen) : 'n.v.t.'
  }
  if (!pp) return v
  switch (pp.soort) {
    case 'onderwijs':
      return prijsVelden(pp.varianten[k.variant ?? 'bestaand'] ?? pp.varianten.bestaand, k)
    case 'pakket':
      zet('P_Basis', pp.basis)
      zet('P_Groot', pp.groot)
      zet('P_Compleet', pp.compleet)
      zet('P_Instrument', pp.instrument)
      zet('P_Module', pp.module)
      zet('P_SkillsMatch', pp.skillsMatch)
      zet('P_ExtraProfessional', pp.extraProfessional)
      zet('P_Extra100', pp.extra100)
      zet('P_Beroepenset', pp.beroepenset)
      break
    case 'solo':
      for (const st of [12, 25, 50] as SoloStaffel[]) {
        const s = pp.staffels[st]
        zet(`P${st}_Basis`, s.basis)
        zet(`P${st}_Groot`, s.groot)
        zet(`P${st}_Compleet`, s.compleet)
        zet(`P${st}_Instrument`, s.instrument)
        zet(`P${st}_Module`, s.module)
        zet(`P${st}_SkillsMatch`, s.skillsMatch)
      }
      break
    case 'vijf':
      zet('P_Enkel', pp.enkel)
      zet('P_Basis', pp.basis)
      zet('P_Compleet', pp.compleet)
      break
    case 'ipi':
      pp.perOpties.forEach((p, i) => zet(`P_IPI${i}`, p))
      break
    case 'quest':
      zet('P_Start', pp.start)
      zet('P_PerLeerling', pp.perLeerling)
      break
    case 'bundel': {
      zet('P_Bundel', pp.bundel)
      zet('P_Mini', pp.mini)
      zet('P_Combi', pp.combi)
      zet('P_CombiMini', pp.combiMini)
      zet('P_Instrument', pp.instrument)
      zet('P_Module', pp.module)
      // Combi = Skills Match + Beroepentest; de sjablonen tonen beide delen
      const mini = k.bundel === 'combi-mini'
      const sm = mini ? pp.mini : pp.bundel
      zet('P_DeelSM', sm)
      zet('P_DeelBT', { centen: (mini ? pp.combiMini : pp.combi).centen - sm.centen })
      break
    }
    case 'training':
      zet('P_Incompany', pp.incompany)
      zet('P_PerKm', pp.perKm)
      zet('P_PerPersoon', pp.perPersoon)
      break
    case 'study':
      break
  }
  return v
}

function pakketTekst(k: Keuze): string {
  switch (k.product) {
    case 'ip-vijf':
      return { enkel: 'enkel (Beroepentest)', basis: 'basis', compleet: 'compleet' }[k.vijf ?? 'basis']
    case 'ipi': {
      const n = k.opties ?? 0
      return n === 0 ? 'Beroepentest' : `Beroepentest + ${n} ${n === 1 ? 'optie' : 'opties'}`
    }
    case 'skills-match':
      return { bundel: 'Bundel (100 cliënten)', mini: 'Mini Bundel (20 cliënten)', combi: 'Combi Bundel (100 cliënten)', 'combi-mini': 'Combi Mini Bundel (20 cliënten)' }[k.bundel ?? 'bundel']
    default:
      return { basis: 'basispakket', groot: 'groot pakket', compleet: 'compleet pakket' }[k.pakket ?? 'basis']
  }
}

function schooljaar(d: Date): string {
  const j = d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1
  return `${j}/${j + 1}`
}

/** Alle velden voor een sjabloon. Gooit als er niet gerekend kan worden. */
export function documentData(k: Keuze, u: Uitkomst, t: Prijstabel, klant: Klantgegevens, d: Datums, medewerker: string): Record<string, unknown> {
  if (u.fout) throw new Error(u.fout)
  const pp = t.jaren.find((j) => j.jaar === k.jaar)?.producten[k.product]
  const eind = new Date(d.ingangsdatum.getFullYear() + 1, d.ingangsdatum.getMonth(), d.ingangsdatum.getDate() - 1)
  const geldig = d.geldigTot ?? new Date(d.datum.getFullYear(), d.datum.getMonth() + 1, d.datum.getDate())
  const extraProf = u.regels.find((r) => r.omschrijving.startsWith('Extra professional'))
  const km = u.regels.find((r) => r.omschrijving.startsWith('Reiskosten'))
  const soorten = [...new Set(u.regels.map((r) => r.btwSoort))]
  const vrijgesteld = soorten.length === 1 && soorten[0] === 'vrijgesteld'
  return {
    // klant
    Klant: klant.naam,
    // Twee t.a.v.-personen komen samen op de plek van "Aan" en "Ter attentie van"
    Aan: [klant.aan.trim(), klant.aan2?.trim()].filter(Boolean).join(' en ') || klant.naam,
    Aan1: klant.aan.trim() || klant.naam,
    Aan2: klant.aan2?.trim() ?? '',
    Adres: klant.adres,
    Postcode: klant.postcode,
    Plaats: klant.plaats,
    Telefoon: klant.telefoon,
    Email: klant.email,
    // datums
    Datum: lange_datum(d.datum),
    Ingangsdatum: lange_datum(d.ingangsdatum),
    Einddatum: lange_datum(eind),
    GeldigTot: lange_datum(geldig),
    Jaar: String(k.jaar),
    Schooljaar: schooljaar(d.ingangsdatum),
    // keuze
    Product: productInfo(k.product).naam,
    Pakket: pakketTekst(k),
    // Voorwaarde: sjablonen met een pagina voor het basispakket en een voor groot/compleet (offerte IP Light)
    basispakket: k.pakket === 'basis',
    Staffel: k.staffel ? String(k.staffel) : '',
    Clienten: String(k.product === 'skills-match' ? (k.bundel === 'mini' || k.bundel === 'combi-mini' ? 20 : 100) : (k.clienten ?? '')),
    Leerlingen: String(k.leerlingen ?? ''),
    Opleidingen: String(k.opleidingen ?? ''),
    Niveau: k.niveau ?? '',
    Keuze: u.regels.map((r) => (r.aantal > 1 ? `${r.aantal} × ${r.omschrijving}` : r.omschrijving)).join(', '),
    N_ExtraProfessional: String(extraProf?.aantal ?? 0),
    // In de smalle vakken van de sjablonen: zelfde stijl als de prijzen ("500", "22,50")
    B_ExtraProfessional: prijsTekst(extraProf?.bedragCenten ?? 0),
    B_Km: prijsTekst(km?.bedragCenten ?? 0),
    // bedragen
    ...prijsVelden(pp, k),
    regels: u.regels.map((r) => ({ Omschrijving: r.omschrijving, Aantal: String(r.aantal), Stukprijs: bedrag(r.stukCenten), Bedrag: bedrag(r.bedragCenten) })),
    Totaal: bedrag(u.subtotaal),
    BTW_bedrag: bedrag(u.btwBedrag),
    Totaal_incl: bedrag(u.totaal),
    BTW_tekst: soorten.map((b) => BTW_SOORTEN[b].tekst).join(' / ') || '21% BTW',
    // Kort, voor de vaste BTW-regel in de offerteformats (O7a, O8)
    BTW_label: soorten.map((b) => (b === '21' ? 'BTW 21%' : b === 'vrijgesteld' ? 'BTW vrijgesteld' : b === 'eu' ? 'BTW verlegd' : 'BTW 0% (buiten EU)')).join(' / ') || 'BTW 21%',
    vrijgesteld,
    Medewerker: medewerker
  }
}
