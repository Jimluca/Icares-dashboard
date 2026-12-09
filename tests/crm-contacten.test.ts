import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HrContact } from '../src/shared/highrise'
import { TeamStore, type TeamEvent } from '../src/main/highrise/team'

vi.mock('electron', () => ({ safeStorage: { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() } }))
const { applyTeamContacts, withFields } = await import('../src/main/highrise/service')

let tmp: string
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-contacten-'))
})
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
})

const ev = (e: Record<string, unknown>): TeamEvent => ({ v: 1, by: 'Jim', ...e }) as TeamEvent
const c = (id: string, kind: HrContact['kind'], name: string, extra: Partial<HrContact> = {}): HrContact => ({
  id,
  kind,
  name,
  tags: [],
  contact: [],
  details: [],
  counts: { notes: 2, emails: 1, tasks: 0 },
  ...extra
})

describe('contacten en organisaties in CRM Icares', () => {
  it('nieuwe organisatie met een nieuwe persoon erbij, en een persoon uit Highrise eraan koppelen', () => {
    const t = new TeamStore(path.join(tmp, 'map'))
    t.write(ev({ type: 'contact', id: 'crm-org', at: '2026-12-09T09:00:00.000Z', kind: 'company', name: 'Nieuw College', contact: [{ label: 'Website (werk)', value: 'nieuwcollege.nl', link: true }], tags: ['VO'] }))
    t.write(ev({ type: 'contact', id: 'crm-p', at: '2026-12-09T09:00:01.000Z', kind: 'person', name: 'Anna de Vries', title: 'Decaan', companyId: 'crm-org', contact: [{ label: 'E-mail (werk)', value: 'anna@nieuwcollege.nl' }] }))
    t.write(ev({ type: 'contact-update', id: '1003', at: '2026-12-09T09:01:00.000Z', companyId: 'crm-org', tags: ['IP lead', 'VO'] }))
    const base = [c('1001', 'company', 'Summa College'), c('1003', 'person', 'Jan Jansen', { companyName: 'Bureau Zonder Record' })]
    const out = applyTeamContacts(base, t.contacts(), t.removedContacts())
    const org = out.find((x) => x.id === 'crm-org')!
    expect(org).toMatchObject({ kind: 'company', name: 'Nieuw College', crm: true, tags: ['VO'], addedBy: 'Jim' })
    expect(out.find((x) => x.id === 'crm-p')).toMatchObject({ title: 'Decaan', companyId: 'crm-org', companyName: 'Nieuw College' })
    const jan = out.find((x) => x.id === '1003')!
    expect(jan).toMatchObject({ companyId: 'crm-org', companyName: 'Nieuw College', tags: ['IP lead', 'VO'], edited: true })
    // Tellingen uit Highrise blijven staan
    expect(jan.counts).toEqual({ notes: 2, emails: 1, tasks: 0 })
  })

  it('hernoemen werkt door bij de personen; verwijderen haalt de koppeling weg', () => {
    const t = new TeamStore(path.join(tmp, 'map'))
    t.write(ev({ type: 'contact', id: 'crm-org', at: '2026-12-09T09:00:00.000Z', kind: 'company', name: 'Oude naam', contact: [] }))
    t.write(ev({ type: 'contact', id: 'crm-p', at: '2026-12-09T09:00:01.000Z', kind: 'person', name: 'Piet', companyId: 'crm-org', contact: [] }))
    t.write(ev({ type: 'contact-update', id: 'crm-org', at: '2026-12-09T09:02:00.000Z', name: 'Nieuwe naam' }))
    let out = applyTeamContacts([], t.contacts(), t.removedContacts())
    expect(out.find((x) => x.id === 'crm-p')!.companyName).toBe('Nieuwe naam')
    t.write(ev({ type: 'contact-delete', id: 'crm-org', at: '2026-12-09T09:03:00.000Z' }))
    out = applyTeamContacts([], t.contacts(), t.removedContacts())
    expect(out.map((x) => x.id)).toEqual(['crm-p'])
    expect(out[0].companyId).toBeUndefined()
  })

  it('een persoon losmaken van zijn organisatie en de functie wissen', () => {
    const t = new TeamStore(path.join(tmp, 'map'))
    t.write(ev({ type: 'contact-update', id: '1002', at: '2026-12-09T09:00:00.000Z', companyId: null, title: null }))
    const out = applyTeamContacts([c('1001', 'company', 'Summa'), c('1002', 'person', 'Imke', { companyId: '1001', companyName: 'Summa', title: 'Decaan' })], t.contacts(), t.removedContacts())
    const imke = out.find((x) => x.id === '1002')!
    expect(imke.companyId).toBeUndefined()
    expect(imke.companyName).toBeUndefined()
    expect(imke.title).toBeUndefined()
  })

  it('een aanpassing op een contact dat er niet (meer) is, maakt geen leeg contact', () => {
    const t = new TeamStore(path.join(tmp, 'map'))
    t.write(ev({ type: 'contact-update', id: '9999', at: '2026-12-09T09:00:00.000Z', name: 'Spook' }))
    expect(applyTeamContacts([], t.contacts(), t.removedContacts())).toEqual([])
  })

  it('contactgegevens uit het formulier: invullen, vervangen en weghalen; de rest blijft staan', () => {
    const now = [
      { label: 'Telefoon (thuis)', value: '040-1' },
      { label: 'E-mail (werk)', value: 'oud@x.nl' }
    ]
    expect(withFields(now, { email: 'nieuw@x.nl', website: 'x.nl', phone: '' })).toEqual([
      { label: 'Telefoon (thuis)', value: '040-1' },
      { label: 'E-mail (werk)', value: 'nieuw@x.nl' },
      { label: 'Website (werk)', value: 'x.nl', link: true }
    ])
    expect(withFields(now, { email: '' })).toEqual([{ label: 'Telefoon (thuis)', value: '040-1' }])
    expect(() => withFields([], { email: 'geen-adres' })).toThrow(/geen geldig e-mailadres/)
  })
})
