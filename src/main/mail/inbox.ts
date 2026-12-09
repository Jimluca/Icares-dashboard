// De inbox van een Combell-mailbox lezen via IMAP: de lijst, een geopende mail en bijlagen.
// Elke actie maakt een eigen verbinding (inloggen duurt kort); zo blijft er niets open hangen na vergrendelen.
import fs from 'node:fs'
import path from 'node:path'
import { ImapFlow, type FetchMessageObject, type MessageAddressObject, type MessageStructureObject } from 'imapflow'
import type { InboxView, MailInhoud, MailInhoudBijlage, MailKop } from '../../shared/mail'
import { IMAP_HOST, type MailboxLogin } from './combell'

/** Het deel van ImapFlow dat de inbox gebruikt (tests geven een nep-klant). */
export type ImapKlant = Pick<ImapFlow, 'connect' | 'logout' | 'getMailboxLock' | 'fetch' | 'fetchOne' | 'download' | 'messageFlagsAdd' | 'search' | 'mailbox'>

export const nieuweKlant = (box: MailboxLogin): ImapKlant =>
  new ImapFlow({ host: IMAP_HOST, port: 993, secure: true, auth: { user: box.user, pass: box.pass }, logger: false, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 60000 })

const MAX_TEKST = 2 * 1024 * 1024
export const MAX_BIJLAGE = 25 * 1024 * 1024

/** Leesbare melding bij een IMAP-fout. */
export function imapFout(e: unknown, box: MailboxLogin): Error {
  const err = e as { authenticationFailed?: boolean; responseText?: string; code?: string; message?: string }
  if (err?.authenticationFailed || /AUTHENTICATIONFAILED|invalid credentials|login failed/i.test(`${err?.responseText ?? ''} ${err?.message ?? ''}`)) {
    return new Error(
      box.soort === 'eigen'
        ? `Inloggen op de inbox van ${box.adres} mislukt. Klopt het wachtwoord? Is het gewijzigd, koppel het adres dan opnieuw met de +.`
        : `Inloggen op de inbox van ${box.adres} mislukt. Controleer het wachtwoord in de kluis (vermelding "${box.titel}").`
    )
  }
  if (['ETIMEDOUT', 'ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', 'NoConnection'].includes(err?.code ?? '')) {
    return new Error(`De mailserver van Combell is niet bereikbaar (${err?.message ?? err?.code}). Controleer de internetverbinding.`)
  }
  return e instanceof Error ? e : new Error(String(e))
}

/** Verbinden, INBOX openen, `doe` uitvoeren en weer netjes afsluiten. */
export async function metInbox<T>(box: MailboxLogin, alleenLezen: boolean, doe: (c: ImapKlant) => Promise<T>, maak: (b: MailboxLogin) => ImapKlant = nieuweKlant): Promise<T> {
  const c = maak(box)
  try {
    await c.connect()
  } catch (e) {
    throw imapFout(e, box)
  }
  try {
    const lock = await c.getMailboxLock('INBOX', { readOnly: alleenLezen })
    try {
      return await doe(c)
    } finally {
      lock.release()
    }
  } catch (e) {
    throw imapFout(e, box)
  } finally {
    await c.logout().catch(() => {})
  }
}

const adresTekst = (a: MessageAddressObject | undefined): { naam: string; adres: string } => ({ naam: (a?.name ?? '').trim(), adres: (a?.address ?? '').trim().toLowerCase() })
const adressenVan = (l: MessageAddressObject[] | undefined): string[] => (l ?? []).map((a) => (a.address ?? '').trim().toLowerCase()).filter(Boolean)
const iso = (d: Date | string | undefined): string => {
  const x = d ? new Date(d) : null
  return x && !Number.isNaN(x.getTime()) ? x.toISOString() : ''
}

export interface Delen {
  tekst?: string
  html?: string
  bijlagen: MailInhoudBijlage[]
}

/** Welke delen van een mail de tekst, de HTML en de bijlagen zijn. Ingesloten afbeeldingen (inline) tellen niet als bijlage. */
export function delenVan(s: MessageStructureObject | undefined): Delen {
  const uit: Delen = { bijlagen: [] }
  const loop = (n: MessageStructureObject, deel: string): void => {
    if (n.childNodes?.length) {
      n.childNodes.forEach((k, i) => loop(k, k.part ?? (deel ? `${deel}.${i + 1}` : String(i + 1))))
      return
    }
    const type = (n.type ?? '').toLowerCase()
    const naam = n.dispositionParameters?.filename ?? n.parameters?.name
    const disp = (n.disposition ?? '').toLowerCase()
    const isBijlage = disp === 'attachment' || (!!naam && disp !== 'inline') || (type === 'message/rfc822' && disp !== 'inline')
    if (isBijlage) {
      uit.bijlagen.push({ deel, naam: naam || (type === 'message/rfc822' ? 'bericht.eml' : `bijlage-${deel}`), grootte: n.size ?? 0, type })
      return
    }
    if (type === 'text/plain' && uit.tekst === undefined) uit.tekst = deel
    else if (type === 'text/html' && uit.html === undefined) uit.html = deel
  }
  if (s) loop(s, s.part ?? (s.childNodes?.length ? '' : '1'))
  return uit
}

/** Een regel voor de lijst. */
export function kopVan(m: FetchMessageObject): MailKop {
  const van = adresTekst(m.envelope?.from?.[0])
  return {
    uid: m.uid,
    van: van.naam || van.adres,
    vanAdres: van.adres,
    onderwerp: (m.envelope?.subject ?? '').trim() || '(geen onderwerp)',
    datum: iso(m.envelope?.date ?? m.internalDate),
    gelezen: !!m.flags?.has('\\Seen'),
    bijlagen: delenVan(m.bodyStructure).bijlagen.length > 0
  }
}

/** Volgnummers van de mails die getoond worden: de nieuwste `aantal`, na de eerste `overslaan`. Null als er niets is. */
export function bereik(totaal: number, overslaan: number, aantal: number): string | null {
  const eind = totaal - overslaan
  if (eind < 1) return null
  return `${Math.max(1, eind - aantal + 1)}:${eind}`
}

/** De nieuwste mails in de inbox (nieuwste bovenaan). */
export async function inboxLijst(box: MailboxLogin, overslaan = 0, aantal = 50, maak?: (b: MailboxLogin) => ImapKlant): Promise<InboxView> {
  return metInbox(
    box,
    true,
    async (c) => {
      const totaal = c.mailbox ? c.mailbox.exists : 0
      const koppen: MailKop[] = []
      const b = bereik(totaal, overslaan, aantal)
      if (b) for await (const m of c.fetch(b, { uid: true, envelope: true, flags: true, bodyStructure: true, internalDate: true })) koppen.push(kopVan(m))
      koppen.sort((x, y) => y.uid - x.uid)
      const ongezien = await c.search({ seen: false }, { uid: true })
      return { koppen, totaal, ongelezen: Array.isArray(ongezien) ? ongezien.length : 0 }
    },
    maak
  )
}

async function inhoudVan(c: ImapKlant, uid: number, deel: string, max: number): Promise<Buffer> {
  const d = await c.download(String(uid), deel, { uid: true })
  if (!d?.content) return Buffer.alloc(0)
  const stukken: Buffer[] = []
  let n = 0
  for await (const stuk of d.content as AsyncIterable<Buffer>) {
    n += stuk.length
    if (n > max) throw new Error(`Dit deel van de mail is te groot (meer dan ${Math.round(max / 1024 / 1024)} MB).`)
    stukken.push(Buffer.from(stuk))
  }
  return Buffer.concat(stukken)
}

/** Een mail openen (en als gelezen markeren). */
export async function inboxLees(box: MailboxLogin, uid: number, maak?: (b: MailboxLogin) => ImapKlant): Promise<MailInhoud> {
  return metInbox(
    box,
    false,
    async (c) => {
      const m = await c.fetchOne(String(uid), { uid: true, envelope: true, flags: true, bodyStructure: true, headers: ['references'] }, { uid: true })
      if (!m) throw new Error('Deze mail staat niet meer in de inbox.')
      const d = delenVan(m.bodyStructure)
      const tekst = d.tekst ? (await inhoudVan(c, uid, d.tekst, MAX_TEKST)).toString('utf8') : ''
      const html = d.html ? (await inhoudVan(c, uid, d.html, MAX_TEKST)).toString('utf8') : undefined
      if (!m.flags?.has('\\Seen')) await c.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }).catch(() => false)
      const van = adresTekst(m.envelope?.from?.[0])
      const references = /^references:\s*([\s\S]*)$/im.exec(m.headers?.toString('utf8') ?? '')?.[1]?.replace(/\s+/g, ' ').trim()
      return {
        uid: m.uid,
        van: van.naam || van.adres,
        vanAdres: van.adres,
        aan: adressenVan(m.envelope?.to),
        cc: adressenVan(m.envelope?.cc),
        antwoordAan: adressenVan(m.envelope?.replyTo).filter((a) => a !== van.adres),
        onderwerp: (m.envelope?.subject ?? '').trim(),
        datum: iso(m.envelope?.date ?? m.internalDate),
        tekst,
        html,
        bijlagen: d.bijlagen,
        messageId: m.envelope?.messageId,
        references
      }
    },
    maak
  )
}

/** Een bijlage ophalen. */
export async function inboxBijlage(box: MailboxLogin, uid: number, deel: string, maak?: (b: MailboxLogin) => ImapKlant): Promise<{ naam: string; data: Buffer }> {
  if (!/^\d+(\.\d+)*$/.test(deel)) throw new Error('Onbekende bijlage.')
  return metInbox(
    box,
    true,
    async (c) => {
      const m = await c.fetchOne(String(uid), { uid: true, bodyStructure: true }, { uid: true })
      const b = m ? delenVan(m.bodyStructure).bijlagen.find((x) => x.deel === deel) : undefined
      if (!b) throw new Error('Deze bijlage staat niet (meer) in de mail.')
      return { naam: b.naam, data: await inhoudVan(c, uid, deel, MAX_BIJLAGE) }
    },
    maak
  )
}

/** Een bestandsnaam die Windows accepteert. */
export function veiligeNaam(naam: string): string {
  const n = naam.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim()
  return (n || 'bijlage').slice(0, 150)
}

// ---------- testmodus: een vaste inbox uit <ICARES_MAIL_MAP>/inbox.json ----------

interface TestInbox {
  koppen: MailKop[]
  inhoud: Record<string, Omit<MailInhoud, 'uid'>>
  /** "uid/deel" → base64 */
  bijlagen?: Record<string, string>
}

export function testInbox(map: string) {
  const bestand = path.join(map, 'inbox.json')
  const lees = (): TestInbox => (fs.existsSync(bestand) ? (JSON.parse(fs.readFileSync(bestand, 'utf8')) as TestInbox) : { koppen: [], inhoud: {} })
  return {
    lijst(): InboxView {
      const t = lees()
      return { koppen: [...t.koppen].sort((x, y) => y.uid - x.uid), totaal: t.koppen.length, ongelezen: t.koppen.filter((k) => !k.gelezen).length }
    },
    lees(uid: number): MailInhoud {
      const t = lees()
      const i = t.inhoud[String(uid)]
      if (!i) throw new Error('Deze mail staat niet meer in de inbox.')
      t.koppen = t.koppen.map((k) => (k.uid === uid ? { ...k, gelezen: true } : k))
      fs.writeFileSync(bestand, JSON.stringify(t, null, 2))
      return { ...i, uid }
    },
    /** Zoals controleer() in melder.ts: nieuwe mails vanaf `vanaf`, aantal ongelezen. */
    controle(vanaf: number | null) {
      const t = lees()
      const hoogste = Math.max(0, ...t.koppen.map((k) => k.uid))
      return {
        uidValidity: '1',
        uidNext: hoogste + 1,
        ongelezen: t.koppen.filter((k) => !k.gelezen).length,
        nieuw: vanaf === null ? [] : t.koppen.filter((k) => k.uid >= vanaf).sort((a, b) => a.uid - b.uid)
      }
    },
    bijlage(uid: number, deel: string): { naam: string; data: Buffer } {
      const t = lees()
      const b = t.inhoud[String(uid)]?.bijlagen.find((x) => x.deel === deel)
      const data = t.bijlagen?.[`${uid}/${deel}`]
      if (!b || data === undefined) throw new Error('Deze bijlage staat niet (meer) in de mail.')
      return { naam: b.naam, data: Buffer.from(data, 'base64') }
    }
  }
}
