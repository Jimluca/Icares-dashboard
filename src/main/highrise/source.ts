// Waar staat de Highrise-export? Het dashboard zoekt hem zelf, zodat niemand eerst hoeft te importeren.
// Alles asynchroon: in een met OneDrive gesynchroniseerde map kan een bestand eerst nog gedownload moeten worden.
import fs from 'node:fs/promises'
import type { Dirent } from 'node:fs'
import path from 'node:path'

export interface FileSig {
  path: string
  size: number
  mtimeMs: number
}

export interface ExportSource {
  csv: FileSig
  zip?: FileSig
}

/** contacts.csv, ook "contacts (1).csv" na een tweede download */
const CSV = /^contacts ?(\(\d+\))?\.csv$/i
const ZIP = /^highrise-export.*\.zip$/i

/** Niet eindeloos zoeken: zoveel submappen per zoekmap. */
export const MAX_SUBFOLDERS = 200

export async function fileSig(file: string): Promise<FileSig | null> {
  try {
    const st = await fs.stat(file)
    return st.isFile() ? { path: file, size: st.size, mtimeMs: Math.round(st.mtimeMs) } : null
  } catch {
    return null
  }
}

/** Een contacts.csv van Highrise (en niet die van Outlook of Google): de eerste kolom heet "Highrise ID". */
export async function isHighriseCsv(file: string): Promise<boolean> {
  let fh: fs.FileHandle | undefined
  try {
    fh = await fs.open(file, 'r')
    const buf = Buffer.alloc(64)
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0)
    return /^\ufeff?"?Highrise ID"?,/.test(buf.subarray(0, bytesRead).toString('utf8'))
  } catch {
    return false
  } finally {
    await fh?.close()
  }
}

/** De nieuwste export in één map (contacts.csv met de zip ernaast), of null. */
export async function exportIn(dir: string): Promise<ExportSource | null> {
  let names: string[]
  try {
    names = await fs.readdir(dir)
  } catch {
    return null
  }
  const newest = async (re: RegExp): Promise<FileSig[]> =>
    (await Promise.all(names.filter((n) => re.test(n)).map((n) => fileSig(path.join(dir, n)))))
      .filter((s): s is FileSig => !!s)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
  let csv: FileSig | undefined
  for (const s of await newest(CSV))
    if (await isHighriseCsv(s.path)) {
      csv = s
      break
    }
  if (!csv) return null
  const zip = (await newest(ZIP))[0]
  return zip ? { csv, zip } : { csv }
}

/** Wanneer deze export voor het laatst veranderd is (de nieuwste van de twee bestanden). */
export const newestOf = (e: ExportSource): number => Math.max(e.csv.mtimeMs, e.zip?.mtimeMs ?? 0)

/** Zelfde grootte en datum = zelfde export, ook als hij in een andere map staat. */
export const sourceKey = (e: ExportSource): string => [e.csv, e.zip].map((f) => (f ? `${f.size}:${f.mtimeMs}` : '-')).join('|')

/** Zoekt in de mappen en één laag submappen daaronder; de nieuwste export wint. */
export async function findExport(folders: string[]): Promise<ExportSource | null> {
  const dirs: string[] = []
  const seen = new Set<string>()
  const add = (dir: string): void => {
    const key = path.resolve(dir).toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    dirs.push(dir)
  }
  for (const root of folders) {
    if (!root) continue
    add(root)
    let subs: Dirent[] = []
    try {
      subs = (await fs.readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    } catch {
      // map bestaat niet (meer) of mag niet gelezen worden
    }
    for (const d of subs.slice(0, MAX_SUBFOLDERS)) add(path.join(root, d.name))
  }
  const found = (await Promise.all(dirs.map(exportIn))).filter((e): e is ExportSource => !!e)
  return found.sort((a, b) => newestOf(b) - newestOf(a))[0] ?? null
}
