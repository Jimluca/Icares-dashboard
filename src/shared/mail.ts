// Mailen vanuit het dashboard via Combell: typen en hulpjes die scherm en hoofdproces delen.
// Mailboxen: het gedeelde adres (support@) uit de kluis, plus het eigen adres dat een medewerker zelf koppelt (+).
import { productInfo } from './prijzen/catalogus'
import { lange_datum, type Klantgegevens, type Soort } from './prijzen/document'
import type { Keuze } from './prijzen/types'

/** Gedeelde mailboxen: staan in de kluis (gebruikersnaam = dit adres); iedereen met toegang tot die vermelding mag ze gebruiken. */
export const GEDEELDE_ADRESSEN = ['support@icares.nl']

/** Adressen die een medewerker zelf kan koppelen met de + in het mailvenster. */
export const MEDEWERKER_ADRESSEN = ['hans@icares.nl', 'karin@icares.nl', 'jordy@icares.nl', 'enzo@icares.nl', 'jim@icares.nl']

/** Id van een zelf gekoppelde mailbox (gedeelde mailboxen hebben het id van hun kluisvermelding). */
export const eigenId = (adres: string): string => `eigen:${adres.trim().toLowerCase()}`

/** Een mailbox zoals het scherm hem ziet (zonder wachtwoord). */
export interface Mailbox {
  /** Id van de kluisvermelding, of eigenId(adres) voor een zelf gekoppeld adres */
  id: string
  adres: string
  titel: string
  soort: 'gedeeld' | 'eigen'
}

export interface MailboxenView {
  mailboxen: Mailbox[]
  /** Adressen die deze gebruiker nog kan koppelen met de + */
  koppelbaar: string[]
  /** Zelf gekoppelde adressen die niet meer te openen zijn (bijv. na een wachtwoordreset): opnieuw koppelen */
  opnieuwKoppelen: string[]
  /** Laatst gekozen mailbox (id) van deze gebruiker op deze pc */
  laatsteVan?: string
  /** Handtekening per mailboxadres (van deze gebruiker op deze pc) */
  handtekeningen: Record<string, string>
  /** Naam van de ingelogde medewerker, voor de standaardhandtekening */
  naam: string
}

/** Wat het venster verstuurt. Adressen gescheiden door komma of puntkomma. */
export interface MailConcept {
  /** Id van de mailbox (kluisvermelding) */
  van: string
  aan: string
  cc?: string
  bcc?: string
  onderwerp: string
  tekst: string
  /** Volledige paden van de bijlagen */
  bijlagen: string[]
}

export interface MailUitkomst {
  /** Alle ontvangers (aan, cc en bcc) */
  ontvangers: string[]
  /** De kopie staat in de map Verzonden van de mailbox */
  kopieInVerzonden: boolean
  waarschuwing?: string
}

/** Een bijlage die in het venster getoond wordt. */
export interface MailBijlage {
  pad: string
  naam: string
  /** Meesturen (vinkje) */
  aan: boolean
  /** Bytes, als bekend */
  grootte?: number
}

/** Waarmee het venster opent. */
export interface MailStart {
  aan?: string
  cc?: string
  onderwerp?: string
  tekst?: string
  bijlagen?: MailBijlage[]
}

export const MAX_BIJLAGEN_BYTES = 20 * 1024 * 1024

const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/

/**
 * "a@b.nl; Jan <c@d.nl>, e@f.nl" → ['a@b.nl', 'c@d.nl', 'e@f.nl'].
 * Gooit bij een ongeldig adres, met dat adres in de melding.
 */
export function adressen(tekst: string | undefined): string[] {
  const uit: string[] = []
  for (const deel of (tekst ?? '').split(/[;,\n]/)) {
    const t = deel.trim()
    if (!t) continue
    const adres = (/<([^<>]+)>\s*$/.exec(t)?.[1] ?? t).trim()
    if (!EMAIL.test(adres)) throw new Error(`"${t}" is geen geldig e-mailadres.`)
    if (!uit.some((a) => a.toLowerCase() === adres.toLowerCase())) uit.push(adres)
  }
  return uit
}

/** Bestandsnaam uit een Windows- of Unix-pad. */
export const naamVan = (pad: string): string => pad.split(/[\\/]/).pop() ?? pad

/** Standaardhandtekening als de gebruiker er nog geen heeft ingesteld. */
export const standaardHandtekening = (naam: string): string => `Met vriendelijke groet,\n\n${naam}`

/** "Beste Jan en Piet," of "Geachte heer/mevrouw," zonder contactpersoon. */
export function aanhef(klant: Pick<Klantgegevens, 'aan' | 'aan2'>): string {
  const namen = [klant.aan?.trim(), klant.aan2?.trim()].filter(Boolean)
  return namen.length ? `Beste ${namen.join(' en ')},` : 'Geachte heer/mevrouw,'
}

/** Onderwerp en tekst voor het mailen van een offerte of licentie. De handtekening komt er in het venster onder. */
export function documentMail(
  soort: Soort,
  keuze: Keuze,
  klant: Klantgegevens,
  datums: { datum: string; ingangsdatum: string; geldigTot?: string }
): { onderwerp: string; tekst: string } {
  const product = productInfo(keuze.product).naam
  const d = (s: string | undefined): Date | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? '')
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
  }
  const naam = klant.naam.trim()
  if (soort === 'offerte') {
    const datum = d(datums.datum)
    const geldig = d(datums.geldigTot) ?? (datum ? new Date(datum.getFullYear(), datum.getMonth() + 1, datum.getDate()) : null)
    return {
      onderwerp: `Offerte ${product}${naam ? ` – ${naam}` : ''}`,
      tekst: [
        aanhef(klant),
        '',
        `Hierbij ontvangt u de offerte voor ${product}.${geldig ? ` De offerte is geldig tot ${lange_datum(geldig)}.` : ''}`,
        '',
        'Heeft u vragen? Neem dan gerust contact met mij op.',
        ''
      ].join('\n')
    }
  }
  const ingang = d(datums.ingangsdatum)
  return {
    onderwerp: `Licentie ${product}${naam ? ` – ${naam}` : ''}`,
    tekst: [
      aanhef(klant),
      '',
      `Hierbij ontvangt u de licentie voor ${product}${ingang ? `, met ingang van ${lange_datum(ingang)}` : ''}.`,
      '',
      'Heeft u vragen? Neem dan gerust contact met mij op.',
      ''
    ].join('\n')
  }
}

/**
 * Zet de handtekening onder de tekst, of vervangt de vorige handtekening (bij het wisselen van mailbox).
 * Staat de vorige handtekening niet (meer) onderaan, dan wordt de nieuwe eronder gezet.
 */
export function metHandtekening(tekst: string, nieuw: string, vorige?: string): string {
  let romp = tekst
  if (vorige && romp.trimEnd().endsWith(vorige.trimEnd())) romp = romp.trimEnd().slice(0, -vorige.trimEnd().length)
  romp = romp.replace(/\s+$/, '')
  if (!nieuw.trim()) return romp ? `${romp}\n` : ''
  return romp ? `${romp}\n\n${nieuw}` : nieuw
}
