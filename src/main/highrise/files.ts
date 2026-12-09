// Bestanden bij een contact uit Highrise: de bijlagen van de e-mails en notities (de export bevat ze niet).
// Per contact opgehaald via de API, als iemand het tabblad Bestanden opent, en een paar minuten onthouden.
import type { HrFile } from '../../shared/highrise'
import { HighriseFout, type HighriseApi } from './api'
import { localTime } from './live'
import { kid, kids, txt, type XmlNode } from './xml'

/** Zoveel pagina's (van 25) per soort per contact */
const MAX_PAGES = 8
/** Bij een organisatie: van zoveel personen ook de bestanden */
export const MAX_PEOPLE = 30
const CACHE_MS = 10 * 60_000

export interface FileSubject {
  /** Pad in de API: /people/12, /companies/34, /deals/5 of /kases/6 */
  path: string
  name: string
}

/** Het API-pad van een contact uit CRM Icares (alleen wat uit Highrise komt; "crm-…" niet) */
export function subjectPath(id: string, kind: string): string | null {
  if (id.startsWith('crm-')) return null
  if (kind === 'deal') return `/deals/${id.replace(/^deal-/, '')}`
  if (kind === 'case') return `/kases/${id.replace(/^case-/, '')}`
  if (!/^\d+$/.test(id)) return null
  return kind === 'company' ? `/companies/${id}` : `/people/${id}`
}

function filesIn(x: XmlNode, contactName: string, soort: 'email' | 'note'): HrFile[] {
  const written = localTime(txt(x, 'created-at'))
  const subject = soort === 'email' ? txt(x, 'title') || '(geen onderwerp)' : 'Notitie'
  return kids(kid(x, 'attachments'), 'attachment')
    .map((a) => {
      const url = txt(a, 'url')
      const size = Number(txt(a, 'size'))
      return { name: txt(a, 'name') || 'bestand', ...(Number.isFinite(size) && size > 0 ? { size } : {}), ...(url ? { ref: `hr:${url}` } : {}), written, subject, contactName }
    })
    .filter((f) => !!f.ref)
}

const cache = new Map<string, { at: number; files: HrFile[] }>()

export function forgetFiles(): void {
  cache.clear()
}

/** De bijlagen van alle e-mails en notities van deze contacten (nieuwste eerst). */
export async function highriseFiles(api: Pick<HighriseApi, 'get'>, subjects: FileSubject[]): Promise<HrFile[]> {
  const out: HrFile[] = []
  const todo = [...subjects]
  const worker = async (): Promise<void> => {
    for (let s = todo.shift(); s; s = todo.shift()) {
      const hit = cache.get(s.path)
      if (hit && Date.now() - hit.at < CACHE_MS) {
        out.push(...hit.files)
        continue
      }
      const files: HrFile[] = []
      for (const soort of ['emails', 'notes'] as const) {
        for (let page = 0; page < MAX_PAGES; page++) {
          let doc: XmlNode
          try {
            doc = await api.get(`${s.path}/${soort}.xml`, page ? { n: page * 25 } : {})
          } catch (e) {
            if (e instanceof HighriseFout && e.status === 404) break
            throw e
          }
          for (const x of doc.children) files.push(...filesIn(x, s.name, soort === 'emails' ? 'email' : 'note'))
          if (doc.children.length < 25) break
        }
      }
      cache.set(s.path, { at: Date.now(), files })
      out.push(...files)
    }
  }
  // Een paar tegelijk (Highrise staat 150 vragen per 5 seconden toe)
  await Promise.all([worker(), worker(), worker()])
  return out.sort((a, b) => (b.written ?? '').localeCompare(a.written ?? ''))
}
