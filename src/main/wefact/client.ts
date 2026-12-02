// Koppeling met WeFact (https://api.mijnwefact.nl/v2/), op dezelfde manier als de administratie-app.
// Alleen deze acties mogen: debiteuren zoeken en ophalen, de productlijst, en een conceptfactuur aanmaken.
// Versturen, verwijderen of iets anders wijzigen kan via deze koppeling niet.
import type { Debiteur } from '../../shared/wefact'

export class WeFactFout extends Error {}

const TOEGESTAAN = new Set(['debtor:list', 'debtor:show', 'product:list', 'invoice:add'])
export const WEFACT_URL = 'https://api.mijnwefact.nl/v2/'

/** {InvoiceLines: [{Description: 'A'}]} wordt {'InvoiceLines[0][Description]': 'A'}. */
export function plat(waarde: unknown, voorvoegsel = ''): Record<string, string> {
  if (waarde === null || waarde === undefined) return {}
  if (typeof waarde !== 'object') return { [voorvoegsel]: String(waarde) }
  const uit: Record<string, string> = {}
  for (const [k, v] of Object.entries(waarde as Record<string, unknown>)) Object.assign(uit, plat(v, voorvoegsel ? `${voorvoegsel}[${k}]` : k))
  return uit
}

/** De WeFact-API-sleutel in de kluis: een vermelding met "WeFact" in de titel (hoofdletters maken niet uit), bij voorkeur met "API" erin. */
export function kiesWefactSleutel(vermeldingen: { title: string; password?: string; groupId?: string }[]): { sleutel: string; titel: string; groepId?: string } | null {
  const kandidaten = vermeldingen.filter((v) => /we\s*fact/i.test(v.title) && v.password?.trim())
  const beste = kandidaten.find((v) => /\bapi\b|api-?sleutel|api-?key/i.test(v.title)) ?? kandidaten[0]
  return beste ? { sleutel: beste.password!.trim(), titel: beste.title, groepId: beste.groupId } : null
}

export const GEEN_SLEUTEL =
  'Je hebt geen toegang tot de WeFact-sleutel in de kluis. Vraag de super admin om toegang tot de wachtwoordgroep waar "WeFact API" in staat. (Staat de sleutel nog nergens? Voeg dan bij Wachtwoorden een vermelding "WeFact API" toe met de API-sleutel uit WeFact > Instellingen > API in het wachtwoordveld.)'

type Rij = Record<string, unknown>
const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v)).trim()

function naarDebiteur(d: Rij): Debiteur {
  const persoon = [s(d.Initials), s(d.SurName)].filter(Boolean).join(' ')
  return {
    id: Number(d.Identifier),
    code: s(d.DebtorCode),
    naam: s(d.CompanyName) || persoon,
    contactpersoon: persoon,
    email: s(d.InvoiceEmailAddress) || s(d.EmailAddress),
    adres: s(d.Address),
    postcode: s(d.ZipCode),
    plaats: s(d.City),
    telefoon: s(d.PhoneNumber) || s(d.MobileNumber)
  }
}

export class WeFact {
  constructor(
    private readonly sleutel: string,
    private readonly url: string = process.env.ICARES_WEFACT_URL ?? WEFACT_URL,
    private readonly doFetch: typeof fetch = fetch
  ) {}

  async aanroep(controller: string, actie: string, params: Rij = {}): Promise<Rij> {
    if (!TOEGESTAAN.has(`${controller}:${actie}`)) throw new WeFactFout(`WeFact: ${controller}/${actie} is niet toegestaan vanuit het dashboard.`)
    const body = new URLSearchParams({ api_key: this.sleutel, controller, action: actie, ...plat(params) })
    let antwoord: Response
    try {
      antwoord = await this.doFetch(this.url, { method: 'POST', body, signal: AbortSignal.timeout(60000) })
    } catch (e) {
      throw new WeFactFout(`WeFact is niet bereikbaar (${e instanceof Error ? e.message : String(e)}).`)
    }
    if (antwoord.status === 403)
      throw new WeFactFout('WeFact weigert de verbinding. Waarschijnlijk staat het IP-adres van deze pc niet op de whitelist (WeFact > Instellingen > API > Whitelist).')
    if (antwoord.status !== 200) throw new WeFactFout(`WeFact gaf een onverwacht antwoord (HTTP ${antwoord.status}).`)
    const inhoud = (await antwoord.json().catch(() => ({}))) as Rij
    if (inhoud.status !== 'success') {
      const fouten = Array.isArray(inhoud.errors) ? (inhoud.errors as unknown[]).map(String) : ['onbekende fout']
      throw new WeFactFout(`WeFact: ${fouten.join('; ')}`)
    }
    const perUur = antwoord.headers.get('API-RateLimit-Remaining-Hour')
    if (perUur !== null && Number(perUur) < 20) throw new WeFactFout('De uurlimiet van de WeFact-API is bijna bereikt. Probeer het over een uur opnieuw.')
    return inhoud
  }

  async zoekDebiteuren(tekst: string): Promise<Debiteur[]> {
    const r = await this.aanroep('debtor', 'list', { searchfor: tekst.trim(), limit: 25, sort: 'CompanyName' })
    return ((r.debtors as Rij[] | undefined) ?? []).map(naarDebiteur)
  }

  async debiteur(id: number): Promise<Debiteur> {
    const r = await this.aanroep('debtor', 'show', { Identifier: id })
    return naarDebiteur((r.debtor as Rij | undefined) ?? {})
  }
}
