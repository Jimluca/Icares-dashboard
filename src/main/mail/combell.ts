// Mailen via Combell: versturen met SMTP en een kopie in de map Verzonden zetten met IMAP, zodat de mail ook in
// Outlook bij Verzonden items staat. Wachtwoorden blijven in het hoofdproces.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'
import MailComposer from 'nodemailer/lib/mail-composer'
import { adressen, eigenId, GEDEELDE_ADRESSEN, MAX_BIJLAGEN_BYTES, naamVan, type Mailbox, type MailConcept, type MailUitkomst } from '../../shared/mail'
import type { Entry } from '../../shared/types'

export const SMTP_HOST = 'smtp-auth.mailprotect.be'
export const IMAP_HOST = 'imap.mailprotect.be'

export interface MailboxLogin extends Mailbox {
  user: string
  pass: string
}

/** De kluisvermelding van de support@-mailbox, zoals de IPI-facturen die ook gebruiken (titel begint hiermee). */
export const SUPPORT_KLUISTITEL = 'support@icares.nl webmail'

/** Logins die geen mailbox zijn, ook al is de gebruikersnaam een mailadres (bijv. het Combell Control Panel). */
const GEEN_MAILBOX = /control\s*panel|my\.?combell|beheer|klantenzone|portal/i

/**
 * De gedeelde mailboxen uit de kluis (alleen de adressen in GEDEELDE_ADRESSEN, zoals support@). Per adres één vermelding,
 * gekozen zoals de IPI-facturen dat doen: eerst `voorkeur` (de SMTP-vermelding uit de IPI-instellingen), dan de
 * vermelding met titel "support@icares.nl webmail", dan een andere vermelding met dat adres als gebruikersnaam en "mail"
 * in de titel, dan de rest. Een Control Panel-login telt nooit als mailbox.
 */
export function gedeeldeMailboxen(vermeldingen: Entry[], voorkeur?: string): MailboxLogin[] {
  const ipi = (e: Entry): boolean => e.id === voorkeur || e.title.trim().toLowerCase().startsWith(SUPPORT_KLUISTITEL)
  const adresVan = (e: Entry): string | null => {
    const u = (e.username ?? '').trim().toLowerCase()
    if (GEDEELDE_ADRESSEN.includes(u)) return u
    return ipi(e) ? 'support@icares.nl' : null // de IPI-vermelding is support@, ook met een andere gebruikersnaam
  }
  const rang = (e: Entry): number => (e.id === voorkeur ? 0 : ipi(e) ? 1 : /mail/i.test(e.title) ? 2 : 3)
  const kandidaten = vermeldingen
    .filter((e) => !!e.password && !!e.username?.trim() && adresVan(e) !== null && (e.id === voorkeur || !GEEN_MAILBOX.test(e.title)))
    .sort((a, b) => rang(a) - rang(b) || a.title.localeCompare(b.title))
  const uit: MailboxLogin[] = []
  for (const e of kandidaten) {
    const adres = adresVan(e)!
    if (!uit.some((m) => m.adres === adres)) uit.push({ id: e.id, adres, titel: e.title, soort: 'gedeeld', user: e.username!.trim(), pass: e.password! })
  }
  return uit.sort((a, b) => GEDEELDE_ADRESSEN.indexOf(a.adres) - GEDEELDE_ADRESSEN.indexOf(b.adres))
}

/** Een zelf gekoppelde mailbox (het wachtwoord is al ontsleuteld). */
export const eigenMailbox = (adres: string, pass: string): MailboxLogin => {
  const a = adres.trim().toLowerCase()
  return { id: eigenId(a), adres: a, titel: 'Eigen mailbox', soort: 'eigen', user: a, pass }
}

/** Controleert of inloggen op de mailserver lukt (bij het koppelen). Gooit met een leesbare melding als het niet lukt. */
export async function controleerLogin(box: MailboxLogin, transport?: { verify(): Promise<unknown>; close?(): void }): Promise<void> {
  const t = transport ?? nodemailer.createTransport({ host: SMTP_HOST, port: 465, secure: true, auth: { user: box.user, pass: box.pass }, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 30000 })
  try {
    await t.verify()
  } catch (e) {
    throw smtpFout(e, box)
  } finally {
    t.close?.()
  }
}

export interface BijlageInfo {
  pad: string
  naam: string
  grootte: number
}

/** Controleert de bijlagen: bestaan, mogen (zie `mag`) en samen niet te groot. */
export function controleerBijlagen(paden: string[], mag: (pad: string) => boolean): BijlageInfo[] {
  const uit: BijlageInfo[] = []
  for (const p of paden) {
    const pad = path.resolve(String(p))
    if (uit.some((b) => b.pad.toLowerCase() === pad.toLowerCase())) continue
    if (!mag(pad)) throw new Error(`Deze bijlage mag niet mee: ${naamVan(pad)}. Kies het bestand met "Bestand toevoegen…".`)
    let st: fs.Stats
    try {
      st = fs.statSync(pad)
    } catch {
      throw new Error(`Bijlage niet gevonden: ${pad}`)
    }
    if (!st.isFile()) throw new Error(`Geen bestand: ${pad}`)
    uit.push({ pad, naam: naamVan(pad), grootte: st.size })
  }
  const totaal = uit.reduce((s, b) => s + b.grootte, 0)
  if (totaal > MAX_BIJLAGEN_BYTES) throw new Error(`De bijlagen zijn samen ${(totaal / 1024 / 1024).toFixed(1)} MB; dat is meer dan ${MAX_BIJLAGEN_BYTES / 1024 / 1024} MB.`)
  return uit
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** De tekst als eenvoudige HTML (zelfde regels, links klikbaar), zodat de mail er bij de ontvanger gewoon uitziet. */
export function htmlVan(tekst: string): string {
  const body = esc(tekst)
    .replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`)
    .replace(/\r?\n/g, '<br>\n')
  return `<!doctype html><html><head><meta charset="utf-8"></head><body style="font-family:Calibri,Arial,sans-serif;font-size:11pt">${body}</body></html>`
}

export interface Bericht {
  van: { naam: string; adres: string }
  aan: string[]
  cc: string[]
  bcc: string[]
  onderwerp: string
  tekst: string
  bijlagen: BijlageInfo[]
  messageId: string
  datum: Date
  /** Bij een antwoord: Message-ID van de oorspronkelijke mail en de References-keten */
  inReplyTo?: string
  references?: string[]
}

/** Alleen echte Message-ID's ("<…@…>"), zonder regeleinden; de rest valt weg. */
export function messageIds(s: string | undefined): string[] {
  return (String(s ?? '').match(/<[^<>\s]+@[^<>\s]+>/g) ?? []).slice(-20)
}

/** Het bericht als RFC 822-bytes. `metBcc`: de Bcc-kop blijft staan (voor de kopie in Verzonden, nooit voor het versturen). */
export async function bouwBericht(b: Bericht, metBcc: boolean): Promise<Buffer> {
  // Overal CRLF: mailservers weigeren soms losse LF-regeleinden
  const crlf = (s: string): string => s.replace(/\r?\n/g, '\r\n')
  const node = new MailComposer({
    from: { name: b.van.naam, address: b.van.adres },
    to: b.aan,
    cc: b.cc.length ? b.cc : undefined,
    bcc: b.bcc.length ? b.bcc : undefined,
    subject: b.onderwerp,
    text: crlf(b.tekst),
    html: crlf(htmlVan(b.tekst)),
    attachments: b.bijlagen.map((x) => ({ filename: x.naam, path: x.pad })),
    messageId: b.messageId,
    date: b.datum,
    inReplyTo: b.inReplyTo,
    references: b.references?.length ? b.references : undefined,
    xMailer: 'Icares Dashboard'
  }).compile()
  node.keepBcc = metBcc
  return node.build()
}

/** De map Verzonden: eerst op de vlag \Sent van de server, anders op een bekende naam. */
export function kiesVerzonden(lijst: { path: string; specialUse?: string }[]): string | null {
  const su = lijst.find((m) => m.specialUse === '\\Sent')
  if (su) return su.path
  const namen = ['sent', 'sent items', 'sent messages', 'verzonden', 'verzonden items', 'verzonden berichten']
  const kaal = (p: string): string => p.toLowerCase().replace(/^inbox[./]/, '')
  return lijst.find((m) => namen.includes(kaal(m.path)))?.path ?? null
}

/** Zet het bericht (gelezen) in de map Verzonden van de mailbox. */
export async function kopieNaarVerzonden(box: MailboxLogin, raw: Buffer, datum: Date): Promise<void> {
  const client = new ImapFlow({ host: IMAP_HOST, port: 993, secure: true, auth: { user: box.user, pass: box.pass }, logger: false, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 60000 })
  await client.connect()
  try {
    const map = kiesVerzonden(await client.list())
    if (!map) throw new Error('geen map Verzonden gevonden in de mailbox')
    await client.append(map, raw, ['\\Seen'], datum)
  } finally {
    await client.logout().catch(() => {})
  }
}

/** Wat versturen nodig heeft; tests geven een eigen transport en Verzonden-functie, of een testmap. */
export interface VerstuurHulp {
  transport?: { sendMail(m: { envelope: { from: string; to: string[] }; raw: Buffer }): Promise<unknown>; close?(): void }
  verzonden?: (box: MailboxLogin, raw: Buffer, datum: Date) => Promise<void>
  /** Testmodus: niets versturen, alleen het bericht als .eml in deze map zetten. */
  testMap?: string
}

/** Een leesbare melding bij een fout van de mailserver. */
export function smtpFout(e: unknown, box: MailboxLogin): Error {
  const err = e as { code?: string; responseCode?: number; message?: string }
  const msg = err?.message ?? String(e)
  if (err?.code === 'EAUTH' || err?.responseCode === 535) {
    return new Error(
      box.soort === 'eigen'
        ? `Inloggen op de mailserver van Combell mislukt voor ${box.adres}. Klopt het wachtwoord? Is het gewijzigd, koppel het adres dan opnieuw met de +.`
        : `Inloggen op de mailserver van Combell mislukt voor ${box.adres}. Controleer het wachtwoord in de kluis (vermelding "${box.titel}").`
    )
  }
  if (err?.code === 'EENVELOPE') return new Error(`De mailserver weigert een ontvanger: ${msg}`)
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS'].includes(err?.code ?? '')) return new Error(`De mailserver van Combell is niet bereikbaar (${msg}). Controleer de internetverbinding en probeer het opnieuw.`)
  return new Error(`Versturen mislukt: ${msg}`)
}

/**
 * Verstuurt de mail vanaf `box` en zet een kopie in Verzonden. Gooit als het versturen mislukt; lukt alleen de kopie
 * niet, dan is de mail wel verstuurd en staat dat in `waarschuwing`.
 */
export async function verstuur(box: MailboxLogin, naam: string, concept: MailConcept, bijlagen: BijlageInfo[], hulp: VerstuurHulp = {}): Promise<MailUitkomst> {
  const aan = adressen(concept.aan)
  const cc = adressen(concept.cc)
  const bcc = adressen(concept.bcc)
  if (!aan.length) throw new Error('Vul bij Aan minstens één e-mailadres in.')
  const onderwerp = String(concept.onderwerp ?? '').replace(/[\r\n]+/g, ' ').trim()
  if (!onderwerp) throw new Error('Vul een onderwerp in.')
  const ontvangers = [...aan, ...cc, ...bcc].filter((a, i, l) => l.findIndex((x) => x.toLowerCase() === a.toLowerCase()) === i)
  const datum = new Date()
  const b: Bericht = {
    van: { naam, adres: box.adres },
    aan,
    cc,
    bcc,
    onderwerp,
    tekst: String(concept.tekst ?? ''),
    bijlagen,
    messageId: `<${randomUUID()}@${box.adres.split('@')[1]}>`,
    datum
  }
  const op = messageIds(concept.antwoordOp?.messageId)[0]
  if (op) {
    b.inReplyTo = op
    b.references = [...messageIds(concept.antwoordOp?.references).filter((x) => x !== op), op]
  }
  const kopie = await bouwBericht(b, true)

  if (hulp.testMap) {
    fs.mkdirSync(hulp.testMap, { recursive: true })
    const stam = `${datum.toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`
    fs.writeFileSync(path.join(hulp.testMap, `${stam}.eml`), kopie)
    fs.writeFileSync(path.join(hulp.testMap, `${stam}.json`), JSON.stringify({ van: box.adres, ontvangers, onderwerp, bijlagen: bijlagen.map((x) => x.naam) }, null, 2))
    return { ontvangers, kopieInVerzonden: true }
  }

  const raw = await bouwBericht(b, false)
  const transport =
    hulp.transport ??
    nodemailer.createTransport({ host: SMTP_HOST, port: 465, secure: true, auth: { user: box.user, pass: box.pass }, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 60000 })
  try {
    await transport.sendMail({ envelope: { from: box.adres, to: ontvangers }, raw })
  } catch (e) {
    throw smtpFout(e, box)
  } finally {
    transport.close?.()
  }
  try {
    await (hulp.verzonden ?? kopieNaarVerzonden)(box, kopie, datum)
    return { ontvangers, kopieInVerzonden: true }
  } catch (e) {
    const reden = e instanceof Error ? e.message : String(e)
    return { ontvangers, kopieInVerzonden: false, waarschuwing: `De mail is verstuurd, maar er kon geen kopie in Verzonden worden gezet (${reden}).` }
  }
}
