import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MailKop } from '../src/shared/mail'
import type { MailboxLogin } from '../src/main/mail/combell'
import type { ImapKlant } from '../src/main/mail/inbox'
import { controleer, Melder, meldingTekst, type Controle, type Gezien, type Melding } from '../src/main/mail/melder'
import { bewaarGezien, gezienVan, meldingenAan, zetMeldingen } from '../src/main/mail/voorkeuren'

const box: MailboxLogin = { id: 's', adres: 'support@icares.nl', titel: 'support@icares.nl webmail', soort: 'gedeeld', user: 'support@icares.nl', pass: 'x' }
const kop = (uid: number, gelezen = false): MailKop => ({ uid, van: `Afzender ${uid}`, vanAdres: `a${uid}@klant.nl`, onderwerp: `Mail ${uid}`, datum: '2026-12-02T09:00:00.000Z', gelezen, bijlagen: false })

/** Een melder met een nep-mailbox waarvan we de inhoud per ronde kunnen veranderen. */
function opzet() {
  let mails: MailKop[] = [kop(10, true), kop(11)]
  let uidValidity = '7'
  let storing = false
  const opslag = new Map<string, Gezien>()
  const meldingen: Melding[] = []
  const fouten: unknown[] = []
  const vanafLog: (number | null)[] = []
  const melder = new Melder({
    boxen: () => [box],
    gezien: { lees: (a) => opslag.get(a), bewaar: (a, g) => void opslag.set(a, g) },
    melden: (m) => void meldingen.push(m),
    fout: (e) => void fouten.push(e),
    controleer: async (_b, vanaf): Promise<Controle> => {
      vanafLog.push(vanaf)
      if (storing) throw new Error('geen internet')
      const hoogste = Math.max(0, ...mails.map((m) => m.uid))
      return { uidValidity, uidNext: hoogste + 1, ongelezen: mails.filter((m) => !m.gelezen).length, nieuw: vanaf === null ? [] : mails.filter((m) => m.uid >= vanaf) }
    }
  })
  return {
    melder,
    opslag,
    meldingen,
    fouten,
    vanafLog,
    zet: (m: MailKop[]) => void (mails = m),
    nieuweValidity: (v: string) => void (uidValidity = v),
    storing: (s: boolean) => void (storing = s)
  }
}

describe('melder: nieuwe mail op support@', () => {
  it('eerste keer: niets melden, wel de teller en tot waar het gezien is', async () => {
    const t = opzet()
    await t.melder.ronde()
    expect(t.vanafLog).toEqual([null])
    expect(t.meldingen).toEqual([{ mailboxId: 's', adres: 'support@icares.nl', ongelezen: 1, nieuw: [] }])
    expect(t.opslag.get('support@icares.nl')).toEqual({ uidValidity: '7', uid: 11 })
  })

  it('daarna: alleen nieuwe, ongelezen mails melden', async () => {
    const t = opzet()
    await t.melder.ronde()
    t.zet([kop(10, true), kop(11), kop(12), kop(13, true)])
    await t.melder.ronde()
    expect(t.vanafLog.at(-1)).toBe(12)
    expect(t.meldingen.at(-1)!.nieuw.map((m) => m.uid)).toEqual([12])
    expect(t.meldingen.at(-1)!.ongelezen).toBe(2)
    expect(t.opslag.get('support@icares.nl')).toEqual({ uidValidity: '7', uid: 13 })
    // Niets nieuws: niets melden
    await t.melder.ronde()
    expect(t.meldingen.at(-1)!.nieuw).toEqual([])
  })

  it('na opnieuw inloggen: meldt wat er intussen binnenkwam (opgeslagen stand)', async () => {
    const t = opzet()
    t.opslag.set('support@icares.nl', { uidValidity: '7', uid: 9 })
    await t.melder.ronde()
    expect(t.meldingen[0].nieuw.map((m) => m.uid)).toEqual([11])
  })

  it('mailbox opnieuw opgebouwd (andere UIDVALIDITY): niet alles opnieuw melden', async () => {
    const t = opzet()
    await t.melder.ronde()
    t.nieuweValidity('8')
    t.zet([kop(1), kop(2)])
    await t.melder.ronde()
    expect(t.meldingen.at(-1)!.nieuw).toEqual([])
    expect(t.opslag.get('support@icares.nl')).toEqual({ uidValidity: '8', uid: 2 })
  })

  it('storing: niets melden, geen fout naar het scherm, volgende keer gewoon verder', async () => {
    const t = opzet()
    t.storing(true)
    await t.melder.ronde()
    expect(t.meldingen).toEqual([])
    expect(t.fouten).toHaveLength(1)
    t.storing(false)
    await t.melder.ronde()
    expect(t.meldingen).toHaveLength(1)
  })

  it('gestopt (vergrendeld): niets meer melden', async () => {
    const t = opzet()
    t.melder.stop()
    await t.melder.ronde()
    expect(t.vanafLog).toEqual([])
    expect(t.meldingen).toEqual([])
  })

  it('tekst van de Windows-melding', () => {
    expect(meldingTekst({ mailboxId: 's', adres: 'support@icares.nl', ongelezen: 1, nieuw: [kop(12)] })).toEqual({ titel: 'Nieuwe mail op support@icares.nl', tekst: 'Afzender 12\nMail 12' })
    expect(meldingTekst({ mailboxId: 's', adres: 'support@icares.nl', ongelezen: 3, nieuw: [kop(12), kop(13), kop(14)] })).toEqual({
      titel: '3 nieuwe mails op support@icares.nl',
      tekst: 'Laatste: Afzender 14 – Mail 14'
    })
  })
})

describe('controleer via IMAP (nep-server)', () => {
  function klant(uids: number[], uidNext: number) {
    const log: string[] = []
    const c = {
      mailbox: { exists: uids.length, uidNext, uidValidity: 7n },
      connect: async () => void log.push('connect'),
      logout: async () => void log.push('logout'),
      getMailboxLock: async (_p: string, o?: { readOnly?: boolean }) => {
        log.push(`lock ${o?.readOnly ? 'lezen' : 'schrijven'}`)
        return { path: 'INBOX', release: () => void log.push('release') }
      },
      fetch: async function* (bereik: string, _q: unknown, o?: { uid?: boolean }) {
        log.push(`fetch ${bereik}${o?.uid ? ' uid' : ''}`)
        // Zoals een echte server: "N:*" geeft altijd minstens de laatste mail, ook als die ouder is dan N
        for (const uid of uids) yield { seq: uid, uid, flags: new Set<string>(), envelope: { subject: `Mail ${uid}`, from: [{ address: 'a@b.nl' }] } }
      },
      search: async () => uids
    }
    return { log, maak: () => c as unknown as ImapKlant }
  }
  it('eerste keer alleen de stand, daarna de nieuwe mails op UID', async () => {
    const a = klant([10, 11], 12)
    expect(await controleer(box, null, a.maak)).toEqual({ uidValidity: '7', uidNext: 12, ongelezen: 2, nieuw: [] })
    expect(a.log).toEqual(['connect', 'lock lezen', 'release', 'logout'])
    const b = klant([11, 12], 13)
    const r = await controleer(box, 12, b.maak)
    expect(r.nieuw.map((m) => m.uid)).toEqual([12])
    expect(b.log).toContain('fetch 12:* uid')
    // Geen nieuwe mail: niet eens ophalen
    const c = klant([11], 12)
    expect((await controleer(box, 12, c.maak)).nieuw).toEqual([])
    expect(c.log.some((r) => r.startsWith('fetch'))).toBe(false)
  })
})

describe('voorkeuren voor meldingen', () => {
  it('gezien en aan/uit per gebruiker; standaard aan', () => {
    const bestand = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mail-mld-')), 'mail.json')
    try {
      expect(gezienVan('u1', 'support@icares.nl', bestand)).toBeUndefined()
      bewaarGezien('u1', 'Support@icares.nl', { uidValidity: '7', uid: 12 }, bestand)
      expect(gezienVan('u1', 'support@icares.nl', bestand)).toEqual({ uidValidity: '7', uid: 12 })
      expect(gezienVan('u2', 'support@icares.nl', bestand)).toBeUndefined()
      expect(meldingenAan('u1', bestand)).toBe(true)
      zetMeldingen('u1', false, bestand)
      expect(meldingenAan('u1', bestand)).toBe(false)
      expect(meldingenAan('u2', bestand)).toBe(true)
    } finally {
      fs.rmSync(path.dirname(bestand), { recursive: true, force: true })
    }
  })
})
