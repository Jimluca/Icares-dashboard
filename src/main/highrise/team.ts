// Notities en taken die in het dashboard gemaakt worden. Gedeeld met collega's via de SharePoint-map (OneDrive):
// één klein JSON-bestand per wijziging, zodat twee pc's nooit hetzelfde bestand tegelijk aanpassen
// (dan maakt OneDrive conflictkopieën). De huidige stand = alle wijzigingen op volgorde van tijd.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { dayOf, HR_REPEATS, nextDue, type HrField, type HrRepeat, type HrTaskSource } from '../../shared/highrise'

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
  | (Base & { type: 'task'; text: string; assignee: string; companyId?: string; personId?: string; due?: string; repeat?: HrRepeat; source?: HrTaskSource })
  | (Base & {
      type: 'task-update'
      done?: boolean
      assignee?: string
      due?: string | null
      text?: string
      repeat?: HrRepeat | null
      /** null = geen organisatie meer (en dan ook geen persoon) */
      companyId?: string | null
    })
  | (Base & { type: 'task-delete' })
  // Contacten en organisaties die in CRM Icares gemaakt zijn (id "crm-…"), en aanpassingen op elk contact
  | (Base & { type: 'contact'; kind: 'company' | 'person'; name: string; title?: string; companyId?: string; contact: HrField[]; tags?: string[]; background?: string; via?: 'mail' })
  | (Base & {
      type: 'contact-update'
      name?: string
      title?: string | null
      /** null = niet meer bij een organisatie */
      companyId?: string | null
      contact?: HrField[]
      tags?: string[]
      background?: string | null
    })
  | (Base & { type: 'contact-delete' })
  // Eigen to-do-lijst: alleen de eigenaar (by) ziet hem
  | (Base & { type: 'todo'; text: string; day?: string })
  | (Base & { type: 'todo-update'; done?: boolean; text?: string })
  | (Base & { type: 'todo-delete' })
  // Een verstuurde mail, bij de contacten waar hij naartoe ging (zie mailarchief.ts)
  | (Base & {
      type: 'mail'
      mailbox: string
      from: string
      to: string[]
      cc?: string[]
      subject: string
      body: string
      /** Wanneer verstuurd (ISO) */
      sentAt: string
      contactIds: string[]
      files?: TeamFile[]
    })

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
  companyId?: string
  personId?: string
  due?: string
  repeat?: HrRepeat
  /** Herhalend: de dag in de maand waarop hij valt (31 = steeds de laatste dag) */
  anchor?: number
  /** Een afgevinkte keer van een herhalende taak */
  occurrenceOf?: string
  /** Wie hem aan de huidige persoon gaf */
  assignedBy?: string
  source?: HrTaskSource
  createdAt: string
  createdBy: string
  doneAt?: string
  doneBy?: string
}

export interface TeamTodo {
  id: string
  owner: string
  text: string
  /** YYYY-MM-DD */
  day: string
  createdAt: string
  doneAt?: string
}

/** Een bijlage van een verstuurde mail, bewaard in de SharePoint-map (pad vanaf die map) */
export interface TeamFile {
  name: string
  size: number
  /** Leeg als het bestand te groot was om te bewaren */
  path?: string
}

export interface TeamMail {
  id: string
  mailbox: string
  from: string
  to: string[]
  cc: string[]
  subject: string
  body: string
  sentAt: string
  contactIds: string[]
  files: TeamFile[]
  by: string
}

/** Een contact uit CRM Icares (created), of de aanpassingen op een contact uit Highrise (created = false). */
export interface TeamContact {
  id: string
  created: boolean
  kind?: 'company' | 'person'
  name?: string
  /** null = gewist */
  title?: string | null
  companyId?: string | null
  contact?: HrField[]
  tags?: string[]
  background?: string | null
  /** Automatisch gemaakt bij een verstuurde mail */
  via?: 'mail'
  createdAt: string
  createdBy: string
  updatedAt: string
  updatedBy: string
}

const isRepeat = (r: unknown): r is HrRepeat => (HR_REPEATS as readonly string[]).includes(String(r))
const anchorOf = (due: string | undefined): number | undefined => (due ? Number(due.slice(8, 10)) : undefined)

const TYPES = new Set(['note', 'note-delete', 'task', 'task-update', 'task-delete', 'contact', 'contact-update', 'contact-delete', 'mail', 'todo', 'todo-update', 'todo-delete'])

function valid(e: unknown): e is TeamEvent {
  const x = e as Partial<TeamEvent> | null
  return !!x && x.v === 1 && TYPES.has(String(x.type)) && typeof x.id === 'string' && typeof x.at === 'string' && typeof x.by === 'string'
}

/** Nieuwe ID's: tijd + toeval, zodat ze ook tussen pc's niet botsen. */
export const newId = (): string => `${Date.now().toString(36)}${crypto.randomBytes(5).toString('hex')}`

interface State {
  todos: Map<string, TeamTodo>
  mails: Map<string, TeamMail>
  notes: Map<string, TeamNote>
  tasks: Map<string, TeamTask>
  contacts: Map<string, TeamContact>
  goneContacts: Set<string>
}

export class TeamStore {
  /** bestandsnaam -> inhoud (null = onleesbaar, bijv. nog niet helemaal gesynchroniseerd) */
  private readonly files = new Map<string, TeamEvent | null>()
  private lastRead = 0
  private cache: State | null = null
  /** Telt op bij elke wijziging (eigen of van een collega): dan moet het overzicht opnieuw opgebouwd worden */
  version = 0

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
    if (changed) {
      this.cache = null
      this.version++
    }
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
    this.version++
  }

  private state(): State {
    if (this.cache) return this.cache
    const events = [...this.files.entries()]
      .filter((x): x is [string, TeamEvent] => !!x[1])
      .sort((a, b) => a[1].at.localeCompare(b[1].at) || a[0].localeCompare(b[0]))
      .map((x) => x[1])
    const notes = new Map<string, TeamNote>()
    const tasks = new Map<string, TeamTask>()
    const contacts = new Map<string, TeamContact>()
    const goneContacts = new Set<string>()
    const mails = new Map<string, TeamMail>()
    const todos = new Map<string, TeamTodo>()
    const deleted = new Set<string>()
    for (const e of events) {
      if (e.type === 'note') {
        if (!deleted.has(e.id)) notes.set(e.id, { id: e.id, contactId: e.contactId, body: e.body, at: e.at, by: e.by })
      } else if (e.type === 'note-delete') {
        deleted.add(e.id)
        notes.delete(e.id)
      } else if (e.type === 'task') {
        // Dezelfde taak twee keer (bijv. dezelfde support-mail op twee pc's): de eerste telt
        if (deleted.has(e.id) || tasks.has(e.id)) continue
        const repeat = isRepeat(e.repeat) && e.due ? e.repeat : undefined
        tasks.set(e.id, {
          id: e.id,
          text: e.text,
          assignee: e.assignee,
          ...(e.companyId ? { companyId: e.companyId } : {}),
          ...(e.personId ? { personId: e.personId } : {}),
          ...(e.due ? { due: e.due } : {}),
          ...(repeat ? { repeat, anchor: anchorOf(e.due) } : {}),
          ...(e.assignee ? { assignedBy: e.by } : {}),
          ...(e.source ? { source: e.source } : {}),
          createdAt: e.at,
          createdBy: e.by
        })
      } else if (e.type === 'task-update') {
        const t = tasks.get(e.id)
        if (!t) continue
        if (e.text !== undefined) t.text = e.text
        if (e.assignee !== undefined && e.assignee !== t.assignee) {
          t.assignee = e.assignee
          if (e.assignee) t.assignedBy = e.by
          else delete t.assignedBy
        }
        if (e.companyId === null) {
          delete t.companyId
          delete t.personId
        } else if (e.companyId !== undefined && e.companyId !== t.companyId) {
          t.companyId = e.companyId
          delete t.personId
        }
        if (e.due === null) delete t.due
        else if (e.due !== undefined) {
          t.due = e.due
          if (t.repeat) t.anchor = anchorOf(e.due)
        }
        if (e.repeat === null) {
          delete t.repeat
          delete t.anchor
        } else if (isRepeat(e.repeat)) {
          t.repeat = e.repeat
          t.anchor = anchorOf(t.due)
        }
        if (t.repeat && !t.due) {
          delete t.repeat
          delete t.anchor
        }
        if (e.done === true) {
          if (t.repeat && t.due && !t.occurrenceOf) {
            // Herhalend: deze keer staat bij "afgerond", de taak zelf schuift door naar de volgende keer
            const id = `${t.id}@${e.at}`
            const { repeat: _r, anchor: _a, ...rest } = t
            tasks.set(id, { ...rest, id, occurrenceOf: t.id, doneAt: e.at, doneBy: e.by })
            t.due = nextDue(t.due, t.repeat, dayOf(new Date(e.at)), t.anchor)
          } else {
            t.doneAt = e.at
            t.doneBy = e.by
          }
        } else if (e.done === false) {
          delete t.doneAt
          delete t.doneBy
        }
      } else if (e.type === 'task-delete') {
        deleted.add(e.id)
        tasks.delete(e.id)
        // Een herhalende taak weg: ook de afgevinkte keren
        for (const [id, x] of tasks) if (x.occurrenceOf === e.id) tasks.delete(id)
      } else if (e.type === 'contact') {
        if (goneContacts.has(e.id) || contacts.get(e.id)?.created) continue
        contacts.set(e.id, {
          id: e.id,
          created: true,
          kind: e.kind === 'company' ? 'company' : 'person',
          name: e.name,
          ...(e.title ? { title: e.title } : {}),
          ...(e.companyId ? { companyId: e.companyId } : {}),
          contact: Array.isArray(e.contact) ? e.contact : [],
          tags: Array.isArray(e.tags) ? e.tags : [],
          ...(e.background ? { background: e.background } : {}),
          ...(e.via ? { via: e.via } : {}),
          createdAt: e.at,
          createdBy: e.by,
          updatedAt: e.at,
          updatedBy: e.by
        })
      } else if (e.type === 'contact-update') {
        if (goneContacts.has(e.id)) continue
        const c = contacts.get(e.id) ?? { id: e.id, created: false, createdAt: e.at, createdBy: e.by, updatedAt: e.at, updatedBy: e.by }
        if (typeof e.name === 'string' && e.name.trim()) c.name = e.name
        if (e.title !== undefined) c.title = e.title
        if (e.companyId !== undefined) c.companyId = e.companyId
        if (Array.isArray(e.contact)) c.contact = e.contact
        if (Array.isArray(e.tags)) c.tags = e.tags
        if (e.background !== undefined) c.background = e.background
        c.updatedAt = e.at
        c.updatedBy = e.by
        contacts.set(e.id, c)
      } else if (e.type === 'contact-delete') {
        goneContacts.add(e.id)
        contacts.delete(e.id)
      } else if (e.type === 'todo') {
        const day = typeof e.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.day) ? e.day : dayOf(new Date(e.at))
        if (!todos.has(e.id) && !deleted.has(e.id)) todos.set(e.id, { id: e.id, owner: e.by, text: String(e.text ?? ''), day, createdAt: e.at })
      } else if (e.type === 'todo-update') {
        const t = todos.get(e.id)
        if (!t || t.owner !== e.by) continue // alleen de eigenaar
        if (typeof e.text === 'string' && e.text.trim()) t.text = e.text
        if (e.done === true) t.doneAt = e.at
        else if (e.done === false) delete t.doneAt
      } else if (e.type === 'todo-delete') {
        const t = todos.get(e.id)
        if (!t || t.owner !== e.by) continue
        deleted.add(e.id)
        todos.delete(e.id)
      } else if (e.type === 'mail') {
        if (mails.has(e.id) || !Array.isArray(e.contactIds)) continue // dezelfde mail twee keer (twee pc's): één keer tonen
        mails.set(e.id, {
          id: e.id,
          mailbox: String(e.mailbox ?? ''),
          from: String(e.from ?? ''),
          to: Array.isArray(e.to) ? e.to : [],
          cc: Array.isArray(e.cc) ? e.cc : [],
          subject: String(e.subject ?? ''),
          body: String(e.body ?? ''),
          sentAt: String(e.sentAt ?? e.at),
          contactIds: e.contactIds.map(String),
          files: Array.isArray(e.files) ? e.files : [],
          by: e.by
        })
      }
    }
    this.cache = { notes, tasks, contacts, goneContacts, mails, todos }
    return this.cache
  }

  /** De to-do-lijst van één gebruiker */
  todos(owner: string): TeamTodo[] {
    return [...this.state().todos.values()].filter((t) => t.owner === owner)
  }

  todo(id: string): TeamTodo | undefined {
    return this.state().todos.get(id)
  }

  /** Verstuurde mails bij contacten */
  mails(): TeamMail[] {
    return [...this.state().mails.values()]
  }

  hasMail(id: string): boolean {
    this.refresh()
    return this.state().mails.has(id)
  }

  /**
   * Eén wijziging met een vaste bestandsnaam bewaren: staat die er al (van deze of een andere pc), dan niets doen.
   * Voor dingen die twee pc's tegelijk kunnen doen (dezelfde mail, hetzelfde automatisch gemaakte contact).
   */
  writeOnce(e: TeamEvent, key: string): boolean {
    if (!fs.existsSync(path.dirname(this.dir))) throw new Error(`De map voor notities en taken is niet bereikbaar: ${this.dir}`)
    fs.mkdirSync(this.dir, { recursive: true })
    const name = `${e.type}_${key.replace(/[^a-z0-9.-]+/gi, '-').slice(0, 120)}.json`
    if (this.files.has(name)) return false
    try {
      fs.writeFileSync(path.join(this.dir, name), JSON.stringify(e, null, 1), { flag: 'wx' })
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false
      throw err
    }
    this.files.set(name, e)
    this.cache = null
    this.version++
    return true
  }

  /** Contacten uit CRM Icares en aanpassingen op contacten uit Highrise */
  contacts(): TeamContact[] {
    return [...this.state().contacts.values()]
  }

  contact(id: string): TeamContact | undefined {
    return this.state().contacts.get(id)
  }

  /** In CRM Icares verwijderd */
  removedContacts(): Set<string> {
    return this.state().goneContacts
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
