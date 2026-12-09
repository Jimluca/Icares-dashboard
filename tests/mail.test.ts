import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { adressen, aanhef, documentMail, eigenId, metHandtekening, naamVan, standaardHandtekening, MAX_BIJLAGEN_BYTES, MEDEWERKER_ADRESSEN } from '../src/shared/mail'
import { controleerBijlagen, controleerLogin, eigenMailbox, gedeeldeMailboxen, htmlVan, kiesVerzonden, smtpFout, verstuur, type MailboxLogin } from '../src/main/mail/combell'
import { bewaarHandtekening, bewaarKoppeling, bewaarLaatsteVan, koppelingenVan, verwijderKoppeling, voorkeurenVan } from '../src/main/mail/voorkeuren'
import { createVault, openVault, type VaultFile } from '../src/main/vault/vault'
import type { Entry } from '../src/shared/types'
import type { Keuze } from '../src/shared/prijzen/types'

const vermelding = (x: Partial<Entry>): Entry => ({ id: 'id', groupId: 'g', title: '', kind: 'login', urls: [], updatedAt: '', ...x })

describe('mailboxen', () => {
  it('uit de kluis alleen support@, wat er verder ook in staat', () => {
    const l = gedeeldeMailboxen([
      vermelding({ id: '1', title: 'Combell – info@icares.nl', username: 'info@icares.nl', password: 'x' }),
      vermelding({ id: '2', title: 'support@icares.nl webmail', username: 'Support@Icares.nl', password: 'p2' }),
      vermelding({ id: '3', title: 'Combell Jim', username: 'jim-luca@icares.com', password: 'p1' }),
      vermelding({ id: '4', title: 'WeFact API', password: 'k' })
    ])
    expect(l.map((m) => [m.id, m.adres, m.user, m.pass, m.soort])).toEqual([['2', 'support@icares.nl', 'Support@Icares.nl', 'p2', 'gedeeld']])
  })
  it('support@: de webmail-vermelding (zoals IPI), nooit het Combell Control Panel', () => {
    const kluis = [
      vermelding({ id: 'cp', title: 'Combell Control Panel support@icares.nl', username: 'support@icares.nl', password: 'beheer' }),
      vermelding({ id: 'wm', title: 'support@icares.nl webmail', username: 'support@icares.nl', password: 'mailbox' })
    ]
    expect(gedeeldeMailboxen(kluis).map((m) => [m.id, m.pass])).toEqual([['wm', 'mailbox']])
    // Alleen een Control Panel-login: geen support@ (liever niets dan het verkeerde wachtwoord)
    expect(gedeeldeMailboxen([kluis[0]])).toEqual([])
    // De IPI-vermelding telt als support@, ook als de gebruikersnaam anders geschreven is
    expect(gedeeldeMailboxen([vermelding({ id: 'x', title: 'support@icares.nl webmail', username: 'Support@icares.nl ', password: 'p' })]).map((m) => [m.adres, m.user])).toEqual([['support@icares.nl', 'Support@icares.nl']])
  })
  it('support@ zonder wachtwoord telt niet; twee vermeldingen: de voorkeur (IPI-instelling) wint', () => {
    expect(gedeeldeMailboxen([vermelding({ username: 'support@icares.nl', password: '' })])).toEqual([])
    const twee = [vermelding({ id: 'a', title: 'A support', username: 'support@icares.nl', password: '1' }), vermelding({ id: 'b', title: 'B support', username: 'support@icares.nl', password: '2' })]
    expect(gedeeldeMailboxen(twee).map((m) => m.id)).toEqual(['a'])
    expect(gedeeldeMailboxen(twee, 'b').map((m) => m.id)).toEqual(['b'])
  })
  it('eigen mailbox: id, adres en login', () => {
    expect(eigenMailbox(' Jim-Luca@Icares.COM ', 'geheim')).toEqual({ id: eigenId('jim-luca@icares.com'), adres: 'jim-luca@icares.com', titel: 'Eigen mailbox', soort: 'eigen', user: 'jim-luca@icares.com', pass: 'geheim' })
    expect(MEDEWERKER_ADRESSEN).toEqual(['hans@icares.nl', 'karin@icares.nl', 'jordy@icares.nl', 'enzo@icares.nl', 'jim-luca@icares.com'])
  })
  it('koppelen test eerst het inloggen, met een leesbare melding', async () => {
    let gesloten = false
    await expect(controleerLogin(eigenMailbox('jim-luca@icares.com', 'x'), { verify: async () => true, close: () => void (gesloten = true) })).resolves.toBeUndefined()
    expect(gesloten).toBe(true)
    const fout = { verify: async () => Promise.reject(Object.assign(new Error('535 Authentication failed'), { code: 'EAUTH' })) }
    await expect(controleerLogin(eigenMailbox('jim-luca@icares.com', 'fout'), fout)).rejects.toThrow('Inloggen op de mailserver van Combell mislukt voor jim-luca@icares.com. Klopt het wachtwoord?')
  })
})

describe('eigen mailwachtwoord: alleen voor de gebruiker zelf', () => {
  const SA = 'super-admin-wachtwoord-123'
  const PW = 'medewerker-wachtwoord-123'
  const noSave = (): void => {}
  function kluis(): VaultFile {
    let file = createVault('Super Admin', SA, [{ name: 'Algemeen', entries: [] }])
    const sa = openVault(file, SA, (f) => (file = f))
    sa.createUser('Karin', 'admin', PW, [], [])
    return file
  }
  it('de gebruiker kan het openen, de super admin en anderen niet', () => {
    const file = kluis()
    const karin = openVault(file, PW, noSave)
    const box = karin.sealForSelf('mail-geheim', 'mail:karin@icares.nl')
    expect(JSON.stringify(box)).not.toContain('mail-geheim')
    expect(openVault(file, PW, noSave).openForSelf(box, 'mail:karin@icares.nl')).toBe('mail-geheim')
    expect(() => openVault(file, SA, noSave).openForSelf(box, 'mail:karin@icares.nl')).toThrow()
    // Ander doel (ander adres): ook niet
    expect(() => karin.openForSelf(box, 'mail:jim-luca@icares.com')).toThrow()
  })
})

describe('adressen', () => {
  it('splitst op komma en puntkomma, haalt namen eraf en dubbele weg', () => {
    expect(adressen('a@b.nl; Jan Jansen <c@d.nl>, A@B.nl,, ')).toEqual(['a@b.nl', 'c@d.nl'])
    expect(adressen('')).toEqual([])
    expect(adressen(undefined)).toEqual([])
  })
  it('meldt een ongeldig adres', () => {
    expect(() => adressen('a@b.nl; jan')).toThrow('"jan" is geen geldig e-mailadres.')
  })
  it('bestandsnaam uit een pad', () => {
    expect(naamVan('C:\\map\\Offerte_X.pdf')).toBe('Offerte_X.pdf')
    expect(naamVan('/tmp/a.docx')).toBe('a.docx')
  })
})

describe('standaardtekst en handtekening', () => {
  const keuze = { jaar: 2026, product: 'ip-standaard' } as Keuze
  const klant = { naam: 'Arbotaal B.V.', aan: 'J. Jansen', aan2: 'P. Pieters', adres: '', postcode: '', plaats: '', telefoon: '', email: 'info@arbotaal.nl' }

  it('aanhef met een of twee namen, of algemeen', () => {
    expect(aanhef({ aan: 'J. Jansen', aan2: '' })).toBe('Beste J. Jansen,')
    expect(aanhef({ aan: 'J. Jansen', aan2: 'P. Pieters' })).toBe('Beste J. Jansen en P. Pieters,')
    expect(aanhef({ aan: ' ', aan2: undefined })).toBe('Geachte heer/mevrouw,')
  })
  it('offerte: onderwerp met product en klant, geldig tot standaard een maand later', () => {
    const m = documentMail('offerte', keuze, klant, { datum: '2026-12-02', ingangsdatum: '2027-01-01' })
    expect(m.onderwerp).toBe('Offerte Icares Professional Standaard – Arbotaal B.V.')
    expect(m.tekst).toContain('Beste J. Jansen en P. Pieters,')
    expect(m.tekst).toContain('De offerte is geldig tot 2 januari 2027.')
    expect(documentMail('offerte', keuze, klant, { datum: '2026-12-02', ingangsdatum: '2027-01-01', geldigTot: '2026-12-20' }).tekst).toContain('geldig tot 20 december 2026')
  })
  it('licentie: met de ingangsdatum', () => {
    const m = documentMail('licentie', keuze, klant, { datum: '2026-12-02', ingangsdatum: '2027-01-01' })
    expect(m.onderwerp).toBe('Licentie Icares Professional Standaard – Arbotaal B.V.')
    expect(m.tekst).toContain('licentie voor Icares Professional Standaard, met ingang van 1 januari 2027.')
  })
  it('handtekening eronder, en bij wisselen van mailbox vervangen', () => {
    const a = standaardHandtekening('Jim Luca')
    const t1 = metHandtekening('Beste Jan,\n\nTekst.\n', a)
    expect(t1).toBe('Beste Jan,\n\nTekst.\n\nMet vriendelijke groet,\n\nJim Luca')
    const t2 = metHandtekening(t1, 'Groet,\nInfo Icares', a)
    expect(t2).toBe('Beste Jan,\n\nTekst.\n\nGroet,\nInfo Icares')
    expect(metHandtekening('', a)).toBe(a)
    // Zelf aangepaste tekst onderaan: de nieuwe handtekening komt eronder, er gaat niets weg
    expect(metHandtekening('Tekst\n\nGroetjes, Jim', 'Groet,\nInfo', a)).toBe('Tekst\n\nGroetjes, Jim\n\nGroet,\nInfo')
    // Opnieuw dezelfde handtekening zetten (React StrictMode): geen dubbele
    expect(metHandtekening(t1, a, a)).toBe(t1)
  })
})

describe('Verzonden-map en HTML', () => {
  it('kiest de map met de vlag \\Sent, anders op naam', () => {
    expect(kiesVerzonden([{ path: 'INBOX' }, { path: 'INBOX.Sent', specialUse: '\\Sent' }, { path: 'Sent' }])).toBe('INBOX.Sent')
    expect(kiesVerzonden([{ path: 'INBOX' }, { path: 'INBOX.Verzonden items' }])).toBe('INBOX.Verzonden items')
    expect(kiesVerzonden([{ path: 'INBOX' }, { path: 'Sent Items' }])).toBe('Sent Items')
    expect(kiesVerzonden([{ path: 'INBOX' }, { path: 'Drafts' }])).toBeNull()
  })
  it('maakt van de tekst veilige HTML met regels en links', () => {
    const h = htmlVan('Beste <Jan> & co,\nZie https://icares.nl/x?a=1&b=2')
    expect(h).toContain('Beste &lt;Jan&gt; &amp; co,<br>')
    expect(h).toContain('<a href="https://icares.nl/x?a=1&amp;b=2">https://icares.nl/x?a=1&amp;b=2</a>')
  })
})

describe('versturen', () => {
  let tmp: string
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-test-'))
  })
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

  const box: MailboxLogin = { id: 'm1', adres: 'jim-luca@icares.com', titel: 'Combell Jim', soort: 'gedeeld', user: 'jim-luca@icares.com', pass: 'geheim' }
  const concept = { van: 'm1', aan: 'klant@arbotaal.nl', cc: 'collega@icares.nl', bcc: 'archief@icares.nl', onderwerp: 'Offerte Icares', tekst: 'Beste Jan,\n\nHierbij de offerte.', bijlagen: [] }

  function nepTransport() {
    const verstuurd: { envelope: { from: string; to: string[] }; raw: Buffer }[] = []
    return { verstuurd, transport: { sendMail: async (m: { envelope: { from: string; to: string[] }; raw: Buffer }) => void verstuurd.push(m) } }
  }

  it('bijlagen: alleen toegestaan, bestaand en niet te groot', () => {
    const a = path.join(tmp, 'Offerte.pdf')
    fs.writeFileSync(a, 'pdf')
    expect(controleerBijlagen([a, a], () => true)).toEqual([{ pad: path.resolve(a), naam: 'Offerte.pdf', grootte: 3 }])
    expect(() => controleerBijlagen([a], () => false)).toThrow('Deze bijlage mag niet mee: Offerte.pdf')
    expect(() => controleerBijlagen([path.join(tmp, 'weg.pdf')], () => true)).toThrow('Bijlage niet gevonden')
    const groot = path.join(tmp, 'groot.bin')
    fs.writeFileSync(groot, Buffer.alloc(MAX_BIJLAGEN_BYTES + 1))
    expect(() => controleerBijlagen([groot], () => true)).toThrow(/meer dan 20 MB/)
  })

  it('verstuurt naar aan, cc en bcc; de Bcc staat alleen in de kopie voor Verzonden', async () => {
    const pdf = path.join(tmp, 'Offerte_X.pdf')
    fs.writeFileSync(pdf, '%PDF-1.4 test')
    const { verstuurd, transport } = nepTransport()
    const kopieen: Buffer[] = []
    const r = await verstuur(box, 'Jim Luca', concept, controleerBijlagen([pdf], () => true), { transport, verzonden: async (_b, raw) => void kopieen.push(raw) })
    expect(r).toEqual({ ontvangers: ['klant@arbotaal.nl', 'collega@icares.nl', 'archief@icares.nl'], kopieInVerzonden: true })
    expect(verstuurd).toHaveLength(1)
    expect(verstuurd[0].envelope).toEqual({ from: 'jim-luca@icares.com', to: ['klant@arbotaal.nl', 'collega@icares.nl', 'archief@icares.nl'] })
    const raw = verstuurd[0].raw.toString()
    expect(raw).toMatch(/^From: Jim Luca <jim-luca@icares\.com>/m)
    expect(raw).toMatch(/^To: klant@arbotaal\.nl/m)
    expect(raw).toMatch(/^Cc: collega@icares\.nl/m)
    expect(raw).not.toMatch(/^Bcc:/m)
    expect(raw).toMatch(/^Subject: Offerte Icares/m)
    expect(raw).toContain('filename=Offerte_X.pdf')
    expect(raw).toContain('text/html')
    // Geen losse LF-regeleinden (de tekst had \n)
    expect(/[^\r]\n/.test(raw)).toBe(false)
    const kopie = kopieen[0].toString()
    expect(kopie).toMatch(/^Bcc: archief@icares\.nl/m)
    // Dezelfde mail: zelfde Message-ID
    expect(/^Message-ID: (.+)$/m.exec(kopie)?.[1]).toBe(/^Message-ID: (.+)$/m.exec(raw)?.[1])
  })

  it('mislukt de kopie in Verzonden, dan is de mail wel verstuurd (met waarschuwing)', async () => {
    const { verstuurd, transport } = nepTransport()
    const r = await verstuur(box, 'Jim Luca', concept, [], {
      transport,
      verzonden: async () => {
        throw new Error('geen map Verzonden gevonden in de mailbox')
      }
    })
    expect(verstuurd).toHaveLength(1)
    expect(r.kopieInVerzonden).toBe(false)
    expect(r.waarschuwing).toBe('De mail is verstuurd, maar er kon geen kopie in Verzonden worden gezet (geen map Verzonden gevonden in de mailbox).')
  })

  it('controleert aan en onderwerp voordat er iets verstuurd wordt', async () => {
    const { verstuurd, transport } = nepTransport()
    await expect(verstuur(box, 'J', { ...concept, aan: ' ' }, [], { transport })).rejects.toThrow('Vul bij Aan minstens één e-mailadres in.')
    await expect(verstuur(box, 'J', { ...concept, onderwerp: '' }, [], { transport })).rejects.toThrow('Vul een onderwerp in.')
    await expect(verstuur(box, 'J', { ...concept, cc: 'fout' }, [], { transport })).rejects.toThrow('"fout" is geen geldig e-mailadres.')
    expect(verstuurd).toHaveLength(0)
  })

  it('leesbare melding bij een fout van de mailserver', async () => {
    const transport = {
      sendMail: async () => {
        throw Object.assign(new Error('Invalid login: 535 Authentication failed'), { code: 'EAUTH', responseCode: 535 })
      }
    }
    await expect(verstuur(box, 'J', concept, [], { transport, verzonden: async () => {} })).rejects.toThrow(
      'Inloggen op de mailserver van Combell mislukt voor jim-luca@icares.com. Controleer het wachtwoord in de kluis (vermelding "Combell Jim").'
    )
    expect(smtpFout(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }), box).message).toMatch(/niet bereikbaar \(timeout\)/)
  })

  it('testmodus: schrijft de mail als .eml en .json, verstuurt niets', async () => {
    const { verstuurd, transport } = nepTransport()
    const map = path.join(tmp, 'mails')
    const r = await verstuur(box, 'Jim Luca', concept, [], { transport, testMap: map })
    expect(r.kopieInVerzonden).toBe(true)
    expect(verstuurd).toHaveLength(0)
    const json = fs.readdirSync(map).find((f) => f.endsWith('.json'))!
    expect(JSON.parse(fs.readFileSync(path.join(map, json), 'utf8'))).toEqual({ van: 'jim-luca@icares.com', ontvangers: ['klant@arbotaal.nl', 'collega@icares.nl', 'archief@icares.nl'], onderwerp: 'Offerte Icares', bijlagen: [] })
    expect(fs.readdirSync(map).some((f) => f.endsWith('.eml'))).toBe(true)
  })
})

describe('voorkeuren per gebruiker', () => {
  let bestand: string
  beforeEach(() => {
    bestand = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mail-vk-')), 'mail.json')
  })
  afterEach(() => fs.rmSync(path.dirname(bestand), { recursive: true, force: true }))

  it('onthoudt laatste mailbox en handtekening per gebruiker', () => {
    expect(voorkeurenVan('u1', bestand)).toEqual({ laatsteVan: undefined, handtekeningen: {} })
    bewaarLaatsteVan('u1', 'm2', bestand)
    bewaarHandtekening('u1', 'Info@Icares.nl', 'Groet,\nJim  \n', bestand)
    bewaarHandtekening('u2', 'info@icares.nl', 'Groet,\nPiet', bestand)
    expect(voorkeurenVan('u1', bestand)).toEqual({ laatsteVan: 'm2', handtekeningen: { 'info@icares.nl': 'Groet,\nJim' } })
    expect(voorkeurenVan('u2', bestand).handtekeningen['info@icares.nl']).toBe('Groet,\nPiet')
    bewaarHandtekening('u1', 'info@icares.nl', '  ', bestand)
    expect(voorkeurenVan('u1', bestand).handtekeningen).toEqual({})
  })

  it('gekoppelde adressen per gebruiker: toevoegen, vervangen en ontkoppelen', () => {
    const geheim = { iv: 'i', tag: 't', ct: 'c', epk: 'e' }
    bewaarKoppeling('u1', 'Jim-Luca@Icares.com', geheim, bestand)
    bewaarKoppeling('u1', 'hans@icares.nl', geheim, bestand)
    bewaarKoppeling('u1', 'jim-luca@icares.com', { ...geheim, ct: 'nieuw' }, bestand)
    expect(koppelingenVan('u1', bestand).map((k) => [k.adres, k.geheim.ct])).toEqual([
      ['hans@icares.nl', 'c'],
      ['jim-luca@icares.com', 'nieuw']
    ])
    expect(koppelingenVan('u2', bestand)).toEqual([])
    verwijderKoppeling('u1', 'hans@icares.nl', bestand)
    expect(koppelingenVan('u1', bestand).map((k) => k.adres)).toEqual(['jim-luca@icares.com'])
    // Het wachtwoord zelf staat nergens leesbaar in het bestand
    expect(fs.readFileSync(bestand, 'utf8')).not.toMatch(/wachtwoord|pass/i)
  })
})
