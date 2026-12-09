import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HR_STAFF, staffName } from '../src/shared/highrise'
import { addRecent, MAX_RECENT, recentIds } from '../src/main/highrise/recent'
import { newId, TeamStore, type TeamEvent } from '../src/main/highrise/team'


let tmp: string
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'highrise-team-'))
})
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
})

const ev = (e: Record<string, unknown>): TeamEvent => ({ v: 1, by: 'Jim', ...e }) as TeamEvent

describe('notities en taken (gedeelde map)', () => {
  it('schrijft één bestand per wijziging en een andere pc ziet hetzelfde', () => {
    const dir = path.join(tmp, 'Highrise - notities en taken')
    const a = new TeamStore(dir)
    a.write(ev({ type: 'note', id: 'n1', at: '2026-12-01T10:00:00.000Z', contactId: '1001', body: 'Eerste' }))
    a.write(ev({ type: 'note', id: 'n2', at: '2026-12-01T11:00:00.000Z', contactId: '1002', body: 'Tweede', by: 'Hans' }))
    a.write(ev({ type: 'task', id: 't1', at: '2026-12-01T12:00:00.000Z', text: 'Bellen', assignee: 'Karin', companyId: '1001', due: '2026-12-10' }))
    expect(fs.readdirSync(dir).filter((n) => n.endsWith('.json'))).toHaveLength(3)

    const b = new TeamStore(dir) // de "andere pc"
    b.refresh(true)
    expect(b.notes().map((n) => `${n.id}:${n.by}:${n.body}`).sort()).toEqual(['n1:Jim:Eerste', 'n2:Hans:Tweede'])
    expect(b.task('t1')).toMatchObject({ text: 'Bellen', assignee: 'Karin', companyId: '1001', due: '2026-12-10', createdBy: 'Jim' })
  })

  it('past wijzigingen toe op volgorde van tijd, ook als de bestanden in een andere volgorde binnenkomen', () => {
    const dir = path.join(tmp, 'team')
    const s = new TeamStore(dir)
    // later geschreven, maar eerder gebeurd: telt eerst
    s.write(ev({ type: 'task-update', id: 't1', at: '2026-12-02T09:00:00.000Z', done: true, by: 'Karin' }))
    s.write(ev({ type: 'task', id: 't1', at: '2026-12-01T09:00:00.000Z', text: 'Offerte sturen', assignee: 'Jim', companyId: '1001' }))
    s.write(ev({ type: 'task-update', id: 't1', at: '2026-12-01T10:00:00.000Z', assignee: 'Enzo', due: '2026-12-05' }))
    expect(s.task('t1')).toMatchObject({ assignee: 'Enzo', due: '2026-12-05', doneAt: '2026-12-02T09:00:00.000Z', doneBy: 'Karin' })

    s.write(ev({ type: 'task-update', id: 't1', at: '2026-12-03T09:00:00.000Z', done: false, due: null, text: 'Offerte nasturen' }))
    const t = s.task('t1')!
    expect(t.text).toBe('Offerte nasturen')
    expect(t.doneAt).toBeUndefined()
    expect(t.due).toBeUndefined()
  })

  it('verwijderen is definitief, ook als er daarna nog een wijziging binnenkomt', () => {
    const s = new TeamStore(path.join(tmp, 'team'))
    s.write(ev({ type: 'note', id: 'n1', at: '2026-12-01T10:00:00.000Z', contactId: '1001', body: 'Weg ermee' }))
    s.write(ev({ type: 'note-delete', id: 'n1', at: '2026-12-01T11:00:00.000Z' }))
    s.write(ev({ type: 'task', id: 't1', at: '2026-12-01T10:00:00.000Z', text: 'x', assignee: 'Jim', companyId: '1001' }))
    s.write(ev({ type: 'task-delete', id: 't1', at: '2026-12-01T11:00:00.000Z' }))
    s.write(ev({ type: 'task-update', id: 't1', at: '2026-12-01T12:00:00.000Z', done: true }))
    expect(s.notes()).toEqual([])
    expect(s.tasks()).toEqual([])
  })

  it('slaat halve of vreemde bestanden over en leest ze later alsnog', () => {
    const dir = path.join(tmp, 'team')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, 'half.json'), '{"v":1,"type":"note"')
    fs.writeFileSync(path.join(dir, 'vreemd.json'), JSON.stringify({ v: 2, type: 'note', id: 'x', at: 'x', by: 'x' }))
    fs.writeFileSync(path.join(dir, 'leesmij.txt'), 'geen json')
    const s = new TeamStore(dir)
    s.refresh(true)
    expect(s.notes()).toEqual([])
    // OneDrive is klaar met synchroniseren
    fs.writeFileSync(path.join(dir, 'half.json'), JSON.stringify(ev({ type: 'note', id: 'n1', at: '2026-12-01T10:00:00.000Z', contactId: '1', body: 'Nu wel' })))
    s.refresh(true)
    expect(s.notes().map((n) => n.body)).toEqual(['Nu wel'])
  })

  it('een map die (nog) niet bestaat geeft gewoon niets, en de SharePoint-map erboven wordt niet zelf aangemaakt', () => {
    const s = new TeamStore(path.join(tmp, 'bestaat-niet', 'team'))
    s.refresh(true)
    expect(s.notes()).toEqual([])
    expect(s.tasks()).toEqual([])
    expect(() => s.write(ev({ type: 'note', id: 'n1', at: '2026-12-01T10:00:00.000Z', contactId: '1', body: 'x' }))).toThrow(/niet bereikbaar/)
    expect(fs.existsSync(path.join(tmp, 'bestaat-niet'))).toBe(false)
  })

  it('maakt unieke ID\'s', () => {
    const ids = new Set(Array.from({ length: 200 }, newId))
    expect(ids.size).toBe(200)
  })
})

describe('medewerkers', () => {
  it('kent Jim, Hans, Karin, Jordy en Enzo en herkent de voornaam', () => {
    expect([...HR_STAFF]).toEqual(['Jim', 'Hans', 'Karin', 'Jordy', 'Enzo'])
    expect(staffName('karin de Vries')).toBe('Karin')
    expect(staffName('JIM')).toBe('Jim')
    expect(staffName('Pietje Puk')).toBeUndefined()
  })
})

describe('recent bekeken', () => {
  it('begint met de beginlijst en zet wat je bekijkt bovenaan, hooguit tien', () => {
    const file = path.join(tmp, 'recent.json')
    expect(recentIds(file, 'Jim')).toEqual([])
    const start = Array.from({ length: 10 }, (_, i) => `s${i}`)
    fs.writeFileSync(file, JSON.stringify({ start, users: {} }))
    expect(recentIds(file, 'Jim')).toEqual(start)

    expect(addRecent(file, 'Jim', 's5')).toEqual(['s5', 's0', 's1', 's2', 's3', 's4', 's6', 's7', 's8', 's9'])
    const list = addRecent(file, 'Jim', 'nieuw')
    expect(list[0]).toBe('nieuw')
    expect(list).toHaveLength(MAX_RECENT)
    expect(list).not.toContain('s9')
    expect(recentIds(file, 'Jim')).toEqual(list)
    // een collega heeft een eigen lijst
    expect(recentIds(file, 'Hans')).toEqual(start)
    addRecent(file, 'Hans', 'h1')
    expect(recentIds(file, 'Hans')[0]).toBe('h1')
    expect(recentIds(file, 'Jim')).toEqual(list)
  })

  it('een kapot bestand begint gewoon opnieuw', () => {
    const file = path.join(tmp, 'recent.json')
    fs.writeFileSync(file, '{kapot')
    expect(recentIds(file, 'Jim')).toEqual([])
    expect(addRecent(file, 'Jim', 'a')).toEqual(['a'])
  })
})
