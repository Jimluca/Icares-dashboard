// Zoeken en bladeren in de Highrise-gegevens (in het geheugen van het hoofdproces).
import type { HrActivity, HrContact, HrDetail, HrListItem, HrQuery, HrSearchResult } from '../../shared/highrise'
import type { StoredActivity } from './parse'

const collator = new Intl.Collator('nl', { sensitivity: 'base', numeric: true })

/** Zo veel tekens van een notitie of e-mail gaan direct mee; de rest op verzoek. */
export const BODY_PREVIEW = 3000

/** Kleine letters en zonder accenten, zodat "sanchez" ook "Sánchez" vindt. */
export const norm = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

export class HrIndex {
  /** Op naam gesorteerd */
  readonly contacts: HrContact[]
  private readonly byId = new Map<string, HrContact>()
  private readonly names = new Map<string, string>()
  private readonly hay = new Map<string, string>()
  private readonly rank = new Map<string, number>()
  private readonly people = new Map<string, HrContact[]>()
  private notes: Map<string, { text: string; low: string }> | null = null

  constructor(contacts: HrContact[]) {
    this.contacts = [...contacts].sort((a, b) => collator.compare(a.name, b.name))
    this.contacts.forEach((c, i) => {
      this.rank.set(c.id, i)
      this.byId.set(c.id, c)
      this.names.set(c.id, norm(c.name))
      this.hay.set(
        c.id,
        norm(
          [c.name, c.title, c.companyName, c.tags.join(' '), c.city, c.country, ...c.contact.map((f) => f.value), ...c.details.map((f) => f.value), c.background]
            .filter(Boolean)
            .join('\n')
        )
      )
    })
    for (const c of this.contacts) {
      if (c.kind !== 'person' || !c.companyId) continue
      const list = this.people.get(c.companyId) ?? []
      list.push(c)
      this.people.set(c.companyId, list)
    }
  }

  get hasNotes(): boolean {
    return this.notes !== null
  }

  setNotes(text: Record<string, string>): void {
    this.notes = new Map(Object.entries(text).map(([id, t]) => [id, { text: t, low: norm(t) }]))
  }

  get(id: string): HrContact | undefined {
    return this.byId.get(id)
  }

  item(c: HrContact): HrListItem {
    const place = [c.city, c.country].filter(Boolean).join(', ')
    let sub: string
    if (c.kind === 'company') {
      const n = this.people.get(c.id)?.length ?? 0
      sub = [place, n ? `${n} ${n === 1 ? 'persoon' : 'personen'}` : ''].filter(Boolean).join(' · ')
    } else if (c.kind === 'person') sub = [c.title, c.companyName].filter(Boolean).join(' · ') || place
    else sub = c.kind === 'deal' ? 'Deal' : 'Case'
    return { id: c.id, kind: c.kind, name: c.name, sub, tags: c.tags }
  }

  search(q: HrQuery): HrSearchResult {
    const words = norm(q.text ?? '')
      .split(/\s+/)
      .filter(Boolean)
    const whole = words.join(' ')
    const hits: { c: HrContact; score: number; snippet?: string }[] = []
    for (const c of this.contacts) {
      if (q.kind !== 'all' && c.kind !== q.kind) continue
      if (q.tag && !c.tags.includes(q.tag)) continue
      if (!words.length) {
        hits.push({ c, score: 0 })
        continue
      }
      const name = this.names.get(c.id)!
      if (name.startsWith(whole)) hits.push({ c, score: 0 })
      else if (words.every((w) => name.includes(w))) hits.push({ c, score: 1 })
      else if (words.every((w) => this.hay.get(c.id)!.includes(w))) hits.push({ c, score: 2 })
      else if (q.inNotes && this.notes) {
        const n = this.notes.get(c.id)
        if (n && words.every((w) => n.low.includes(w))) hits.push({ c, score: 3, snippet: snippet(n, words[0]) })
      }
    }
    const byUpdated = q.sort === 'updated'
    hits.sort((a, b) => a.score - b.score || (byUpdated ? (b.c.updated ?? '').localeCompare(a.c.updated ?? '') : 0) || this.rank.get(a.c.id)! - this.rank.get(b.c.id)!)
    const limit = Math.max(1, Math.min(Number(q.limit) || 200, 5000))
    return { total: hits.length, items: hits.slice(0, limit).map((h) => (h.snippet ? { ...this.item(h.c), snippet: h.snippet } : this.item(h.c))) }
  }

  /** Alles van één contact; bij een organisatie ook de personen en hun notities. */
  detail(id: string, load: (id: string) => StoredActivity[]): Omit<HrDetail, 'tasks'> {
    const c = this.byId.get(id)
    if (!c) throw new Error('Dit contact staat niet (meer) in de Highrise-gegevens.')
    const people = c.kind === 'company' ? (this.people.get(c.id) ?? []) : []
    const company = c.companyId ? this.byId.get(c.companyId) : undefined
    const activity: HrActivity[] = []
    for (const s of [c, ...people]) for (const a of load(s.id)) activity.push(preview(a, s))
    activity.sort((x, y) => y.written.localeCompare(x.written))
    return { contact: c, ...(company ? { company: this.item(company) } : {}), people: people.map((p) => this.item(p)), activity }
  }
}

function preview(a: StoredActivity, owner: HrContact): HrActivity {
  const long = a.body.length > BODY_PREVIEW
  return { ...a, body: long ? a.body.slice(0, BODY_PREVIEW) : a.body, ...(long ? { truncated: true } : {}), contactId: owner.id, contactName: owner.name }
}

/** Een stukje tekst rond het gevonden woord. */
function snippet(n: { text: string; low: string }, word: string): string {
  const at = n.low.indexOf(word)
  if (at < 0) return ''
  const from = Math.max(0, at - 50)
  const to = Math.min(n.text.length, at + word.length + 70)
  return `${from > 0 ? '…' : ''}${n.text.slice(from, to).replace(/\s+/g, ' ').trim()}${to < n.text.length ? '…' : ''}`
}
