// Wie is wie: collega's uit het adresboek van Microsoft 365, met foto's die tijdelijk op de pc worden bewaard.
import fs from 'node:fs'
import path from 'node:path'
import type { Colleague } from '../../shared/m365'
import { localDataDir } from '../paths'
import type { GraphClient } from './graph'
import { toColleague, type GraphUser } from './mapping'

const LIST_TTL_MS = 10 * 60 * 1000
const PHOTO_TTL_MS = 7 * 24 * 60 * 60 * 1000
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

let cache: { account: string; at: number; colleagues: Colleague[] } | null = null

export async function listColleagues(graph: GraphClient, account: string): Promise<Colleague[]> {
  if (cache && cache.account === account && Date.now() - cache.at < LIST_TTL_MS) return cache.colleagues
  const select = 'id,displayName,jobTitle,department,mail,businessPhones,mobilePhone'
  const filter = encodeURIComponent("accountEnabled eq true and userType eq 'Member'")
  let url: string | undefined = `/users?$select=${select}&$filter=${filter}&$count=true&$top=999`
  const users: GraphUser[] = []
  while (url) {
    // $filter op accountEnabled vraagt om de "geavanceerde" zoekmodus van Graph
    const page: { value?: GraphUser[]; '@odata.nextLink'?: string } = await graph.get(url, { ConsistencyLevel: 'eventual' })
    users.push(...(page.value ?? []))
    url = page['@odata.nextLink']
  }
  const colleagues = users
    .map(toColleague)
    .filter((c): c is Colleague => c !== null)
    .sort((a, b) => a.name.localeCompare(b.name, 'nl'))
  cache = { account, at: Date.now(), colleagues }
  return colleagues
}

export function forgetColleagues(): void {
  cache = null
}

function photoDir(): string {
  return process.env.ICARES_PHOTO_CACHE ?? path.join(localDataDir(), 'fotos')
}

/** Foto als data-URL, of null als iemand geen foto heeft. */
export async function colleaguePhoto(graph: GraphClient, id: string): Promise<string | null> {
  if (!ID.test(id)) throw new Error('Onbekende collega.')
  const dir = photoDir()
  const file = path.join(dir, `${id}.jpg`)
  const none = path.join(dir, `${id}.geen`)
  const fresh = (p: string): boolean => fs.existsSync(p) && Date.now() - fs.statSync(p).mtimeMs < PHOTO_TTL_MS
  if (fresh(none)) return null
  if (!fresh(file)) {
    const data = await graph.getBinary(`/users/${id}/photos/96x96/$value`)
    fs.mkdirSync(dir, { recursive: true })
    if (!data) {
      fs.writeFileSync(none, '')
      return null
    }
    fs.writeFileSync(file, data)
    fs.rmSync(none, { force: true })
  }
  return `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`
}
