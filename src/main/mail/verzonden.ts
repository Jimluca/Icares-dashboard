// Verstuurde mails ophalen uit de map Verzonden van een mailbox (voor CRM Icares, zie highrise/service.ts archiveerMail).
// Alleen nieuwe mails: de eerste keer onthoudt het dashboard alleen tot waar de map al gevuld is, daarna komt alles wat
// er later bij komt (ook mail die vanuit Outlook verstuurd is, als Outlook de map Verzonden op de server gebruikt).
import fs from 'node:fs'
import path from 'node:path'
import { ImapFlow, type FetchMessageObject, type MessageAddressObject } from 'imapflow'
import { IMAP_HOST, kiesVerzonden, type MailboxLogin } from './combell'
import { delenVan, imapFout } from './inbox'

export type VerzondenKlant = Pick<ImapFlow, 'connect' | 'logout' | 'list' | 'getMailboxLock' | 'fetch' | 'download' | 'mailbox'>

export const nieuweVerzondenKlant = (box: MailboxLogin): VerzondenKlant =>
  new ImapFlow({ host: IMAP_HOST, port: 993, secure: true, auth: { user: box.user, pass: box.pass }, logger: false, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 60000 })

/** Tot waar de map Verzonden al verwerkt is */
export interface VerzondenStand {
  uidValidity: string
  uid: number
}

export interface VerzondenMail {
  uid: number
  messageId?: string
  /** ISO */
  datum: string
  van: string
  aan: string[]
  cc: string[]
  bcc: string[]
  onderwerp: string
  tekst: string
  bijlagen: { naam: string; grootte: number; data?: Buffer }[]
}

/** Zoveel mails per keer (de rest de volgende keer) */
export const MAX_PER_KEER = 40
const MAX_TEKST = 300_000
/** Groter dan dit: alleen de naam van de bijlage */
export const MAX_BIJLAGE_BEWAREN = 15 * 1024 * 1024

const adressen = (l: MessageAddressObject[] | undefined): string[] => (l ?? []).map((a) => (a.address ?? '').trim().toLowerCase()).filter(Boolean)
const iso = (d: Date | string | undefined): string => {
  const x = d ? new Date(d) : null
  return x && !Number.isNaN(x.getTime()) ? x.toISOString() : ''
}

/** HTML zonder opmaak, voor mails zonder platte tekst */
export function htmlNaarTekst(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

async function deel(c: VerzondenKlant, uid: number, nr: string, max: number): Promise<Buffer | null> {
  const d = await c.download(String(uid), nr, { uid: true })
  if (!d?.content) return Buffer.alloc(0)
  const stukken: Buffer[] = []
  let n = 0
  for await (const stuk of d.content as AsyncIterable<Buffer>) {
    n += stuk.length
    if (n > max) return null
    stukken.push(Buffer.from(stuk))
  }
  return Buffer.concat(stukken)
}

/**
 * De mails die sinds `stand` in de map Verzonden kwamen. Zonder stand (de eerste keer, of als de map op de server
 * opnieuw is opgebouwd): alleen de nieuwe stand, geen mails, zodat oude mail niet ineens allemaal binnenkomt.
 */
export async function verzondenSinds(
  box: MailboxLogin,
  stand: VerzondenStand | undefined,
  maak: (b: MailboxLogin) => VerzondenKlant = nieuweVerzondenKlant
): Promise<{ stand: VerzondenStand; mails: VerzondenMail[] }> {
  const c = maak(box)
  try {
    await c.connect()
  } catch (e) {
    throw imapFout(e, box)
  }
  try {
    const map = kiesVerzonden(await c.list())
    if (!map) return { stand: stand ?? { uidValidity: '', uid: 0 }, mails: [] }
    const lock = await c.getMailboxLock(map, { readOnly: true })
    try {
      const mb = c.mailbox || null
      const uidValidity = String(mb?.uidValidity ?? '')
      const hoogsteNu = Math.max(0, Number(mb?.uidNext ?? 1) - 1)
      if (!stand || stand.uidValidity !== uidValidity) return { stand: { uidValidity, uid: hoogsteNu }, mails: [] }
      if (hoogsteNu <= stand.uid) return { stand, mails: [] }
      const koppen: FetchMessageObject[] = []
      for await (const m of c.fetch(`${stand.uid + 1}:*`, { uid: true, envelope: true, bodyStructure: true, internalDate: true }, { uid: true })) if (m.uid > stand.uid) koppen.push(m)
      koppen.sort((a, b) => a.uid - b.uid)
      const deze = koppen.slice(0, MAX_PER_KEER)
      const mails: VerzondenMail[] = []
      for (const m of deze) {
        const d = delenVan(m.bodyStructure)
        let tekst = d.tekst ? ((await deel(c, m.uid, d.tekst, MAX_TEKST))?.toString('utf8') ?? '') : ''
        if (!tekst && d.html) tekst = htmlNaarTekst((await deel(c, m.uid, d.html, MAX_TEKST))?.toString('utf8') ?? '')
        const bijlagen: VerzondenMail['bijlagen'] = []
        for (const b of d.bijlagen) {
          const data = b.grootte <= MAX_BIJLAGE_BEWAREN ? await deel(c, m.uid, b.deel, MAX_BIJLAGE_BEWAREN) : null
          bijlagen.push({ naam: b.naam, grootte: data?.length ?? b.grootte, ...(data ? { data } : {}) })
        }
        mails.push({
          uid: m.uid,
          ...(m.envelope?.messageId ? { messageId: m.envelope.messageId } : {}),
          datum: iso(m.envelope?.date ?? m.internalDate),
          van: adressen(m.envelope?.from)[0] ?? box.adres,
          aan: adressen(m.envelope?.to),
          cc: adressen(m.envelope?.cc),
          bcc: adressen(m.envelope?.bcc),
          onderwerp: (m.envelope?.subject ?? '').trim(),
          tekst: tekst.trim(),
          bijlagen
        })
      }
      const tot = deze.length ? deze[deze.length - 1].uid : stand.uid
      return { stand: { uidValidity, uid: koppen.length > MAX_PER_KEER ? tot : Math.max(tot, hoogsteNu) }, mails }
    } finally {
      lock.release()
    }
  } catch (e) {
    throw imapFout(e, box)
  } finally {
    await c.logout().catch(() => {})
  }
}

/**
 * Testmodus (alleen de end-to-end-test): de map Verzonden is het bestand verzonden.json in de testmap, met per mail
 * { uid, mailbox?, datum, van, aan, cc, bcc, onderwerp, tekst, bijlagen: [{ naam, base64 }] }.
 */
export function testVerzonden(map: string, adres: string, stand: VerzondenStand | undefined): { stand: VerzondenStand; mails: VerzondenMail[] } {
  type TestMail = Omit<VerzondenMail, 'bijlagen'> & { mailbox?: string; bijlagen?: { naam: string; base64: string }[] }
  let lijst: TestMail[] = []
  try {
    lijst = JSON.parse(fs.readFileSync(path.join(map, 'verzonden.json'), 'utf8')) as TestMail[]
  } catch {
    lijst = []
  }
  lijst = lijst.filter((m) => !m.mailbox || m.mailbox === adres)
  const hoogste = Math.max(0, ...lijst.map((m) => m.uid))
  if (!stand) return { stand: { uidValidity: 'test', uid: hoogste }, mails: [] }
  const mails = lijst
    .filter((m) => m.uid > stand.uid)
    .sort((a, b) => a.uid - b.uid)
    .map(({ mailbox: _m, bijlagen, ...m }) => ({
      ...m,
      bijlagen: (bijlagen ?? []).map((b) => {
        const data = Buffer.from(b.base64, 'base64')
        return { naam: b.naam, grootte: data.length, data }
      })
    }))
  return { stand: { uidValidity: 'test', uid: Math.max(stand.uid, hoogste) }, mails }
}
