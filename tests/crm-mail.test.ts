import { describe, expect, it } from 'vitest'
import type { HrContact } from '../src/shared/highrise'
import { domeinVanWebsite, externeOntvangers, maakZoeker, naamVanAdres, planVoor } from '../src/main/highrise/mailarchief'
import { verzondenSinds, htmlNaarTekst, MAX_PER_KEER, type VerzondenKlant } from '../src/main/mail/verzonden'
import type { MailboxLogin } from '../src/main/mail/combell'
import { highriseFiles, subjectPath } from '../src/main/highrise/files'
import { HighriseFout } from '../src/main/highrise/api'
import { parseXml, type XmlNode } from '../src/main/highrise/xml'

const c = (id: string, kind: HrContact['kind'], name: string, contact: HrContact['contact'] = [], extra: Partial<HrContact> = {}): HrContact => ({
  id,
  kind,
  name,
  tags: [],
  contact,
  details: [],
  counts: { notes: 0, emails: 0, tasks: 0 },
  ...extra
})

describe('verstuurde mail: bij welk contact', () => {
  const contacts = [
    c('1001', 'company', 'Summa College', [{ label: 'Website (werk)', value: 'http://www.summacollege.nl/', link: true }]),
    c('1002', 'person', 'Imke van Gerven', [{ label: 'E-mail (werk)', value: 'imke@summacollege.nl' }], { companyId: '1001' }),
    c('1004', 'company', 'Één & Ander', [{ label: 'E-mail (werk)', value: 'info@eenander.nl' }]),
    c('1006', 'person', 'Piet', [{ label: 'E-mail (werk)', value: 'piet@roc.nl' }], { companyId: '1007' }),
    c('1007', 'company', 'ROC'),
    c('1008', 'person', 'Gmail-klant', [{ label: 'E-mail (thuis)', value: 'klant@gmail.com' }])
  ]
  const z = maakZoeker(contacts)

  it('alleen ontvangers buiten Icares, zonder dubbele en zonder de Highrise-dropbox', () => {
    expect(externeOntvangers({ aan: ['Imke@SummaCollege.nl', 'jim-luca@icares.com'], cc: ['imke@summacollege.nl', 'dropbox@1.icares.highrisehq.com'], bcc: ['nieuw@school.nl', 'geen-adres'] })).toEqual([
      'imke@summacollege.nl',
      'nieuw@school.nl'
    ])
  })

  it('op e-mailadres: persoon of organisatie', () => {
    expect(planVoor(['imke@summacollege.nl', 'info@eenander.nl', 'klant@gmail.com'], z)).toEqual([
      { adres: 'imke@summacollege.nl', bestaand: '1002' },
      { adres: 'info@eenander.nl', bestaand: '1004' },
      { adres: 'klant@gmail.com', bestaand: '1008' }
    ])
  })

  it('op domein: via de website van de organisatie of via een collega; anders een nieuwe organisatie', () => {
    const p = planVoor(['decaan@summacollege.nl', 'jan@roc.nl', 'info@nieuweschool.nl', 'iemand@hotmail.com'], z)
    expect(p[0]).toEqual({ adres: 'decaan@summacollege.nl', persoon: { id: 'crm-mail-decaan@summacollege.nl', naam: 'Decaan', orgId: '1001' } })
    expect(p[1]).toEqual({ adres: 'jan@roc.nl', persoon: { id: 'crm-mail-jan@roc.nl', naam: 'Jan', orgId: '1007' } })
    expect(p[2]).toEqual({
      adres: 'info@nieuweschool.nl',
      persoon: { id: 'crm-mail-info@nieuweschool.nl', naam: 'Info', orgNieuw: { id: 'crm-dom-nieuweschool.nl', naam: 'nieuweschool.nl', domein: 'nieuweschool.nl' } }
    })
    // Gratis mailbox: geen organisatie
    expect(p[3]).toEqual({ adres: 'iemand@hotmail.com', persoon: { id: 'crm-mail-iemand@hotmail.com', naam: 'Iemand' } })
  })

  it('namen en domeinen', () => {
    expect(naamVanAdres('jan.de-vries@x.nl')).toBe('Jan De Vries')
    expect(naamVanAdres('info+offerte@x.nl')).toBe('Info')
    expect(domeinVanWebsite('https://www.Summa.nl/contact')).toBe('summa.nl')
    expect(domeinVanWebsite('summa.nl')).toBe('summa.nl')
    expect(domeinVanWebsite('')).toBe('')
  })
})

// Een nagebootste IMAP-server met een map Verzonden
function fakeKlant(uidValidity: number, uidNext: number, mails: { uid: number; to: string; subject: string; text?: string; html?: string; file?: { name: string; data: string } }[]): VerzondenKlant {
  const parts = new Map<string, string>()
  const klant = {
    connect: async () => {},
    logout: async () => true,
    list: async () => [{ path: 'INBOX' }, { path: 'INBOX.Sent', specialUse: '\\Sent' }],
    getMailboxLock: async (p: string) => {
      if (p !== 'INBOX.Sent') throw new Error(`verkeerde map ${p}`)
      return { path: p, release: () => {} }
    },
    get mailbox() {
      return { path: 'INBOX.Sent', uidValidity: BigInt(uidValidity), uidNext, exists: mails.length } as unknown as VerzondenKlant['mailbox']
    },
    fetch: async function* (range: string) {
      const from = Number(range.split(':')[0])
      // IMAP: "x:*" geeft altijd minstens de laatste mail, ook als die ouder is
      const hits = mails.filter((m) => m.uid >= from)
      for (const m of hits.length ? hits : mails.slice(-1)) {
        const childNodes = [
          m.html ? { part: '1', type: 'text/html', size: 10 } : { part: '1', type: 'text/plain', size: 10 },
          ...(m.file ? [{ part: '2', type: 'application/pdf', disposition: 'attachment', dispositionParameters: { filename: m.file.name }, size: m.file.data.length }] : [])
        ]
        parts.set(`${m.uid}/1`, m.html ?? m.text ?? '')
        if (m.file) parts.set(`${m.uid}/2`, m.file.data)
        yield {
          uid: m.uid,
          envelope: { messageId: `<${m.uid}@icares.nl>`, date: new Date('2026-12-09T10:00:00Z'), subject: m.subject, from: [{ address: 'jim-luca@icares.com' }], to: [{ address: m.to }] },
          bodyStructure: { type: 'multipart/mixed', childNodes }
        }
      }
    } as unknown as VerzondenKlant['fetch'],
    download: (async (uid: string, part: string) => {
      const data = parts.get(`${uid}/${part}`) ?? ''
      return { content: (async function* () { yield Buffer.from(data) })(), meta: {} }
    }) as unknown as VerzondenKlant['download']
  }
  return klant as unknown as VerzondenKlant
}

const box: MailboxLogin = { id: 'eigen:jim-luca@icares.com', adres: 'jim-luca@icares.com', titel: 'Eigen mailbox', soort: 'eigen', user: 'jim-luca@icares.com', pass: 'x' }

describe('de map Verzonden lezen', () => {
  it('de eerste keer alleen onthouden tot waar de map gevuld is (geen oude mail)', async () => {
    const r = await verzondenSinds(box, undefined, () => fakeKlant(7, 13, [{ uid: 12, to: 'a@b.nl', subject: 'Oud' }]))
    expect(r).toEqual({ stand: { uidValidity: '7', uid: 12 }, mails: [] })
  })

  it('daarna de nieuwe mails, met tekst (ook uit HTML) en bijlagen', async () => {
    const r = await verzondenSinds(box, { uidValidity: '7', uid: 12 }, () =>
      fakeKlant(7, 15, [
        { uid: 12, to: 'oud@b.nl', subject: 'Oud' },
        { uid: 13, to: 'info@school.nl', subject: 'Offerte', text: 'Beste lezer,\nzie bijlage.', file: { name: 'offerte.pdf', data: '%PDF-1' } },
        { uid: 14, to: 'jan@roc.nl', subject: 'Html', html: '<p>Hallo&nbsp;Jan</p><p>Groet</p>' }
      ])
    )
    expect(r.stand).toEqual({ uidValidity: '7', uid: 14 })
    expect(r.mails.map((m) => m.uid)).toEqual([13, 14])
    expect(r.mails[0]).toMatchObject({ messageId: '<13@icares.nl>', aan: ['info@school.nl'], onderwerp: 'Offerte', tekst: 'Beste lezer,\nzie bijlage.' })
    expect(r.mails[0].bijlagen[0]).toMatchObject({ naam: 'offerte.pdf', grootte: 6 })
    expect(r.mails[0].bijlagen[0].data?.toString()).toBe('%PDF-1')
    expect(r.mails[1].tekst).toBe('Hallo Jan\nGroet')
  })

  it('niets nieuws: de stand blijft; andere uidValidity: opnieuw beginnen vanaf nu', async () => {
    expect(await verzondenSinds(box, { uidValidity: '7', uid: 14 }, () => fakeKlant(7, 15, [{ uid: 14, to: 'x@y.nl', subject: 'Laatste' }]))).toEqual({ stand: { uidValidity: '7', uid: 14 }, mails: [] })
    expect(await verzondenSinds(box, { uidValidity: '7', uid: 14 }, () => fakeKlant(8, 3, [{ uid: 2, to: 'x@y.nl', subject: 'Na herbouw' }]))).toEqual({ stand: { uidValidity: '8', uid: 2 }, mails: [] })
  })

  it('veel nieuwe mails: per keer een deel, de rest de volgende keer', async () => {
    const veel = Array.from({ length: MAX_PER_KEER + 5 }, (_, i) => ({ uid: 100 + i, to: 'a@b.nl', subject: `M${i}` }))
    const r = await verzondenSinds(box, { uidValidity: '1', uid: 99 }, () => fakeKlant(1, 200, veel))
    expect(r.mails).toHaveLength(MAX_PER_KEER)
    expect(r.stand.uid).toBe(99 + MAX_PER_KEER)
  })

  it('HTML naar tekst', () => {
    expect(htmlNaarTekst('<style>x{}</style><div>Een</div><br>Twee &amp; drie')).toBe('Een\n\nTwee & drie')
  })
})

describe('bestanden uit Highrise', () => {
  it('het API-pad per soort contact (niet voor contacten uit CRM Icares)', () => {
    expect(subjectPath('1001', 'company')).toBe('/companies/1001')
    expect(subjectPath('1002', 'person')).toBe('/people/1002')
    expect(subjectPath('deal-5', 'deal')).toBe('/deals/5')
    expect(subjectPath('case-6', 'case')).toBe('/kases/6')
    expect(subjectPath('crm-abc', 'company')).toBeNull()
  })

  it('de bijlagen van e-mails en notities, nieuwste eerst', async () => {
    const calls: string[] = []
    const api = {
      get: async (p: string, q: Record<string, string | number> = {}): Promise<XmlNode> => {
        calls.push(`${p}${q.n ? `?n=${q.n}` : ''}`)
        if (p === '/people/1002/emails.xml')
          return parseXml(
            '<emails><email><id>1</id><title>Offerte</title><created-at>2026-11-01T10:00:00Z</created-at><attachments><attachment><url>https://icares.highrisehq.com/files/9</url><name>offerte.pdf</name><size>2048</size></attachment></attachments></email></emails>'
          )
        if (p === '/people/1002/notes.xml')
          return parseXml('<notes><note><id>2</id><created-at>2026-12-01T10:00:00Z</created-at><attachments><attachment><url>https://icares.highrisehq.com/files/10</url><name>foto.png</name></attachment></attachments></note></notes>')
        throw new HighriseFout('Niet gevonden in Highrise.', 404)
      }
    }
    const files = await highriseFiles(api, [
      { path: '/people/1002', name: 'Imke' },
      { path: '/companies/77', name: 'Weg' }
    ])
    expect(files.map((f) => [f.name, f.subject, f.contactName, f.ref])).toEqual([
      ['foto.png', 'Notitie', 'Imke', 'hr:https://icares.highrisehq.com/files/10'],
      ['offerte.pdf', 'Offerte', 'Imke', 'hr:https://icares.highrisehq.com/files/9']
    ])
    expect(files[1].size).toBe(2048)
    expect(calls).toContain('/companies/77/emails.xml')
  })
})
