// Mailbox in het dashboard: Outlook op het web, ingebouwd in het dashboardvenster (een <webview>, geen apart venster).
// Elke gekoppelde mailbox heeft een eigen, blijvende sessie (eigen cookies), zodat bijv. support@ met een eigen account
// naast je eigen mailbox ingelogd kan blijven. Het dashboard ziet en bewaart geen wachtwoorden: inloggen gebeurt bij Microsoft.
//
// De bcc naar de Highrise-dropbox regelt het dashboard niet: dat doet een Exchange-regel (zie README), zodat ook mail
// vanaf telefoon of Outlook meegaat.
import fs from 'node:fs'
import path from 'node:path'
import { app, session, shell, type WebContents } from 'electron'

export const MAX_MAILBOXES = 5
const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i

/** Outlook en Microsoft-inloggen blijven in de mailbox; al het andere gaat naar de gewone browser. */
const HOSTS = ['outlook.office.com', 'outlook.office365.com', 'outlook.cloud.microsoft', 'outlook.live.com']
const MICROSOFT = /(^|\.)(microsoftonline\.com|microsoft\.com|office\.com|office365\.com|office\.net|live\.com|msauth\.net|msftauth\.net|msauthimages\.net|microsoftonline-p\.com|windows\.net|cloud\.microsoft)$/i

export function normalizeAddress(address: string): string {
  const a = String(address ?? '')
    .trim()
    .toLowerCase()
  if (!EMAIL.test(a)) throw new Error('Vul een geldig e-mailadres in, bijvoorbeeld jim@icares.nl.')
  return a
}

/** Eigen, blijvende sessie per mailbox ("persist:" = cookies blijven na afsluiten bewaard). */
export function mailboxPartition(address: string): string {
  return `persist:mailbox-${normalizeAddress(address).replace(/[^a-z0-9]+/g, '-')}`
}

export function mailboxUrl(address: string): string {
  return `https://outlook.office.com/mail/?login_hint=${encodeURIComponent(normalizeAddress(address))}`
}

/** Mag deze pagina ín de mailbox openen (Outlook of inloggen bij Microsoft)? */
export function allowedInMailbox(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:') return u.protocol === 'about:'
    return HOSTS.includes(u.hostname) || MICROSOFT.test(u.hostname)
  } catch {
    return false
  }
}

// ---------- Welke mailboxen iemand gekoppeld heeft (per gebruiker, op deze pc) ----------

type MailboxFile = Record<string, string[]>

function read(file: string): MailboxFile {
  try {
    const r = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown
    return r && typeof r === 'object' ? (r as MailboxFile) : {}
  } catch {
    return {}
  }
}

function write(file: string, data: MailboxFile): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(data, null, 2))
}

export function listMailboxes(file: string, user: string): string[] {
  const list = read(file)[user]
  return Array.isArray(list) ? list.filter((a) => EMAIL.test(a)) : []
}

export function addMailbox(file: string, user: string, address: string): string[] {
  const a = normalizeAddress(address)
  const data = read(file)
  const list = listMailboxes(file, user)
  if (list.includes(a)) return list
  if (list.length >= MAX_MAILBOXES) throw new Error(`Je kunt hooguit ${MAX_MAILBOXES} mailboxen koppelen.`)
  data[user] = [...list, a]
  write(file, data)
  return data[user]
}

/** Ontkoppelen; geeft terug of niemand anders op deze pc die mailbox nog gebruikt (dan mag de sessie weg). */
export function removeMailbox(file: string, user: string, address: string): { list: string[]; unused: boolean } {
  const a = normalizeAddress(address)
  const data = read(file)
  data[user] = listMailboxes(file, user).filter((x) => x !== a)
  write(file, data)
  const unused = !Object.values(data).some((l) => Array.isArray(l) && l.includes(a))
  return { list: data[user], unused }
}

/** Uitloggen: cookies en opslag van die mailbox van deze pc. */
export async function forgetMailboxSession(address: string): Promise<void> {
  await session.fromPartition(mailboxPartition(address)).clearStorageData()
}

// ---------- Beveiliging van de ingebouwde mailbox ----------

/** Webviews alleen voor de mailbox, zonder toegang tot het dashboard; links naar buiten in de gewone browser. */
export function guardMailboxWebviews(): void {
  app.on('web-contents-created', (_e, contents: WebContents) => {
    contents.on('will-attach-webview', (event, prefs, params) => {
      // Geen Node, geen preload van het dashboard, alleen een mailbox-sessie en alleen Outlook
      delete prefs.preload
      prefs.nodeIntegration = false
      prefs.nodeIntegrationInSubFrames = false
      prefs.contextIsolation = true
      prefs.sandbox = true
      prefs.webSecurity = true
      if (!/^persist:mailbox-[a-z0-9-]+$/.test(params.partition ?? '') || !params.src?.startsWith('https://outlook.office.com/')) event.preventDefault()
    })
    if (contents.getType() !== 'webview') return
    contents.setWindowOpenHandler(({ url }) => {
      if (allowedInMailbox(url) && /^https:\/\/(outlook\.office(365)?\.com|outlook\.cloud\.microsoft)\//i.test(url)) {
        // Outlook wil iets in een nieuw venster openen (bijv. een mail apart): gewoon in de mailbox zelf
        void contents.loadURL(url)
      } else if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    contents.on('will-navigate', (e, url) => {
      if (allowedInMailbox(url)) return
      e.preventDefault()
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    })
  })
}
