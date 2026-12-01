// Dunne laag naar Microsoft Graph: token erbij, fouten in gewone taal, opnieuw proberen als Microsoft afremt.
import { OFFLINE_MESSAGE, RECONNECT_MESSAGE } from '../../shared/m365'

export type GraphErrorCode = 'offline' | 'reconnect' | 'forbidden' | 'notfound' | 'throttled' | 'other'

export class GraphError extends Error {
  constructor(
    message: string,
    readonly code: GraphErrorCode,
    readonly status?: number
  ) {
    super(message)
  }
}

/** Graph-adres; in tests wijst ICARES_GRAPH_URL naar een nepserver op deze pc. */
export function graphBase(): string {
  return (process.env.ICARES_GRAPH_URL ?? 'https://graph.microsoft.com/v1.0').replace(/\/$/, '')
}

/** Testmodus: alleen als Graph naar een server op deze pc wijst, zodat een testtoken nooit naar Microsoft gaat. */
export function isTestMode(): boolean {
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(`${graphBase()}/`)
}

export interface GraphClient {
  get<T>(pathOrUrl: string, headers?: Record<string, string>): Promise<T>
  post<T>(path: string, body: unknown): Promise<T>
  /** Binaire inhoud (foto's); null als die er niet is. */
  getBinary(path: string): Promise<Buffer | null>
}

const MAX_ATTEMPTS = 3

function errorFor(status: number): GraphError {
  if (status === 401) return new GraphError(RECONNECT_MESSAGE, 'reconnect', status)
  if (status === 403) return new GraphError('Je hebt geen toegang tot dit onderdeel in Microsoft 365.', 'forbidden', status)
  if (status === 404) return new GraphError('Dit bestand of deze map bestaat niet (meer).', 'notfound', status)
  if (status === 429 || status === 503 || status === 504) return new GraphError('Microsoft 365 is even druk. Probeer het zo opnieuw.', 'throttled', status)
  return new GraphError(`Microsoft 365 gaf een fout (${status}).`, 'other', status)
}

/** Wachttijd uit Retry-After (seconden), begrensd zodat het scherm niet lang blijft hangen. */
export function retryDelayMs(retryAfter: string | null, attempt: number): number {
  const s = Number(retryAfter)
  const ms = Number.isFinite(s) && s > 0 ? s * 1000 : 1000 * 2 ** (attempt - 1)
  return Math.min(ms, 10_000)
}

export function createGraph(
  getToken: () => Promise<string>,
  options: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; base?: () => string } = {}
): GraphClient {
  const doFetch = options.fetch ?? fetch
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const base = options.base ?? graphBase

  async function request(pathOrUrl: string, init: RequestInit & { headers?: Record<string, string> }, allow404 = false): Promise<Response | null> {
    const url = /^https?:\/\//.test(pathOrUrl) ? pathOrUrl : `${base()}${pathOrUrl}`
    for (let attempt = 1; ; attempt++) {
      const token = await getToken()
      let res: Response
      try {
        res = await doFetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } })
      } catch {
        throw new GraphError(OFFLINE_MESSAGE, 'offline')
      }
      if (res.ok) return res
      if (allow404 && res.status === 404) return null
      const err = errorFor(res.status)
      if (err.code === 'throttled' && attempt < MAX_ATTEMPTS) {
        await sleep(retryDelayMs(res.headers.get('Retry-After'), attempt))
        continue
      }
      throw err
    }
  }

  return {
    async get<T>(pathOrUrl: string, headers: Record<string, string> = {}): Promise<T> {
      const res = await request(pathOrUrl, { method: 'GET', headers })
      return (await res!.json()) as T
    },
    async post<T>(path: string, body: unknown): Promise<T> {
      const res = await request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      return (await res!.json()) as T
    },
    async getBinary(path: string): Promise<Buffer | null> {
      const res = await request(path, { method: 'GET' }, true)
      return res ? Buffer.from(await res.arrayBuffer()) : null
    }
  }
}
