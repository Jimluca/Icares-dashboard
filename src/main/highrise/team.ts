// Notities en taken die in het dashboard gemaakt worden. Gedeeld met collega's via de SharePoint-map (OneDrive):
// één klein JSON-bestand per wijziging, zodat twee pc's nooit hetzelfde bestand tegelijk aanpassen
// (dan maakt OneDrive conflictkopieën). De huidige stand = alle wijzigingen op volgorde van tijd.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

interface Base {
  v: 1
  /** Waar de wijziging over gaat (notitie- of taak-ID) */
  id: string
  /** ISO-tijd (UTC) */
  at: string
  by: string
}
export type TeamEvent =
  | (Base & { type: 'note'; contactId: string; body: string })
  | (Base & { type: 'note-delete' })
  | (Base & { type: 'task'; text: string; assignee: string; companyId: string; personId?: string; due?: string })
  | (Base & { type: 'task-update'; done?: boolean; assignee?: string; due?: string | null; text?: string })
  | (Base & { type: 'task-delete' })

export interface TeamNote {
  id: string
  contactId: string
  body: string
  at: string
  by: string
}

export interface TeamTask {
  id: string
  text: string
  assignee: string
  companyId: string
  personId?: string
  due?: string
  createdAt: string
  createdBy: string
  doneAt?: string
  doneBy?: string
}

const TYPES = new Set(['note', 'note-delete', 'task', 'task-update', 'task-delete'])

function valid(e: unknown): e is TeamEvent {
  const x = e as Partial<TeamEvent> | null
  return !!x && x.v === 1 && TYPES.has(String(x.type)) && typeof x.id === 'string' && typeof x.at === 'string' && typeof x.by === 'string'
}

/** Nieuwe ID's: tijd + toeval, zodat ze ook tussen pc's niet botsen. */
export const newId = (): string => `${Date.now().toString(36)}${crypto.randomBytes(5).toString('hex')}`

export class TeamStore {
  /** bestandsnaam -> inhoud (null = onleesbaar, bijv. nog niet helemaal gesynchroniseerd) */
  private readonly files = new Map<string, TeamEvent | null>()
  private lastRead = 0
  private cache: { notes: Map<string, TeamNote>; tasks: Map<string, TeamTask> } | null = null

  constructor(readonly dir: string) {}

  /** Nieuwe bestanden van collega's inlezen (hooguit eens per paar seconden, tenzij force). */
  refresh(force = false): void {
    if (!force && Date.now() - this.lastRead < 2000) return
    this.lastRead = Date.now()
    let names: string[]
    try {
      names = fs.readdirSync(this.dir).filter((n) => n.endsWith('.json'))
    } catch {
      return // map (nog) niet bereikbaar: wat we al hebben, blijft staan
    }
    let changed = false
    for (const name of names) {
      if (this.files.get(name)) continue
      let e: TeamEvent | null = null
      try {
        const parsed: unknown = JSON.parse(fs.readFileSync(path.join(this.dir, name), 'utf8'))
        e = valid(parsed) ? parsed : null
      } catch {
        e = null
      }
      if (e || !this.files.has(name)) changed = true
      this.files.set(name, e)
    }
    if (changed) this.cache = null
  }

  /** Eén wijziging bewaren (een nieuw bestand). */
  write(e: TeamEvent): void {
    // Alleen de map zelf aanmaken, niet de SharePoint-map erboven: anders ontstaat er een lokale map die niet gedeeld wordt
    if (!fs.existsSync(path.dirname(this.dir))) throw new Error(`De map voor notities en taken is niet bereikbaar: ${this.dir}`)
    fs.mkdirSync(this.dir, { recursive: true })
    const name = `${e.at.replace(/[:.]/g, '-')}_${e.type}_${crypto.randomBytes(4).toString('hex')}.json`
    fs.writeFileSync(path.join(this.dir, name), JSON.stringify(e, null, 1), { flag: 'wx' })
    this.files.set(name, e)
    this.cache = null
  }

  private state(): { notes: Map<string, TeamNote>; tasks: Map<string, TeamTask> } {
    if (this.cache) return this.cache
    const events = [...this.files.entries()]
      .filter((x): x is [string, TeamEvent] => !!x[1])
      .sort((a, b) => a[1].at.localeCompare(b[1].at) || a[0].localeCompare(b[0]))
      .map((x) => x[1])
    const notes = new Map<string, TeamNote>()
    const tasks = new Map<string, TeamTask>()
    const deleted = new Set<string>()
    for (const e of events) {
      if (e.type === 'note') {
        if (!deleted.has(e.id)) notes.set(e.id, { id: e.id, contactId: e.contactId, body: e.body, at: e.at, by: e.by })
      } else if (e.type === 'note-delete') {
        deleted.add(e.id)
        notes.delete(e.id)
      } else if (e.type === 'task') {
        if (deleted.has(e.id)) continue
        tasks.set(e.id, {
          id: e.id,
          text: e.text,
          assignee: e.assignee,
          companyId: e.companyId,
          ...(e.personId ? { personId: e.personId } : {}),
          ...(e.due ? { due: e.due } : {}),
          createdAt: e.at,
          createdBy: e.by
        })
      } else if (e.type === 'task-update') {
        const t = tasks.get(e.id)
        if (!t) continue
        if (e.text !== undefined) t.text = e.text
        if (e.assignee !== undefined) t.assignee = e.assignee
        if (e.due === null) delete t.due
        else if (e.due !== undefined) t.due = e.due
        if (e.done === true) {
          t.doneAt = e.at
          t.doneBy = e.by
        } else if (e.done === false) {
          delete t.doneAt
          delete t.doneBy
        }
      } else if (e.type === 'task-delete') {
        deleted.add(e.id)
        tasks.delete(e.id)
      }
    }
    this.cache = { notes, tasks }
    return this.cache
  }

  notes(): TeamNote[] {
    return [...this.state().notes.values()]
  }

  note(id: string): TeamNote | undefined {
    return this.state().notes.get(id)
  }

  tasks(): TeamTask[] {
    return [...this.state().tasks.values()]
  }

  task(id: string): TeamTask | undefined {
    return this.state().tasks.get(id)
  }
}
