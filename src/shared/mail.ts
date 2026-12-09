// Mailen vanuit het dashboard via Combell: typen en hulpjes die scherm en hoofdproces delen.
// Mailboxen: het gedeelde adres (support@) uit de kluis, plus het eigen adres dat een medewerker zelf koppelt (+).
import { productInfo } from './prijzen/catalogus'
import { lange_datum, type Klantgegevens, type Soort } from './prijzen/document'
import type { Keuze } from './prijzen/types'

/** Gedeelde mailboxen: staan in de kluis (gebruikersnaam = dit adres); iedereen met toegang tot die vermelding mag ze gebruiken. */
export const GEDEELDE_ADRESSEN = ['support@icares.nl', 'facturen@icares.nl']

/** Adressen die een medewerker zelf kan koppelen met de + in het mailvenster. */
export const MEDEWERKER_ADRESSEN = ['hans@icares.nl', 'karin@icares.nl', 'jordy@icares.nl', 'enzo@icares.nl', 'jim-luca@icares.com']

/** Het kopje Mails in het menu: per naam de mailbox; klik je op een naam die nog niet gekoppeld is, dan kun je hem koppelen. */
export const MAIL_MENU: { naam: string; adres: string }[] = [
  { naam: 'Jim', adres: 'jim-luca@icares.com' },
  { naam: 'Hans', adres: 'hans@icares.nl' },
  { naam: 'Karin', adres: 'karin@icares.nl' },
  { naam: 'Jordy', adres: 'jordy@icares.nl' },
  { naam: 'Enzo', adres: 'enzo@icares.nl' },
  { naam: 'Support', adres: 'support@icares.nl' },
  { naam: 'Facturen', adres: 'facturen@icares.nl' }
]

/** Zelf te koppelen (met het eigen wachtwoord, alleen voor jou bewaard): de medewerkers, en support@ en facturen@ als die niet in de kluis staan. */
export const KOPPELBARE_ADRESSEN = [...MEDEWERKER_ADRESSEN, ...GEDEELDE_ADRESSEN]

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
  /** Bij een antwoord: de mail waarop gereageerd wordt (voor In-Reply-To/References, zodat het een gesprek blijft) */
  antwoordOp?: { messageId: string; references?: string }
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
  /** Mailbox (id) die bij Van klaar moet staan, bijv. die waarin de beantwoorde mail binnenkwam */
  van?: string
  aan?: string
  cc?: string
  onderwerp?: string
  tekst?: string
  bijlagen?: MailBijlage[]
  /** Het oorspronkelijke bericht bij beantwoorden/doorsturen; komt onder de tekst en de handtekening */
  citaat?: string
  antwoordOp?: { messageId: string; references?: string }
}

// ---------- inbox ----------

/** Een mail in de lijst van de inbox. */
export interface MailKop {
  uid: number
  van: string
  vanAdres: string
  onderwerp: string
  /** ISO */
  datum: string
  gelezen: boolean
  bijlagen: boolean
}

/** Melding van het hoofdproces na een controle van een gedeelde mailbox (support@). */
export interface MailStatus {
  mailboxId: string
  adres: string
  ongelezen: number
  /** Nieuwe mails sinds de vorige controle (leeg = alleen de teller bijwerken) */
  nieuw: MailKop[]
  /** Meldingen staan aan voor deze gebruiker (anders alleen de teller) */
  melden: boolean
}

/** Verzoek om de pagina Mail te openen op een mailbox (en eventueel een mail), bijv. na een klik op een melding. */
export interface MailVerzoek {
  mailboxId?: string
  /** Vanuit het menu Mails: deze mailbox (of koppelen als hij er nog niet is) */
  adres?: string
  uid?: number
  /** Volgnummer, zodat hetzelfde verzoek nog een keer kan */
  nr: number
}

export interface InboxView {
  koppen: MailKop[]
  /** Aantal mails in de inbox */
  totaal: number
  ongelezen: number
}

export interface MailInhoudBijlage {
  /** Deelnummer in de mail (om hem op te halen) */
  deel: string
  naam: string
  grootte: number
  type: string
}

/** Een geopende mail. */
export interface MailInhoud {
  uid: number
  van: string
  vanAdres: string
  aan: string[]
  cc: string[]
  /** Reply-To, anders leeg */
  antwoordAan: string[]
  onderwerp: string
  /** ISO */
  datum: string
  tekst: string
  html?: string
  bijlagen: MailInhoudBijlage[]
  messageId?: string
  references?: string
}

export type AntwoordSoort = 'beantwoorden' | 'allen' | 'doorsturen'

/** HTML-mail als platte tekst (voor het citaat bij beantwoorden/doorsturen). */
export function htmlNaarTekst(html: string): string {
  const entiteiten: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return Number.isFinite(n) ? String.fromCodePoint(n) : m
      }
      return entiteiten[e.toLowerCase()] ?? m
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** "2 december 2026 14:05" */
export const datumTijd = (iso: string): string => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : `${lange_datum(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const naamEnAdres = (naam: string, adres: string): string => (naam && naam !== adres ? `${naam} <${adres}>` : adres)

/** Wat het mailvenster krijgt bij Beantwoorden, Allen beantwoorden of Doorsturen. `eigenAdres`: de mailbox zelf (niet aan jezelf mailen). */
export function antwoordStart(m: MailInhoud, soort: AntwoordSoort, eigenAdres: string, mailboxId?: string): MailStart {
  const eigen = eigenAdres.trim().toLowerCase()
  const tekst = (m.tekst.trim() || (m.html ? htmlNaarTekst(m.html) : '')).replace(/\r\n/g, '\n')
  const zonder = (lijst: string[]): string[] => lijst.filter((a, i) => a && a.toLowerCase() !== eigen && lijst.findIndex((x) => x.toLowerCase() === a.toLowerCase()) === i)
  const onderwerp = m.onderwerp.trim()
  if (soort === 'doorsturen') {
    return {
      van: mailboxId,
      onderwerp: /^(fw|fwd|doorst)\s*:/i.test(onderwerp) ? onderwerp : `Fw: ${onderwerp}`,
      citaat: [
        '---------- Doorgestuurd bericht ----------',
        `Van: ${naamEnAdres(m.van, m.vanAdres)}`,
        `Datum: ${datumTijd(m.datum)}`,
        `Onderwerp: ${onderwerp}`,
        `Aan: ${m.aan.join(', ')}`,
        ...(m.cc.length ? [`Cc: ${m.cc.join(', ')}`] : []),
        '',
        tekst
      ].join('\n')
    }
  }
  const afzender = m.antwoordAan.length ? m.antwoordAan : [m.vanAdres]
  const aan = soort === 'allen' ? zonder([...afzender, ...m.aan]) : zonder(afzender)
  const cc = soort === 'allen' ? zonder(m.cc).filter((a) => !aan.some((x) => x.toLowerCase() === a.toLowerCase())) : []
  return {
    van: mailboxId,
    aan: (aan.length ? aan : afzender).join('; '),
    cc: cc.length ? cc.join('; ') : undefined,
    onderwerp: /^(re|antw|aw)\s*:/i.test(onderwerp) ? onderwerp : `Re: ${onderwerp}`,
    citaat: `Op ${datumTijd(m.datum)} schreef ${naamEnAdres(m.van, m.vanAdres)}:\n${tekst
      .split('\n')
      .map((r) => `> ${r}`)
      .join('\n')}`,
    antwoordOp: m.messageId ? { messageId: m.messageId, references: m.references } : undefined
  }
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
