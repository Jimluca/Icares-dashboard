import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { antwoordStart, htmlNaarTekst, type MailInhoud } from '../src/shared/mail'
import { bereik, delenVan, imapFout, inboxBijlage, inboxLees, inboxLijst, kopVan, veiligeNaam, type ImapKlant } from '../src/main/mail/inbox'
import { eigenMailbox, messageIds, verstuur, type MailboxLogin } from '../src/main/mail/combell'

const box: MailboxLogin = { id: 's', adres: 'support@icares.nl', titel: 'support@icares.nl webmail', soort: 'gedeeld', user: 'support@icares.nl', pass: 'x' }

// multipart/mixed: [alternative: [text, html], pdf-bijlage, ingesloten logo]
const STRUCTUUR = {
  type: 'multipart/mixed',
  childNodes: [
    { part: '1', type: 'multipart/alternative', childNodes: [{ part: '1.1', type: 'text/plain' }, { part: '1.2', type: 'text/html' }] },
    { part: '2', type: 'application/pdf', disposition: 'attachment', dispositionParameters: { filename: 'Contract.pdf' }, size: 1234 },
    { part: '3', type: 'image/png', disposition: 'inline', id: '<logo>', parameters: { name: 'logo.png' }, size: 99 }
  ]
}

describe('inbox: onderdelen', () => {
  it('vindt tekst, HTML en echte bijlagen (geen ingesloten afbeeldingen)', () => {
    expect(delenVan(STRUCTUUR)).toEqual({ tekst: '1.1', html: '1.2', bijlagen: [{ deel: '2', naam: 'Contract.pdf', grootte: 1234, type: 'application/pdf' }] })
    expect(delenVan({ type: 'text/plain' })).toEqual({ tekst: '1', bijlagen: [] })
    expect(delenVan(undefined)).toEqual({ bijlagen: [] })
  })
  it('bereik: de nieuwste mails, en "meer laden" daarvoor', () => {
    expect(bereik(100, 0, 50)).toBe('51:100')
    expect(bereik(100, 50, 50)).toBe('1:50')
    expect(bereik(30, 0, 50)).toBe('1:30')
    expect(bereik(10, 10, 50)).toBeNull()
    expect(bereik(0, 0, 50)).toBeNull()
  })
  it('regel voor de lijst', () => {
    const k = kopVan({
      seq: 1,
      uid: 7,
      flags: new Set(['\\Seen']),
      envelope: { date: new Date('2026-12-02T09:00:00Z'), subject: ' Vraag ', from: [{ name: 'Jan Jansen', address: 'Jan@Klant.nl' }] },
      bodyStructure: STRUCTUUR
    } as never)
    expect(k).toEqual({ uid: 7, van: 'Jan Jansen', vanAdres: 'jan@klant.nl', onderwerp: 'Vraag', datum: '2026-12-02T09:00:00.000Z', gelezen: true, bijlagen: true })
    expect(kopVan({ seq: 2, uid: 8, envelope: { from: [{ address: 'a@b.nl' }] } } as never)).toMatchObject({ van: 'a@b.nl', onderwerp: '(geen onderwerp)', gelezen: false, bijlagen: false })
  })
  it('veilige bestandsnaam en leesbare inlogfout', () => {
    expect(veiligeNaam('a/b:c*?.pdf')).toBe('a_b_c__.pdf')
    expect(veiligeNaam('...')).toBe('bijlage')
    expect(imapFout(Object.assign(new Error('Command failed'), { authenticationFailed: true }), box).message).toContain('Inloggen op de inbox van support@icares.nl mislukt')
    expect(imapFout(Object.assign(new Error('x'), { authenticationFailed: true }), eigenMailbox('jim-luca@icares.com', 'p')).message).toContain('koppel het adres dan opnieuw')
  })
})

/** Een nep-IMAP-klant die bijhoudt wat er gevraagd wordt. */
function nepKlant(berichten: Record<number, { flags: string[]; tekst?: string; html?: string; pdf?: string }>) {
  const log: string[] = []
  const bericht = (uid: number) => ({
    seq: uid,
    uid,
    flags: new Set(berichten[uid].flags),
    envelope: {
      date: new Date('2026-12-02T09:00:00Z'),
      subject: `Mail ${uid}`,
      from: [{ name: 'Jan', address: 'jan@klant.nl' }],
      to: [{ address: 'support@icares.nl' }],
      cc: [{ address: 'piet@klant.nl' }],
      replyTo: [{ address: 'jan@klant.nl' }],
      messageId: `<m${uid}@klant.nl>`
    },
    bodyStructure: STRUCTUUR,
    headers: Buffer.from('References: <a@klant.nl>\r\n <b@klant.nl>\r\n\r\n')
  })
  const klant = {
    mailbox: { exists: Object.keys(berichten).length },
    connect: async () => void log.push('connect'),
    logout: async () => void log.push('logout'),
    getMailboxLock: async (pad: string, o?: { readOnly?: boolean }) => {
      log.push(`lock ${pad} ${o?.readOnly ? 'lezen' : 'schrijven'}`)
      return { path: pad, release: () => void log.push('release') }
    },
    fetch: async function* (bereik: string) {
      log.push(`fetch ${bereik}`)
      for (const uid of Object.keys(berichten).map(Number)) yield bericht(uid)
    },
    fetchOne: async (uid: string) => (berichten[Number(uid)] ? bericht(Number(uid)) : false),
    download: async (uid: string, deel: string) => {
      log.push(`download ${uid} ${deel}`)
      const b = berichten[Number(uid)]
      const inhoud = deel === '1.1' ? b.tekst : deel === '1.2' ? b.html : deel === '2' ? b.pdf : undefined
      return { meta: {}, content: Readable.from([Buffer.from(inhoud ?? '')]) }
    },
    messageFlagsAdd: async (uid: string, flags: string[]) => {
      log.push(`flag ${uid} ${flags.join(',')}`)
      return true
    },
    search: async () => Object.entries(berichten).filter(([, b]) => !b.flags.includes('\\Seen')).map(([u]) => Number(u))
  }
  return { log, maak: () => klant as unknown as ImapKlant }
}

describe('inbox via IMAP (nep-server)', () => {
  it('lijst: alleen lezen, nieuwste bovenaan, aantal ongelezen, en netjes afsluiten', async () => {
    const { log, maak } = nepKlant({ 1: { flags: ['\\Seen'] }, 2: { flags: [] }, 3: { flags: [] } })
    const v = await inboxLijst(box, 0, 50, maak)
    expect(v.koppen.map((k) => k.uid)).toEqual([3, 2, 1])
    expect(v.totaal).toBe(3)
    expect(v.ongelezen).toBe(2)
    expect(log).toEqual(['connect', 'lock INBOX lezen', 'fetch 1:3', 'release', 'logout'])
  })
  it('lezen: tekst, HTML, bijlagen, References, en als gelezen markeren', async () => {
    const { log, maak } = nepKlant({ 5: { flags: [], tekst: 'Hoi\nJan', html: '<p>Hoi</p>' } })
    const m = await inboxLees(box, 5, maak)
    expect(m).toMatchObject({
      uid: 5,
      van: 'Jan',
      vanAdres: 'jan@klant.nl',
      aan: ['support@icares.nl'],
      cc: ['piet@klant.nl'],
      antwoordAan: [],
      onderwerp: 'Mail 5',
      tekst: 'Hoi\nJan',
      html: '<p>Hoi</p>',
      messageId: '<m5@klant.nl>',
      references: '<a@klant.nl> <b@klant.nl>'
    })
    expect(m.bijlagen.map((b) => b.naam)).toEqual(['Contract.pdf'])
    expect(log).toContain('lock INBOX schrijven')
    expect(log).toContain('flag 5 \\Seen')
    // Al gelezen: niet opnieuw markeren
    const al = nepKlant({ 6: { flags: ['\\Seen'], tekst: 'x' } })
    await inboxLees(box, 6, al.maak)
    expect(al.log.some((r) => r.startsWith('flag'))).toBe(false)
  })
  it('bijlage ophalen, en onbekende delen weigeren', async () => {
    const { maak } = nepKlant({ 5: { flags: [], pdf: '%PDF-1.4' } })
    expect(await inboxBijlage(box, 5, '2', maak)).toEqual({ naam: 'Contract.pdf', data: Buffer.from('%PDF-1.4') })
    await expect(inboxBijlage(box, 5, '1.1', maak)).rejects.toThrow('Deze bijlage staat niet (meer) in de mail.')
    await expect(inboxBijlage(box, 5, '../x', maak)).rejects.toThrow('Onbekende bijlage.')
  })
  it('een mail die weg is', async () => {
    const { maak } = nepKlant({})
    await expect(inboxLees(box, 9, maak)).rejects.toThrow('Deze mail staat niet meer in de inbox.')
  })
})

describe('beantwoorden en doorsturen', () => {
  const m: MailInhoud = {
    uid: 5,
    van: 'Jan Jansen',
    vanAdres: 'jan@klant.nl',
    aan: ['support@icares.nl', 'karin@icares.nl'],
    cc: ['piet@klant.nl', 'Support@icares.nl'],
    antwoordAan: [],
    onderwerp: 'Vraag over de licentie',
    datum: '2026-12-02T09:15:00.000Z',
    tekst: 'Hoi,\nWanneer gaat het in?',
    bijlagen: [],
    messageId: '<m5@klant.nl>',
    references: '<a@klant.nl>'
  }
  it('beantwoorden: aan de afzender, Re:, citaat en gesprek', () => {
    const s = antwoordStart(m, 'beantwoorden', 'support@icares.nl', 's')
    expect(s).toMatchObject({ van: 's', aan: 'jan@klant.nl', onderwerp: 'Re: Vraag over de licentie', antwoordOp: { messageId: '<m5@klant.nl>', references: '<a@klant.nl>' } })
    expect(s.cc).toBeUndefined()
    expect(s.citaat).toMatch(/^Op 2 december 2026 \d\d:\d\d schreef Jan Jansen <jan@klant\.nl>:\n> Hoi,\n> Wanneer gaat het in\?$/)
    expect(antwoordStart({ ...m, onderwerp: 'RE: x' }, 'beantwoorden', 'support@icares.nl').onderwerp).toBe('RE: x')
    expect(antwoordStart({ ...m, antwoordAan: ['info@klant.nl'] }, 'beantwoorden', 'support@icares.nl').aan).toBe('info@klant.nl')
  })
  it('allen beantwoorden: zonder jezelf, cc blijft cc', () => {
    const s = antwoordStart(m, 'allen', 'support@icares.nl')
    expect(s.aan).toBe('jan@klant.nl; karin@icares.nl')
    expect(s.cc).toBe('piet@klant.nl')
  })
  it('doorsturen: Fw:, leeg Aan, kop van het oorspronkelijke bericht', () => {
    const s = antwoordStart(m, 'doorsturen', 'support@icares.nl')
    expect(s.aan).toBeUndefined()
    expect(s.onderwerp).toBe('Fw: Vraag over de licentie')
    expect(s.citaat).toContain('---------- Doorgestuurd bericht ----------\nVan: Jan Jansen <jan@klant.nl>')
    expect(s.citaat).toContain('Onderwerp: Vraag over de licentie\nAan: support@icares.nl, karin@icares.nl\nCc: piet@klant.nl, Support@icares.nl\n\nHoi,')
    expect(s.antwoordOp).toBeUndefined()
  })
  it('alleen HTML: wordt platte tekst voor het citaat', () => {
    expect(htmlNaarTekst('<style>p{}</style><p>Hoi&nbsp;Jan &amp; co</p><p>Regel<br>twee &#233;</p>')).toBe('Hoi Jan & co\nRegel\ntwee é')
    expect(antwoordStart({ ...m, tekst: '', html: '<p>Alleen HTML</p>' }, 'beantwoorden', 'x@y.nl').citaat).toContain('> Alleen HTML')
  })
  it('antwoord krijgt In-Reply-To en References; vreemde tekens kunnen geen koppen toevoegen', async () => {
    expect(messageIds('<a@b.nl>\r\nBcc: x@y.nl <c@d.nl>')).toEqual(['<a@b.nl>', '<c@d.nl>'])
    const verstuurd: Buffer[] = []
    await verstuur(
      box,
      'Jim',
      { van: 's', aan: 'jan@klant.nl', onderwerp: 'Re: Vraag', tekst: 'Prima', bijlagen: [], antwoordOp: { messageId: '<m5@klant.nl>\r\nBcc: stiekem@x.nl', references: '<a@klant.nl> <m5@klant.nl>' } },
      [],
      { transport: { sendMail: async (x: { raw: Buffer }) => void verstuurd.push(x.raw) }, verzonden: async () => {} }
    )
    const raw = verstuurd[0].toString()
    expect(raw).toMatch(/^In-Reply-To: <m5@klant\.nl>\r?$/m)
    expect(raw).toMatch(/^References: <a@klant\.nl> <m5@klant\.nl>\r?$/m)
    expect(raw).not.toContain('stiekem')
  })
})
