// De Highrise-API (https://github.com/basecamp/highrise-api, kopie in docs/highrise-api): alleen lezen, met de
// API-token van een Highrise-gebruiker uit de kluis. Het dashboard ziet dus wat die gebruiker in Highrise ziet.
import { parseXml, type XmlNode } from './xml'

/** Het Highrise-account van Icares (zie het dropbox-adres ...@...icares.highrisehq.com) */
export const HIGHRISE_URL = 'https://icares.highrisehq.com'

export class HighriseFout extends Error {
  constructor(
    message: string,
    readonly status = 0
  ) {
    super(message)
  }
}

export interface HighriseConfig {
  /** https://<account>.highrisehq.com */
  url: string
  token: string
  /** Titel van de kluisvermelding (voor meldingen) */
  entry: string
}

/** Een testserver op deze pc (alleen voor de end-to-end-test) */
const isLocal = (u: URL): boolean => u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')

/**
 * Het adres van het account: alleen https op highrisehq.com, zodat de sleutel nergens anders heen kan.
 * Een testserver op deze pc mag alleen via ICARES_HIGHRISE_URL.
 */
export function accountUrl(raw: string | undefined): string | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`)
    if (u.protocol === 'https:' && /^[a-z0-9-]+\.highrisehq\.com$/i.test(u.hostname)) return `https://${u.hostname.toLowerCase()}`
    return null
  } catch {
    return null
  }
}

/**
 * De Highrise-API-sleutel in de kluis: een vermelding met "Highrise" én "API" (of token/sleutel) in de titel, met de
 * sleutel in het wachtwoordveld. Een vermelding die alleen "Highrise" heet (het inlogwachtwoord) wordt niet gebruikt.
 * Het adres van het account mag in het URL-veld staan.
 */
export function kiesHighriseSleutel(entries: { title: string; password?: string; urls?: string[] }[]): HighriseConfig | null {
  const best = entries.find((e) => /high\s*rise/i.test(e.title) && /\bapi\b|token|sleutel|\bkey\b/i.test(e.title) && e.password?.trim())
  if (!best) return null
  const test = process.env.ICARES_HIGHRISE_URL
  let url = (best.urls ?? []).map(accountUrl).find((u) => !!u) ?? HIGHRISE_URL
  if (test) {
    const u = new URL(test)
    if (isLocal(u)) url = test.replace(/\/+$/, '')
  }
  return { url, token: best.password!.trim(), entry: best.title }
}

export const GEEN_HIGHRISE_SLEUTEL =
  'Highrise bijwerken kan nog niet: er staat geen Highrise-API-sleutel in de kluis (of je hebt er geen toegang toe). Voeg bij Wachtwoorden een vermelding "Highrise API" toe met in het wachtwoordveld de API-token uit Highrise (My Info → Integrations), of vraag de super admin om toegang tot de groep waar die in staat.'

export interface ApiOptions {
  fetch?: typeof fetch
  /** Wachten (tests: meteen) */
  wait?: (ms: number) => Promise<void>
  /** Gestopt (vergrendeld, nieuwe export): niet verder vragen */
  cancelled?: () => boolean
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Highrise staat hooguit 10 aanvragen per 10 seconden toe voor /recordings.xml. */
export const RECORDINGS_GAP_MS = 1100
const MAX_RETRIES = 4

export class HighriseApi {
  private lastRecordings = 0
  private readonly doFetch: typeof fetch
  private readonly wait: (ms: number) => Promise<void>

  constructor(
    readonly config: { url: string; token: string },
    private readonly opts: ApiOptions = {}
  ) {
    this.doFetch = opts.fetch ?? fetch
    this.wait = opts.wait ?? sleep
  }

  private check(): void {
    if (this.opts.cancelled?.()) throw new HighriseFout('Bijwerken is gestopt.')
  }

  /** GET <pad>.xml met de gegeven parameters; geeft het hoofdelement van het antwoord. */
  async get(pad: string, query: Record<string, string | number> = {}): Promise<XmlNode> {
    const q = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString()
    const url = `${this.config.url}${pad}${q ? `?${q}` : ''}`
    const auth = `Basic ${Buffer.from(`${this.config.token}:X`).toString('base64')}`
    for (let attempt = 0; ; attempt++) {
      this.check()
      if (pad.startsWith('/recordings')) {
        const gap = this.lastRecordings + RECORDINGS_GAP_MS - Date.now()
        if (gap > 0) await this.wait(gap)
        this.lastRecordings = Date.now()
      }
      let res: Response
      try {
        res = await this.doFetch(url, {
          headers: { Authorization: auth, Accept: 'application/xml', 'User-Agent': 'Icares Dashboard' },
          // Nooit een omleiding volgen: dan zou de sleutel mee kunnen naar een ander adres
          redirect: 'manual',
          signal: AbortSignal.timeout(30_000)
        })
      } catch (e) {
        if (attempt < MAX_RETRIES) {
          await this.wait(2000 * (attempt + 1))
          continue
        }
        throw new HighriseFout(`Highrise is niet bereikbaar (${e instanceof Error ? e.message : String(e)}).`)
      }
      if (res.status === 503 && attempt < MAX_RETRIES) {
        // Te veel aanvragen of drukte bij Highrise: zoveel seconden wachten als Highrise vraagt
        const after = Number(res.headers.get('Retry-After'))
        await this.wait(Math.min(60, Number.isFinite(after) && after > 0 ? after : 10) * 1000)
        continue
      }
      if (res.status === 401 || res.status === 403) throw new HighriseFout('Highrise weigert de API-sleutel uit de kluis. Kijk of de token in Highrise (My Info → Integrations) nog dezelfde is.', res.status)
      if (res.status === 404) throw new HighriseFout('Niet gevonden in Highrise.', 404)
      if (res.status >= 300 && res.status < 400) throw new HighriseFout(`Highrise stuurt door naar een ander adres (${res.status}). Kijk of het adres van het account klopt.`, res.status)
      if (!res.ok) throw new HighriseFout(`Highrise gaf een fout (${res.status}).`, res.status)
      const body = await res.text()
      if (!/^\s*(<\?xml|<[a-z])/i.test(body) || /^\s*<!doctype html|^\s*<html/i.test(body)) throw new HighriseFout('Highrise gaf geen XML terug (is het adres van het account goed?).')
      return parseXml(body)
    }
  }

  /**
   * Een bestand uit Highrise downloaden (een bijlage). Alleen adressen van dit account; stuurt Highrise door naar een
   * andere plek (de opslag van de bestanden), dan gaat de sleutel daar niet mee.
   */
  async download(url: string, max = 100 * 1024 * 1024): Promise<Buffer> {
    const own = new URL(this.config.url)
    let u = new URL(url)
    if (u.origin !== own.origin) throw new HighriseFout('Dit bestand staat niet in jullie Highrise-account.')
    const auth = `Basic ${Buffer.from(`${this.config.token}:X`).toString('base64')}`
    for (let hop = 0; hop < 5; hop++) {
      this.check()
      const res = await this.doFetch(u.toString(), {
        headers: { ...(u.origin === own.origin ? { Authorization: auth } : {}), 'User-Agent': 'Icares Dashboard' },
        redirect: 'manual',
        signal: AbortSignal.timeout(120_000)
      })
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        u = new URL(res.headers.get('location')!, u)
        continue
      }
      if (res.status === 401 || res.status === 403) throw new HighriseFout('Highrise weigert dit bestand (geen toegang).', res.status)
      if (res.status === 404) throw new HighriseFout('Dit bestand staat niet (meer) in Highrise.', 404)
      if (!res.ok) throw new HighriseFout(`Downloaden uit Highrise mislukte (${res.status}).`, res.status)
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length > max) throw new HighriseFout('Dit bestand is te groot om te openen.')
      return buf
    }
    throw new HighriseFout('Highrise stuurt te vaak door bij dit bestand.')
  }
}
