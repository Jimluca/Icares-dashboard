import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { firstDue, nextDue } from '../src/shared/highrise'
import { TeamStore, type TeamEvent } from '../src/main/highrise/team'

let tmp: string
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-taken-'))
})
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
})

const ev = (e: Record<string, unknown>): TeamEvent => ({ v: 1, by: 'Jim', ...e }) as TeamEvent

describe('herhalen: de volgende keer', () => {
  it('laatste dag en laatste werkdag van de maand', () => {
    expect(nextDue('2026-12-31', 'month-end', '2026-12-31')).toBe('2027-01-31')
    expect(nextDue('2027-01-31', 'month-end', '2027-01-31')).toBe('2027-02-28')
    // januari 2027: de 31e is een zondag, de 30e een zaterdag
    expect(nextDue('2026-12-31', 'month-last-workday', '2026-12-31')).toBe('2027-01-29')
    expect(nextDue('2027-01-29', 'month-last-workday', '2027-01-29')).toBe('2027-02-26')
  })

  it('elke maand op de 31e: in februari de laatste dag, daarna weer de 31e', () => {
    expect(nextDue('2027-01-31', 'monthly', '2027-01-31')).toBe('2027-02-28')
    expect(nextDue('2027-02-28', 'monthly', '2027-02-28', 31)).toBe('2027-03-31')
    expect(nextDue('2026-11-15', 'quarterly', '2026-11-15')).toBe('2027-02-15')
    expect(nextDue('2026-12-09', 'yearly', '2026-12-09')).toBe('2027-12-09')
  })

  it('werkdagen slaan het weekend over; elke week is zeven dagen later', () => {
    expect(nextDue('2026-12-11', 'weekdays', '2026-12-11')).toBe('2026-12-14') // vrijdag -> maandag
    expect(nextDue('2026-12-09', 'weekly', '2026-12-09')).toBe('2026-12-16')
    expect(nextDue('2026-12-09', 'daily', '2026-12-09')).toBe('2026-12-10')
  })

  it('te laat afgevinkt: niet in het verleden uitkomen', () => {
    expect(nextDue('2026-10-30', 'month-last-workday', '2026-12-09')).toBe('2026-12-31')
    expect(nextDue('2026-12-01', 'daily', '2026-12-09')).toBe('2026-12-10')
  })

  it('de eerste keer vanaf vandaag', () => {
    expect(firstDue('month-last-workday', '2026-12-09')).toBe('2026-12-31')
    expect(firstDue('month-last-workday', '2027-01-30')).toBe('2027-02-26') // na de laatste werkdag: volgende maand
    expect(firstDue('month-end', '2027-02-10')).toBe('2027-02-28')
    expect(firstDue('weekdays', '2026-12-12')).toBe('2026-12-14') // zaterdag -> maandag
    expect(firstDue('weekly', '2026-12-09')).toBe('2026-12-09')
  })
})

describe('taken in de gedeelde map', () => {
  it('een taak zonder organisatie (eigen taak) en aanpassen van tekst, datum en organisatie', () => {
    const t = new TeamStore(path.join(tmp, 'taken'))
    t.write(ev({ type: 'task', id: 't1', at: '2026-12-09T08:00:00.000Z', text: 'Facturen nalopen', assignee: 'Jim' }))
    expect(t.task('t1')).toMatchObject({ text: 'Facturen nalopen', assignee: 'Jim' })
    expect(t.task('t1')!.companyId).toBeUndefined()
    t.write(ev({ type: 'task-update', id: 't1', at: '2026-12-09T09:00:00.000Z', text: 'Facturen controleren', due: '2026-12-10', companyId: '1001' }))
    expect(t.task('t1')).toMatchObject({ text: 'Facturen controleren', due: '2026-12-10', companyId: '1001' })
    t.write(ev({ type: 'task-update', id: 't1', at: '2026-12-09T09:30:00.000Z', companyId: null }))
    expect(t.task('t1')!.companyId).toBeUndefined()
  })

  it('herhalend: afvinken schuift door, de afgevinkte keer blijft bij "afgerond"', () => {
    const t = new TeamStore(path.join(tmp, 'taken'))
    t.write(ev({ type: 'task', id: 'f', at: '2026-11-01T08:00:00.000Z', text: 'Facturen controleren', assignee: 'Jim', due: '2026-11-30', repeat: 'month-last-workday' }))
    t.write(ev({ type: 'task-update', id: 'f', at: '2026-11-30T15:00:00.000Z', done: true, by: 'Karin' }))
    const open = t.task('f')!
    expect(open.doneAt).toBeUndefined()
    expect(open.due).toBe('2026-12-31')
    const done = t.tasks().filter((x) => x.occurrenceOf === 'f')
    expect(done).toHaveLength(1)
    expect(done[0]).toMatchObject({ doneBy: 'Karin', due: '2026-11-30', text: 'Facturen controleren' })
    expect(done[0].repeat).toBeUndefined()

    // Herhalen uitzetten en dan afvinken: gewoon klaar
    t.write(ev({ type: 'task-update', id: 'f', at: '2026-12-31T15:00:00.000Z', repeat: null }))
    t.write(ev({ type: 'task-update', id: 'f', at: '2026-12-31T15:01:00.000Z', done: true }))
    expect(t.task('f')!.doneAt).toBe('2026-12-31T15:01:00.000Z')

    // Verwijderen: ook de afgevinkte keren weg
    t.write(ev({ type: 'task-delete', id: 'f', at: '2027-01-01T08:00:00.000Z' }))
    expect(t.tasks()).toEqual([])
  })

  it('herhalen zonder datum doet niets (een herhalende taak heeft altijd een datum)', () => {
    const t = new TeamStore(path.join(tmp, 'taken'))
    t.write(ev({ type: 'task', id: 'x', at: '2026-12-09T08:00:00.000Z', text: 'Zonder datum', assignee: 'Jim', repeat: 'weekly' }))
    expect(t.task('x')!.repeat).toBeUndefined()
  })
})

describe('homescreen: toewijzen, support-mail en to-do', () => {
  it('onthoudt wie een taak aan iemand gaf (voor de melding), en weer leeg bij "nog niemand"', () => {
    const t = new TeamStore(path.join(tmp, 'taken'))
    t.write(ev({ type: 'task', id: 'a', at: '2026-12-09T08:00:00.000Z', text: 'Bellen', assignee: 'Jim', by: 'Karin Verbaandert' }))
    expect(t.task('a')!.assignedBy).toBe('Karin Verbaandert')
    t.write(ev({ type: 'task-update', id: 'a', at: '2026-12-09T08:01:00.000Z', assignee: 'Hans', by: 'Jim Luca' }))
    expect(t.task('a')).toMatchObject({ assignee: 'Hans', assignedBy: 'Jim Luca' })
    t.write(ev({ type: 'task-update', id: 'a', at: '2026-12-09T08:02:00.000Z', assignee: '', by: 'Hans' }))
    expect(t.task('a')!.assignee).toBe('')
    expect(t.task('a')!.assignedBy).toBeUndefined()
  })

  it('dezelfde support-mail van twee pc\'s: één taak, en afvinken blijft staan', () => {
    const t = new TeamStore(path.join(tmp, 'taken'))
    const source = { kind: 'support-mail', mailbox: 'support@icares.nl', uid: 5, from: 'Klant', subject: 'Vraag', date: '2026-12-09T08:00:00.000Z' }
    expect(t.writeOnce(ev({ type: 'task', id: 'sup-1', at: '2026-12-09T08:00:00.000Z', text: 'Support-mail: Vraag', assignee: '', source }), 'sup-1')).toBe(true)
    expect(t.writeOnce(ev({ type: 'task', id: 'sup-1', at: '2026-12-09T08:00:01.000Z', text: 'Support-mail: Vraag', assignee: '', source }), 'sup-1')).toBe(false)
    t.write(ev({ type: 'task-update', id: 'sup-1', at: '2026-12-09T08:05:00.000Z', done: true }))
    // Een conflictkopie van OneDrive met dezelfde taak (later ingelezen) zet hem niet terug op open
    fs.writeFileSync(path.join(tmp, 'taken', 'task_sup-1-PC2.json'), JSON.stringify(ev({ type: 'task', id: 'sup-1', at: '2026-12-09T08:00:02.000Z', text: 'Support-mail: Vraag', assignee: '', source })))
    t.refresh(true)
    expect(t.tasks().filter((x) => x.id === 'sup-1')).toHaveLength(1)
    expect(t.task('sup-1')!.doneAt).toBe('2026-12-09T08:05:00.000Z')
    expect(t.task('sup-1')!.source).toMatchObject({ uid: 5, subject: 'Vraag' })
  })

  it('de to-do-lijst is van de eigenaar: een ander kan hem niet afvinken of weghalen', () => {
    const t = new TeamStore(path.join(tmp, 'taken'))
    t.write(ev({ type: 'todo', id: 'd1', at: '2026-12-09T08:00:00.000Z', text: 'Printer', by: 'Jim' }))
    t.write(ev({ type: 'todo', id: 'd2', at: '2026-12-09T08:00:00.000Z', text: 'Van Hans', by: 'Hans' }))
    expect(t.todos('Jim').map((x) => x.text)).toEqual(['Printer'])
    t.write(ev({ type: 'todo-update', id: 'd1', at: '2026-12-09T08:01:00.000Z', done: true, by: 'Hans' }))
    t.write(ev({ type: 'todo-delete', id: 'd1', at: '2026-12-09T08:02:00.000Z', by: 'Hans' }))
    expect(t.todo('d1')!.doneAt).toBeUndefined()
    t.write(ev({ type: 'todo-update', id: 'd1', at: '2026-12-09T08:03:00.000Z', done: true, by: 'Jim' }))
    expect(t.todo('d1')!.doneAt).toBe('2026-12-09T08:03:00.000Z')
    t.write(ev({ type: 'todo-delete', id: 'd1', at: '2026-12-09T08:04:00.000Z', by: 'Jim' }))
    expect(t.todos('Jim')).toEqual([])
  })
})

describe('naam in de takenlijst en to-do per dag', () => {
  it('herkent de voornaam ook met een streepje', async () => {
    const { staffName } = await import('../src/shared/highrise')
    expect(staffName('Jim-Luca Widdershoven')).toBe('Jim')
    expect(staffName('jim luca')).toBe('Jim')
    expect(staffName('Super admin')).toBeUndefined()
  })

  it('een to-do hoort bij een dag (zonder dag: de dag waarop hij gemaakt is)', () => {
    const t = new TeamStore(path.join(tmp, 'taken'))
    t.write(ev({ type: 'todo', id: 'a', at: '2026-12-09T08:00:00.000Z', text: 'Morgen doen', day: '2026-12-10' }))
    t.write(ev({ type: 'todo', id: 'b', at: '2026-12-09T08:00:00.000Z', text: 'Oud punt' }))
    expect(t.todo('a')!.day).toBe('2026-12-10')
    expect(t.todo('b')!.day).toBe('2026-12-09')
  })
})
