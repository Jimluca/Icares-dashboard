// "Recent bekeken" in Highrise: per gebruiker, op deze pc. Wat je het laatst bekeken hebt, staat bovenaan.
import fs from 'node:fs'
import path from 'node:path'

export const MAX_RECENT = 10

interface RecentFile {
  /** Beginlijst voor wie nog niets bekeken heeft */
  start?: string[]
  users: Record<string, string[]>
}

function read(file: string): RecentFile {
  try {
    const r = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<RecentFile>
    return { ...(Array.isArray(r.start) ? { start: r.start.map(String) } : {}), users: r.users && typeof r.users === 'object' ? r.users : {} }
  } catch {
    return { users: {} }
  }
}

export function recentIds(file: string, user: string): string[] {
  const r = read(file)
  return (r.users[user] ?? r.start ?? []).slice(0, MAX_RECENT)
}

/** Zet dit contact bovenaan de lijst van deze gebruiker. */
export function addRecent(file: string, user: string, id: string): string[] {
  const r = read(file)
  const list = [id, ...(r.users[user] ?? r.start ?? []).filter((x) => x !== id)].slice(0, MAX_RECENT)
  r.users[user] = list
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(r, null, 2))
  return list
}
