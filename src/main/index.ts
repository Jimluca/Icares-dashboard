import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, Notification, shell } from 'electron'
import { channel, type Api, type CopyField, type EditableEntry, type SettingsView } from '../shared/ipc'
import { SCRIPTS } from '../shared/scripts'
import type { Entry, EntryInput, EntrySummary, Result } from '../shared/types'
import type { DocRef } from '../shared/m365'
import { HR_LIVE_MINUTES, staffName, type HrTask } from '../shared/highrise'
import { vaultPath } from './paths'
import { findScript, insideRoot, runScript, scriptFolder, scriptPath, toView } from './scripts/runner'
import { checkRequirement, installRequirement, LABELS, PC_REQUIREMENTS } from './scripts/requirements'
import * as db from './db/service'
import { toTsv, writeXlsx } from './db/query'
import { cancelLinkCheck, checkLinks } from './linkcheck'
import * as ipi from './ipi/service'
import * as people from './platform/service'
import * as administratie from './administratie'
import { audit, auditFile } from './audit'
import * as fontys from './fontys'
import { connect as dbConnect } from './ipi/db'
import type { FontysPlan, FontysSettings } from '../shared/fontys'
import { isEmail, type IpiConfig } from '../shared/ipi'
import { localDataDir } from './paths'
import { loadSettings, saveSettings } from './settings'
import { openVault, readVaultFile, VaultError, writeVaultFile, type VaultSession } from './vault/vault'
import { parseTotp, totpCode } from './vault/totp'
import * as m365 from './m365/service'
import { controleerBijlagen, controleerLogin, eigenMailbox, gedeeldeMailboxen, verstuur, type MailboxLogin } from './mail/combell'
import {
  bewaarGezien,
  bewaarHandtekening,
  bewaarKoppeling,
  bewaarLaatsteVan,
  bewaarVerzonden,
  gezienVan,
  koppelingenVan,
  meldingenAan,
  verwijderKoppeling,
  verzondenVan,
  voorkeurenVan,
  zetMeldingen
} from './mail/voorkeuren'
import { inboxBijlage, inboxLees, inboxLijst, testInbox, veiligeNaam } from './mail/inbox'
import { Melder, meldingTekst, type Melding } from './mail/melder'
import { KOPPELBARE_ADRESSEN, type MailConcept } from '../shared/mail'
import { laadPrijzen, slaPrijzenOp } from './prijzen/opslag'
import { maakDocument } from './documenten/service'
import { naarPdf } from './documenten/pdf'
import { GEEN_SLEUTEL, kiesWefactSleutel, WeFact } from './wefact/client'
import { controleerPrijstabel } from '../shared/prijzen/jaar'
import { findQrPayloads, parseMigration, toOtpauthUri } from './vault/qr'
import * as highrise from './highrise/service'
import { GEEN_HIGHRISE_SLEUTEL, HighriseApi, kiesHighriseSleutel } from './highrise/api'
import { highriseFiles } from './highrise/files'
import { bewaarTakenNaam, takenNaamVan } from './home'
import { testVerzonden, verzondenSinds } from './mail/verzonden'

const here = path.dirname(fileURLToPath(import.meta.url))

// Tests draaien met een eigen gegevensmap, zodat ze naast een geopend dashboard kunnen lopen
// (het dashboard laat maar één exemplaar per gegevensmap toe).
if (process.env.ICARES_USERDATA) app.setPath('userData', process.env.ICARES_USERDATA)
// Nodig voor Windows-meldingen (de installatie maakt een snelkoppeling met dit id)
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? 'nl.icares.dashboard' : process.execPath)
const LOCK_AFTER_MS = 10 * 60 * 1000
const CLIPBOARD_CLEAR_S = 30

let win: BrowserWindow | null = null
let session: VaultSession | null = null
let lockTimer: NodeJS.Timeout | null = null
let failedLogins = 0
let fontysLast: { file: string; settings: FontysSettings; plan: FontysPlan } | null = null
let blockedUntil = 0
/** Bijlagen die de gebruiker in deze sessie zelf met de bestandskiezer heeft gekozen (kleine letters). */
const gekozenBijlagen = new Set<string>()
/** Kijkt zolang er iemand ingelogd is of er nieuwe mail op support@ is. */
let mailMelder: Melder | null = null
/** Open Windows-meldingen (vasthouden, anders werkt klikken niet meer) */
const mailMeldingen = new Set<Notification>()

// ---------- sessie ----------
function touch(): void {
  if (lockTimer) clearTimeout(lockTimer)
  if (session) lockTimer = setTimeout(() => lock(), LOCK_AFTER_MS)
}

function lock(): void {
  session = null
  db.tunnel.close()
  cancelLinkCheck()
  people.resetPlatformSession()
  stopHighriseLive()
  stopTaakMelder()
  highrise.forget()
  gekozenBijlagen.clear()
  mailMelder?.stop() // vergrendeld: niet meer controleren (de keuze van de gebruiker)
  mailMelder = null
  if (lockTimer) clearTimeout(lockTimer)
  win?.webContents.send('icares:locked')
}

// ---------- Highrise bijwerken via de API ----------
// Zolang iemand met het recht Highrise ingelogd is, vraagt het dashboard elke paar minuten aan Highrise wat er
// veranderd is (met de API-sleutel uit diens kluis). Vergrendeld: niet (de gegevens zijn dan dicht).
let hrTimer: NodeJS.Timeout | null = null
let hrFirst: NodeJS.Timeout | null = null
const HR_POLL_MS = Number(process.env.ICARES_HIGHRISE_POLL_MS) || HR_LIVE_MINUTES * 60_000
const hrLiveHooks: highrise.LiveHooks = { onUpdated: (changed) => win?.webContents.send('icares:highriseUpdated', changed) }

/** Eén ronde voor wie er nu ingelogd is; zonder sleutel in de kluis gebeurt er niets. */
function highriseLive(s: VaultSession): Promise<void> {
  if (session !== s || !s.canUseScript('highrise')) return Promise.resolve()
  const cfg = kiesHighriseSleutel(s.listEntries())
  return cfg ? highrise.liveSync(cfg, hrLiveHooks) : Promise.resolve()
}

// ---------- Taken voor jou: een melding zodra er een nieuwe is ----------
// Elke paar seconden (en meteen na een eigen wijziging) kijkt het dashboard of er een nieuwe open taak voor jou is,
// ook een die je zelf maakte of een die een collega via de SharePoint-map gaf. Dan een melding van Windows en in het dashboard.
let taakTimer: NodeJS.Timeout | null = null
let bekendeTaken: Set<string> | null = null
let taakMelderTick: () => void = () => {}
const taakMeldingen = new Set<Notification>()

/** Jouw naam in de takenlijst: zelf gekozen op het homescreen, of uit je naam in het dashboard */
function staffVan(s: VaultSession): string | undefined {
  return takenNaamVan(s.info().userId) ?? staffName(s.info().name)
}

function naTaak(t: HrTask): HrTask {
  taakMelderTick()
  return t
}

function meldTaken(nieuw: HrTask[], user: string): void {
  const titel = nieuw.length === 1 ? 'Nieuwe taak voor jou' : `${nieuw.length} nieuwe taken voor jou`
  const van = (t: HrTask): string => (t.assignedBy && t.assignedBy !== user ? ` (van ${t.assignedBy.split(' ')[0]})` : '')
  const tekst = nieuw
    .slice(0, 3)
    .map((t) => `${t.text}${van(t)}`)
    .join('\n')
  win?.webContents.send('icares:taakMelding', { titel, tekst })
  const test = mailTestMap()
  if (test) return void fs.appendFileSync(path.join(test, 'meldingen.log'), `${titel} | ${tekst.replace(/\n/g, ' | ')}\n`)
  if (win && !win.isFocused()) {
    win.flashFrame(true)
    win.once('focus', () => win?.flashFrame(false))
  }
  if (!Notification.isSupported()) return
  const n = new Notification({ title: titel, body: tekst })
  taakMeldingen.add(n)
  n.on('click', () => {
    taakMeldingen.delete(n)
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    win.webContents.send('icares:naarHome')
  })
  n.on('close', () => taakMeldingen.delete(n))
  n.show()
}

function startTaakMelder(s: VaultSession): void {
  stopTaakMelder()
  const tick = (): void => {
    if (session !== s) return stopTaakMelder()
    let mine: HrTask[]
    try {
      mine = highrise.home(s.info().name, s.canUseScript('highrise'), staffVan(s)).mine
    } catch {
      return
    }
    // De eerste keer alleen onthouden wat er al is (het getal bij Home laat die al zien)
    if (bekendeTaken) {
      const nieuw = mine.filter((t) => !bekendeTaken!.has(t.id))
      if (nieuw.length) {
        meldTaken(nieuw, s.info().name)
        win?.webContents.send('icares:home')
      }
    }
    bekendeTaken = new Set(mine.map((t) => t.id))
  }
  taakMelderTick = tick
  tick()
  taakTimer = setInterval(tick, Number(process.env.ICARES_TAAK_POLL_MS) || 15_000)
}

function stopTaakMelder(): void {
  if (taakTimer) clearInterval(taakTimer)
  taakTimer = null
  bekendeTaken = null
  taakMelderTick = () => {}
}

// ---------- Verstuurde mails in CRM Icares ----------
// Elke ronde (samen met Highrise) kijkt het dashboard in de map Verzonden van de mailboxen van wie er ingelogd is
// (zelf gekoppeld en support@/facturen@ uit de kluis) en zet nieuwe verstuurde mails bij de juiste contacten.
let archiefBezig = false
const archiefFouten = new Map<string, string>()
let archiefLaatst = ''

async function mailArchief(s: VaultSession): Promise<number> {
  if (archiefBezig || session !== s || !s.canUseScript('highrise')) return 0
  archiefBezig = true
  let nieuw = 0
  try {
    const { userId, name } = s.info()
    const test = mailTestMap()
    for (const box of mailboxenVan(s).boxen) {
      if (session !== s) break
      try {
        const stand = verzondenVan(userId, box.adres)
        const r = test ? testVerzonden(test, box.adres, stand) : await verzondenSinds(box, stand)
        for (const m of r.mails) {
          const id = highrise.mailId(m.messageId, box.adres, m.datum, m.onderwerp)
          if (highrise.archiveerMail(name, { id, mailbox: box.adres, van: m.van, aan: m.aan, cc: m.cc, bcc: m.bcc, onderwerp: m.onderwerp, tekst: m.tekst, datum: m.datum, bijlagen: m.bijlagen })) nieuw++
        }
        // Pas na het verwerken onthouden tot waar het gelukt is (anders de volgende keer opnieuw)
        bewaarVerzonden(userId, box.adres, r.stand)
        archiefFouten.delete(box.adres)
      } catch (e) {
        archiefFouten.set(box.adres, e instanceof Error ? e.message : String(e))
      }
    }
    archiefLaatst = new Date().toISOString()
    if (nieuw) win?.webContents.send('icares:highriseUpdated', true)
  } finally {
    archiefBezig = false
  }
  return nieuw
}

function startHighriseLive(s: VaultSession): void {
  stopHighriseLive()
  if (!s.canUseScript('highrise')) return
  const tick = (): void =>
    void highriseLive(s)
      .catch(() => {
        // staat in de status van Highrise
      })
      .then(() => mailArchief(s))
      .catch(() => {
        // staat per mailbox in archiefFouten
      })
  hrTimer = setInterval(tick, HR_POLL_MS)
  hrFirst = setTimeout(tick, 3000) // meteen na het inloggen bijwerken
}

function stopHighriseLive(): void {
  if (hrTimer) clearInterval(hrTimer)
  if (hrFirst) clearTimeout(hrFirst)
  hrTimer = hrFirst = null
}

/** Na inloggen: support@ in de gaten houden. Eerste ronde meldt wat er sinds het vorige inloggen binnenkwam. */
function startMailMelder(): void {
  mailMelder?.stop()
  const s = session
  if (!s) return
  const userId = s.info().userId
  const test = mailTestMap()
  mailMelder = new Melder({
    // support@/facturen@ uit de kluis en de zelf gekoppelde mailboxen: bij nieuwe mail een melding
    boxen: () => (session === s ? mailboxenVan(s).boxen : []),
    gezien: { lees: (a) => gezienVan(userId, a), bewaar: (a, g) => bewaarGezien(userId, a, g) },
    controleer: test ? async (_b, vanaf) => testInbox(test).controle(vanaf) : undefined,
    intervalMs: Number(process.env.ICARES_MAIL_POLL_MS) || 60_000,
    melden: (m) => {
      // Nieuwe mail op support@: een taak op het homescreen (nog niet verdeeld)
      if (m.nieuw.length && m.adres === 'support@icares.nl' && session === s && s.canUseScript('highrise')) {
        try {
          if (highrise.supportTasks(s.info().name, m.adres, m.nieuw)) win?.webContents.send('icares:home')
        } catch {
          // map niet bereikbaar: de volgende keer
        }
      }
      const melden = meldingenAan(userId)
      win?.webContents.send('icares:mailStatus', { ...m, melden })
      if (m.nieuw.length && melden) toonMailMelding(m)
    }
  })
  mailMelder.start()
}

function toonMailMelding(m: Melding): void {
  const { titel, tekst } = meldingTekst(m)
  if (win && !win.isFocused()) {
    win.flashFrame(true) // knipperen in de taakbalk tot het venster weer actief is
    win.once('focus', () => win?.flashFrame(false))
  }
  const test = mailTestMap()
  if (test) return void fs.appendFileSync(path.join(test, 'meldingen.log'), `${titel} | ${tekst.replace(/\n/g, ' | ')}\n`)
  if (!Notification.isSupported()) return
  const n = new Notification({ title: titel, body: tekst })
  mailMeldingen.add(n)
  n.on('click', () => {
    mailMeldingen.delete(n)
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    win.webContents.send('icares:mailOpenen', { mailboxId: m.mailboxId, uid: m.nieuw.length === 1 ? m.nieuw[0].uid : undefined })
  })
  n.on('close', () => mailMeldingen.delete(n))
  n.show()
}

function need(): VaultSession {
  if (!session) throw new VaultError('Je bent niet (meer) ingelogd.')
  touch()
  return session
}

function needSuper(): VaultSession {
  const s = need()
  if (!s.isSuperAdmin) throw new VaultError('Alleen de super admin mag dit.')
  return s
}

function summary(e: Entry): EntrySummary {
  return {
    id: e.id,
    groupId: e.groupId,
    title: e.title,
    kind: e.kind,
    urls: e.urls,
    username: e.username,
    hasPassword: !!e.password,
    hasTotp: !!e.totp,
    hasPrivateKey: !!e.privateKey,
    notes: e.notes,
    extra: e.extra,
    updatedAt: e.updatedAt
  }
}

/** Alleen de twee id's uit wat het scherm meestuurt; de rest haalt het hoofdproces zelf op. */
function docRef(r: unknown): DocRef {
  const o = (r ?? {}) as Record<string, unknown>
  const driveId = String(o.driveId ?? '')
  const itemId = String(o.itemId ?? '')
  if (!/^[\w!.-]+$/.test(driveId) || !/^[\w!.-]+$/.test(itemId)) throw new Error('Onbekend bestand.')
  return { driveId, itemId }
}

function settingsView(): SettingsView {
  const s = loadSettings()
  return { ...s, scriptsRootExists: fs.existsSync(s.scriptsRoot), salesRootExists: fs.existsSync(s.salesRoot) }
}

/** Offertes, licenties en conceptfacturen: eigen recht (super admin altijd). */

/** Voortgang naar het scherm en een regel in het logboek als de export klaarstaat. */
function highriseHooks(who: string): highrise.PrepareHooks {
  return {
    onProgress: (p) => {
      win?.webContents.send('icares:highriseProgress', p)
      // Export net klaargezet: meteen bijwerken vanaf die export
      if (p.stage === 'Klaar' && session)
        void highriseLive(session).catch(() => {
          // staat in de status van Highrise
        })
    },
    onImported: (files, index) =>
      audit(
        who,
        'Highrise-export klaargezet',
        0,
        `${files.map((f) => path.basename(f)).join(', ')}: ${index.contacts.filter((c) => c.kind === 'company' || c.kind === 'person').length} contacten`
      )
  }
}

function needHighrise(): VaultSession {
  const s = need()
  if (!s.canUseScript('highrise')) throw new Error('Je hebt geen toegang tot Highrise.')
  return s
}

function needOffertes(): VaultSession {
  const s = need()
  if (!s.canUseScript('offertes')) throw new Error('Je hebt geen toegang tot offertes en licenties.')
  return s
}

/** WeFact met de sleutel uit de kluis (een vermelding met "WeFact" in de titel, in een groep waar deze gebruiker bij kan). */
async function metWefact<T>(s: VaultSession, doe: (w: WeFact) => Promise<T>): Promise<T> {
  const k = kiesWefactSleutel(s.listEntries())
  if (!k) throw new Error(GEEN_SLEUTEL)
  try {
    return await doe(new WeFact(k.sleutel))
  } catch (e) {
    // Bij een geweigerde sleutel noemen welke kluisvermelding gebruikt werd
    if (e instanceof Error && /sleutel|api.?key|authent/i.test(e.message)) throw new Error(`${e.message} (gebruikt: kluisvermelding "${k.titel}"; staat daar de API-sleutel uit WeFact > Instellingen > API in?)`)
    throw e
  }
}

/** Testmodus: WeFact wijst naar een server op deze pc. Dan worden bestanden niet echt geopend en (desgewenst) geen PDF's gemaakt. */
const wefactTest = (): boolean => /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(process.env.ICARES_WEFACT_URL ?? '')

function binnenSales(pad: string): string {
  const root = path.resolve(loadSettings().salesRoot)
  const p = path.resolve(String(pad))
  if (!p.toLowerCase().startsWith(root.toLowerCase() + path.sep)) throw new Error('Dit bestand valt buiten de sales-map.')
  if (!fs.existsSync(p)) throw new Error(`Niet gevonden: ${p}`)
  return p
}

/** Testmodus voor mail: alleen met een eigen gegevensmap (tests); dan komen mails als .eml in deze map. */
const mailTestMap = (): string | undefined => (process.env.ICARES_USERDATA && process.env.ICARES_MAIL_MAP) || undefined

/** Een bijlage mag mee als de gebruiker hem zelf koos, of als hij in de sales-map staat (alleen met Offertes & licenties). */
function magBijlage(s: VaultSession, pad: string): boolean {
  if (gekozenBijlagen.has(pad.toLowerCase())) return true
  if (!s.canUseScript('offertes')) return false
  const root = path.resolve(loadSettings().salesRoot)
  return pad.toLowerCase().startsWith(root.toLowerCase() + path.sep)
}

/** Programma's en scripts niet zomaar starten: die alleen in de map laten zien */
const UITVOERBAAR = /\.(exe|com|bat|cmd|msi|msp|scr|pif|cpl|js|jse|vbs|vbe|wsf|wsh|ps1|psm1|hta|jar|lnk|reg|url|appref-ms|application|gadget|msc|dll)$/i

/** Een bestand openen met het programma van Windows (in de end-to-end-test alleen in een logboek). */
async function openBestand(file: string): Promise<void> {
  const log = process.env.ICARES_USERDATA ? process.env.ICARES_OPEN_LOG : undefined
  if (log) return void fs.appendFileSync(log, `${file}\n`)
  if (UITVOERBAAR.test(file)) return void shell.showItemInFolder(file)
  const fout = await shell.openPath(file)
  if (fout) throw new Error(`Openen lukte niet: ${fout}`)
}

/** Welke mailboxen hun verstuurde mail in CRM Icares zetten, en of dat lukt */
function mailArchiefStatus(s: VaultSession): { boxen: string[]; fouten: Record<string, string>; laatst?: string } {
  let boxen: string[] = []
  try {
    boxen = mailboxenVan(s).boxen.map((b) => b.adres)
  } catch {
    boxen = []
  }
  return { boxen, fouten: Object.fromEntries([...archiefFouten].filter(([a]) => boxen.includes(a))), ...(archiefLaatst ? { laatst: archiefLaatst } : {}) }
}

const GEEN_MAILBOX = 'Kies bij Van een mailbox, of koppel je eigen e-mailadres met de + naast Van.'

/** Waarvoor het mailwachtwoord van een gekoppeld adres versleuteld is (zie VaultSession.sealForSelf). */
const mailDoel = (adres: string): string => `mail:${adres}`

/** De mailboxen van deze gebruiker: support@ uit de kluis en de zelf gekoppelde adressen (wachtwoord ontsleuteld). */
function mailboxenVan(s: VaultSession): { boxen: MailboxLogin[]; onleesbaar: string[] } {
  const boxen = gedeeldeMailboxen(s.listEntries(), ipi.ipiConfig(s).smtpEntryId)
  const onleesbaar: string[] = []
  for (const k of koppelingenVan(s.info().userId)) {
    try {
      boxen.push(eigenMailbox(k.adres, s.openForSelf(k.geheim, mailDoel(k.adres))))
    } catch {
      onleesbaar.push(k.adres) // bijv. na een wachtwoordreset door de super admin: opnieuw koppelen
    }
  }
  return { boxen, onleesbaar }
}

function mailboxMetId(s: VaultSession, id: unknown): MailboxLogin {
  const box = mailboxenVan(s).boxen.find((m) => m.id === String(id ?? ''))
  if (!box) throw new Error(GEEN_MAILBOX)
  return box
}

let clipTimer: NodeJS.Timeout | null = null
let lastCopied = ''
async function copyTemporarily(text: string): Promise<number> {
  await clipboard.writeText(text)
  lastCopied = text
  if (clipTimer) clearTimeout(clipTimer)
  clipTimer = setTimeout(async () => {
    if ((await clipboard.readText()) === text) clipboard.clear()
  }, CLIPBOARD_CLEAR_S * 1000)
  return CLIPBOARD_CLEAR_S
}

function totpUri(e: Entry): string {
  if (!e.totp) return ''
  const t = e.totp
  const label = encodeURIComponent(t.label ?? e.title)
  const q = new URLSearchParams({ secret: t.secret, algorithm: t.algorithm, digits: String(t.digits), period: String(t.period) })
  if (t.issuer) q.set('issuer', t.issuer)
  return `otpauth://totp/${label}?${q.toString()}`
}

function openSafeUrl(url: string): void {
  let u = url.trim()
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`
  const parsed = new URL(u)
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Alleen webadressen kunnen geopend worden.')
  void shell.openExternal(parsed.toString())
}

// ---------- IPC ----------
type Handlers = { [K in keyof Api]?: (...args: Parameters<Api[K]>) => unknown }

/** Verpakt fouten als { ok:false, error } zodat het scherm een nette melding toont. */
function wrap<T>(fn: () => T | Promise<T>): Promise<Result<T>> {
  return Promise.resolve()
    .then(fn)
    .then((value) => ({ ok: true as const, value }))
    .catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
}

const handlers: Handlers = {
  login: (password) =>
    wrap(async () => {
      const now = Date.now()
      if (now < blockedUntil) throw new VaultError(`Te veel pogingen. Probeer het over ${Math.ceil((blockedUntil - now) / 1000)} seconden opnieuw.`)
      const file = readVaultFile(vaultPath())
      if (!file) throw new VaultError(`Geen kluis gevonden op ${vaultPath()}.`)
      try {
        session = openVault(file, password, (f) => writeVaultFile(vaultPath(), f))
      } catch (e) {
        failedLogins++
        if (failedLogins >= 5) blockedUntil = Date.now() + Math.min(300, 15 * 2 ** (failedLogins - 5)) * 1000
        throw e
      }
      failedLogins = 0
      touch()
      // Highrise alvast zoeken en klaarzetten, zodat het er staat als iemand het menu opent
      const s = session
      if (s.canUseScript('highrise'))
        highrise.prepare(highriseHooks(s.info().name)).catch(() => {
          // niet erg: het menu probeert het opnieuw
        })
      startHighriseLive(s)
      startMailMelder()
      startTaakMelder(s)
      return session.info()
    }),
  logout: () => lock(),
  vaultExists: () => fs.existsSync(vaultPath()),
  importVault: () =>
    wrap(async () => {
      if (session) throw new Error('Vergrendel eerst het dashboard.')
      const r = await dialog.showOpenDialog(win!, {
        title: 'Kies het kluisbestand (vault.json of Icares-kluis_….json)',
        filters: [{ name: 'Kluis', extensions: ['json'] }],
        properties: ['openFile']
      })
      if (r.canceled || !r.filePaths[0]) return false
      const file = readVaultFile(r.filePaths[0])
      if (!file || !Array.isArray(file.users) || file.users.length === 0) throw new Error('Dit is geen geldig kluisbestand.')
      const target = vaultPath()
      if (fs.existsSync(target)) {
        const current = readVaultFile(target)
        if (current && current.revision > file.revision) throw new Error(`De kluis op deze pc is nieuwer (versie ${current.revision}) dan het gekozen bestand (versie ${file.revision}).`)
      }
      writeVaultFile(target, file)
      return true
    }),
  exportVault: () =>
    wrap(async () => {
      needSuper()
      const stamp = new Date().toISOString().slice(0, 10)
      const r = await dialog.showSaveDialog(win!, {
        title: 'Kluis opslaan (bijv. op een USB-stick)',
        defaultPath: path.join(app.getPath('documents'), `Icares-kluis_${stamp}.json`),
        filters: [{ name: 'Kluis', extensions: ['json'] }]
      })
      if (r.canceled || !r.filePath) return null
      fs.copyFileSync(vaultPath(), r.filePath)
      return r.filePath
    }),
  session: () => session?.info() ?? null,
  changeOwnPassword: (cur, next) => wrap(() => need().changeOwnPassword(cur, next)),
  activity: () => touch(),

  listEntries: () => wrap(() => need().listEntries().map(summary)),
  reveal: (id) => wrap(() => need().getEntry(id).password ?? ''),
  copy: (id, field: CopyField) =>
    wrap(() => {
      const e = need().getEntry(id)
      const value = field === 'totp' ? (e.totp ? totpCode(e.totp).code : '') : (e[field] ?? '')
      if (!value) throw new Error('Dit veld is leeg.')
      return copyTemporarily(value)
    }),
  totpCodes: () =>
    wrap(() =>
      need()
        .listEntries()
        .filter((e) => e.totp)
        .map((e) => ({ entryId: e.id, period: e.totp!.period, ...totpCode(e.totp!) }))
    ),
  openUrl: (url) => wrap(() => openSafeUrl(url)),

  getEntry: (id) =>
    wrap((): EditableEntry => {
      const e = needSuper().getEntry(id)
      const { totp: _t, ...rest } = e
      return { ...rest, totpUri: totpUri(e) }
    }),
  saveEntry: (id, input: EntryInput) =>
    wrap(() => {
      const s = needSuper()
      const prev = id ? s.getEntry(id) : null
      let totp = prev?.totp
      if (input.totpUri !== undefined) totp = input.totpUri.trim() ? parseTotp(input.totpUri) : undefined
      if (!input.title.trim()) throw new Error('Geef het item een titel.')
      const saved = s.upsertEntry({
        id: id ?? undefined,
        groupId: input.groupId,
        title: input.title.trim(),
        kind: input.kind,
        urls: input.urls.map((u) => u.trim()).filter(Boolean),
        username: input.username?.trim() || undefined,
        password: input.password !== undefined ? input.password || undefined : prev?.password,
        notes: input.notes?.trim() || undefined,
        extra: input.extra?.trim() || undefined,
        totp,
        privateKey: prev?.privateKey
      })
      return summary(saved)
    }),
  deleteEntry: (id) => wrap(() => needSuper().deleteEntry(id)),
  addGroup: (name) => wrap(() => needSuper().addGroup(name)),
  renameGroup: (id, name) => wrap(() => needSuper().renameGroup(id, name)),
  deleteGroup: (id) => wrap(() => needSuper().deleteGroup(id)),
  allGroups: () => wrap(() => needSuper().info().groups),
  wefactSleutelGroep: () =>
    wrap(() => {
      const s = needSuper()
      const k = kiesWefactSleutel(s.listEntries())
      if (!k?.groepId) return null
      return { groepId: k.groepId, groepNaam: s.info().groups.find((g) => g.id === k.groepId)?.name ?? '?', titel: k.titel }
    }),
  listUsers: () => wrap(() => needSuper().listUsers()),
  createUser: (name, role, pw, groups, scripts) => wrap(() => needSuper().createUser(name, role, pw, groups, scripts)),
  setAccess: (userId, groups, scripts) => wrap(() => needSuper().setAccess(userId, groups, scripts)),
  resetPassword: (userId, pw) => wrap(() => needSuper().resetPassword(userId, pw)),
  deleteUser: (userId) => wrap(() => needSuper().deleteUser(userId)),
  generatePassword: () => {
    const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    const part = (): string => Array.from({ length: 5 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('')
    return `${part()}-${part()}-${part()}-${part()}`
  },

  totpFromImage: () =>
    wrap(async () => {
      needSuper()
      const r = await dialog.showOpenDialog(win!, {
        title: 'Kies een foto of screenshot van de 2FA-QR-code',
        filters: [{ name: 'Afbeelding', extensions: ['png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp'] }],
        properties: ['openFile']
      })
      if (r.canceled || !r.filePaths[0]) return null
      let img = nativeImage.createFromPath(r.filePaths[0])
      if (img.isEmpty()) throw new Error('Deze afbeelding kan niet gelezen worden.')
      const tryDecode = (im: Electron.NativeImage): string[] => {
        const { width, height } = im.getSize()
        const bgra = im.toBitmap()
        const rgba = new Uint8ClampedArray(bgra.length)
        for (let i = 0; i < bgra.length; i += 4) {
          rgba[i] = bgra[i + 2]
          rgba[i + 1] = bgra[i + 1]
          rgba[i + 2] = bgra[i]
          rgba[i + 3] = bgra[i + 3]
        }
        return findQrPayloads({ data: rgba, width, height })
      }
      let payloads = tryDecode(img)
      if (payloads.length === 0 && img.getSize().width > 1400) {
        img = img.resize({ width: 1200, quality: 'best' })
        payloads = tryDecode(img)
      }
      if (payloads.length === 0) throw new Error('Geen QR-code gevonden. Maak de foto scherper of dichterbij, of gebruik een screenshot.')
      const out: { label: string; issuer: string; uri: string }[] = []
      for (const p of payloads) {
        if (p.startsWith('otpauth-migration://')) {
          for (const o of parseMigration(p)) out.push({ label: o.name, issuer: o.issuer ?? '', uri: toOtpauthUri(o) })
        } else if (p.toLowerCase().startsWith('otpauth://')) {
          const c = parseTotp(p)
          out.push({ label: c.label ?? '', issuer: c.issuer ?? '', uri: toOtpauthUri(c) })
        }
      }
      if (out.length === 0) throw new Error('Er staat een QR-code op, maar dat is geen 2FA-code.')
      return out
    }),

  listScripts: () =>
    wrap(() => {
      const s = need()
      const settings = loadSettings()
      return SCRIPTS.filter((d) => s.canUseScript(d.id)).map((d) => toView(d, settings))
    }),
  allScripts: () => wrap(() => (needSuper(), SCRIPTS)),
  runScript: (id, args) =>
    wrap(() => {
      if (!need().canUseScript(id)) throw new Error('Je hebt geen toegang tot dit script.')
      runScript(findScript(id), args, loadSettings())
    }),
  openScriptFolder: (id) =>
    wrap(async () => {
      if (!need().canUseScript(id)) throw new Error('Geen toegang.')
      const dir = scriptFolder(findScript(id), loadSettings())
      const err = await shell.openPath(dir)
      if (err) throw new Error(`Map niet gevonden: ${dir}`)
    }),
  openScriptFile: (id) =>
    wrap(async () => {
      if (!need().canUseScript(id)) throw new Error('Geen toegang.')
      const err = await shell.openPath(scriptPath(findScript(id), loadSettings()))
      if (err) throw new Error(err)
    }),
  editScript: (id) =>
    wrap(() => {
      if (!need().canUseScript(id)) throw new Error('Geen toegang.')
      const p = scriptPath(findScript(id), loadSettings())
      if (!fs.existsSync(p)) throw new Error(`Script niet gevonden: ${p}`)
      // Kladblok opent elk tekstbestand; .pl en .sql hebben vaak geen standaardprogramma
      spawn('notepad.exe', [p], { detached: true, stdio: 'ignore' }).unref()
    }),
  copySql: (id) =>
    wrap(() => {
      if (!need().canUseScript(id)) throw new Error('Geen toegang.')
      const def = findScript(id)
      return copyTemporarily(fs.readFileSync(toView(def, loadSettings()).fullPath, 'utf8'))
    }),
  openDoc: (id, index) =>
    wrap(async () => {
      if (!need().canUseScript(id)) throw new Error('Geen toegang.')
      const settings = loadSettings()
      const doc = findScript(id).docs?.[index]
      if (!doc) throw new Error('Document niet gevonden.')
      const full = insideRoot(path.join(settings.scriptsRoot, doc.path), settings)
      const err = await shell.openPath(full)
      if (err) throw new Error(`Kan niet openen: ${full}`)
    }),
  pickFile: (scriptId, argId, save) =>
    wrap(async () => {
      if (!need().canUseScript(scriptId)) throw new Error('Geen toegang.')
      const def = findScript(scriptId)
      const arg = def.args?.find((a) => a.id === argId)
      const filters = arg?.extensions ? [{ name: arg.label, extensions: arg.extensions }] : []
      const defaultPath = scriptFolder(def, loadSettings())
      if (save) {
        const r = await dialog.showSaveDialog(win!, { defaultPath, filters })
        return r.canceled ? null : (r.filePath ?? null)
      }
      const r = await dialog.showOpenDialog(win!, { defaultPath, filters, properties: ['openFile'] })
      return r.canceled ? null : r.filePaths[0]
    }),

  tunnelState: () => db.tunnel.status(),
  tunnelOpen: () => wrap(() => db.openTunnel(need())),
  tunnelClose: () => db.tunnel.close(),
  runSql: (id) =>
    wrap(() => {
      if (!need().canUseScript(id)) throw new Error('Je hebt geen toegang tot dit script.')
      return db.runScriptSql(need(), id)
    }),
  exportResult: (name, result, format) =>
    wrap(async () => {
      need()
      const stamp = new Date().toISOString().slice(0, 10)
      const safe = name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'resultaat'
      const r = await dialog.showSaveDialog(win!, {
        defaultPath: path.join(app.getPath('documents'), `${safe}_${stamp}.${format}`),
        filters: format === 'xlsx' ? [{ name: 'Excel', extensions: ['xlsx'] }] : [{ name: 'Tab-gescheiden', extensions: ['tsv'] }]
      })
      if (r.canceled || !r.filePath) return null
      if (format === 'xlsx') await writeXlsx(r.filePath, name, result)
      else fs.writeFileSync(r.filePath, '﻿' + toTsv(result), 'utf8')
      return r.filePath
    }),
  copyResult: (result) =>
    wrap(async () => {
      need()
      await clipboard.writeText(toTsv(result, false))
    }),
  openPath: (p) =>
    wrap(async () => {
      need()
      if (!/\.(xlsx|tsv)$/i.test(p) || !fs.existsSync(p)) throw new Error('Bestand niet gevonden.')
      const err = await shell.openPath(p)
      if (err) throw new Error(err)
    }),
  dbConfig: () =>
    wrap(() => {
      const s = needSuper()
      const names = Object.fromEntries(s.info().groups.map((g) => [g.id, g.name]))
      return db.dbConfigView(s, (id) => names[id] ?? '')
    }),
  setDbConfig: (tunnelEntryId, dbEntryId) =>
    wrap(() => {
      const s = needSuper()
      s.setConfig({ tunnelEntryId: tunnelEntryId ?? undefined, dbEntryId: dbEntryId ?? undefined })
      db.tunnel.close()
    }),
  importSshKey: (entryId) =>
    wrap(async () => {
      const s = needSuper()
      const r = await dialog.showOpenDialog(win!, {
        title: 'Kies de privé SSH-sleutel (bijv. id_rsa, zonder .pub)',
        properties: ['openFile', 'showHiddenFiles']
      })
      if (r.canceled || !r.filePaths[0]) return false
      db.importKey(s, entryId, r.filePaths[0])
      return true
    }),
  testDb: () => wrap(() => db.testDb(need())),

  ipiPreview: () =>
    wrap(() => {
      if (!need().canUseScript('ipi-facturen')) throw new Error('Geen toegang tot IPI-facturatie.')
      return ipi.preview(need())
    }),
  ipiSamplePdf: (orgId) =>
    wrap(async () => {
      if (!need().canUseScript('ipi-facturen')) throw new Error('Geen toegang.')
      const f = await ipi.samplePdf(need(), Number(orgId))
      const err = await shell.openPath(f)
      if (err) throw new Error(err)
    }),
  ipiSend: (opts) =>
    wrap(() => {
      if (!need().canUseScript('ipi-facturen')) throw new Error('Geen toegang tot IPI-facturatie.')
      return ipi.send(need(), opts, (line) => {
        touch()
        win?.webContents.send('icares:ipiLog', line)
      })
    }),
  ipiResend: (runId) =>
    wrap(() => {
      if (!need().canUseScript('ipi-facturen')) throw new Error('Geen toegang.')
      return ipi.resend(String(runId), (line) => win?.webContents.send('icares:ipiLog', line))
    }),
  ipiOpenFile: (file) =>
    wrap(async () => {
      if (!need().canUseScript('ipi-facturen')) throw new Error('Geen toegang.')
      const full = path.resolve(String(file))
      const local = path.join(app.getPath('documents'), `IPI-facturen ${new Date().getFullYear()}`)
      const allowed = [ipi.invoiceFolder(), path.join(localDataDir(), 'ipi-test'), local].some((d) => full.startsWith(path.resolve(d) + path.sep) || full === path.resolve(d))
      if (!allowed || !fs.existsSync(full)) throw new Error('Bestand niet gevonden.')
      const err = await shell.openPath(full)
      if (err) throw new Error(err)
    }),
  ipiOpenInvoices: () =>
    wrap(() => {
      if (!need().canUseScript('ipi-betaald')) throw new Error('Geen toegang tot betaalde IPI-facturen.')
      return ipi.openInvoices(need())
    }),
  ipiMarkPaid: (userIds) =>
    wrap(() => {
      if (!need().canUseScript('ipi-betaald')) throw new Error('Geen toegang tot betaalde IPI-facturen.')
      if (!Array.isArray(userIds)) throw new Error('Ongeldige invoer.')
      return ipi.markPaid(need(), userIds.map(Number))
    }),
  ipiConfig: () =>
    wrap(() => {
      if (!need().canUseScript('ipi-facturen')) throw new Error('Geen toegang.')
      return ipi.ipiConfig(need())
    }),
  ipiSetConfig: (cfg: Partial<IpiConfig>) =>
    wrap(() => {
      const s = needSuper()
      const next = { ...ipi.ipiConfig(s), ...cfg }
      next.infoRecipients = next.infoRecipients.map((x) => x.trim()).filter(Boolean)
      if (next.infoRecipients.some((x) => !isEmail(x))) throw new Error('Een van de ter-info-adressen is ongeldig.')
      if (next.testAddress && !isEmail(next.testAddress)) throw new Error('Het testadres is ongeldig.')
      s.setConfig({ ipi: next })
      return next
    }),

  peopleSearchOrgs: (q) =>
    wrap(() => {
      if (!need().canUseScript('clienten-verwijderen')) throw new Error('Geen toegang tot personen verwijderen.')
      return people.searchOrgs(need(), String(q))
    }),
  peopleList: (orgId) =>
    wrap(() => {
      if (!need().canUseScript('clienten-verwijderen')) throw new Error('Geen toegang tot personen verwijderen.')
      return people.orgPeople(need(), Number(orgId))
    }),
  peopleDryRun: (userId) =>
    wrap(() => {
      if (!need().canUseScript('clienten-verwijderen')) throw new Error('Geen toegang tot personen verwijderen.')
      return people.dryRun(need(), Number(userId))
    }),
  peopleDelete: (orgId, userId) =>
    wrap(() => {
      if (!need().canUseScript('clienten-verwijderen')) throw new Error('Geen toegang tot personen verwijderen.')
      return people.deletePerson(need(), Number(orgId), Number(userId))
    }),

  peopleStatusOptions: () =>
    wrap(() => {
      if (!need().canUseScript('clienten-verwijderen')) throw new Error('Geen toegang.')
      return people.statusOptions(need())
    }),
  peopleSetStatus: (orgId, userId, status) =>
    wrap(() => {
      if (!need().canUseScript('clienten-verwijderen')) throw new Error('Geen toegang.')
      return people.setStatus(need(), Number(orgId), Number(userId), String(status))
    }),
  peopleSetEmail: (orgId, userId, email) =>
    wrap(() => {
      if (!need().canUseScript('clienten-verwijderen')) throw new Error('Geen toegang.')
      return people.setEmail(need(), Number(orgId), Number(userId), String(email))
    }),
  openAuditLog: () =>
    wrap(async () => {
      need()
      if (!fs.existsSync(auditFile())) throw new Error('Er zijn nog geen wijzigingen vastgelegd op deze pc.')
      const err = await shell.openPath(auditFile())
      if (err) throw new Error(err)
    }),

  fontysPickExcel: () =>
    wrap(async () => {
      if (!need().canUseScript('fontys-studenten')) throw new Error('Geen toegang.')
      const r = await dialog.showOpenDialog(win!, { title: 'Kies het Excel-bestand van Fontys', filters: [{ name: 'Excel', extensions: ['xlsx'] }], properties: ['openFile'] })
      return r.canceled ? null : (r.filePaths[0] ?? null)
    }),
  fontysPlan: (file, settings) =>
    wrap(async () => {
      const s = need()
      if (!s.canUseScript('fontys-studenten')) throw new Error('Geen toegang.')
      const st: FontysSettings = {
        organizationId: Number(settings.organizationId),
        createdBy: Number(settings.createdBy),
        countryRegionId: Number(settings.countryRegionId),
        countryId: Number(settings.countryId),
        languageId: Number(settings.languageId)
      }
      if (Object.values(st).some((v) => !Number.isInteger(v) || v <= 0)) throw new Error('Vul bij de instellingen alleen hele getallen in.')
      if (!fs.existsSync(String(file))) throw new Error('Excel-bestand niet gevonden.')
      const rows = await fontys.readExcel(String(file))
      await db.ensureOpen(s)
      const conn = await dbConnect(db.tunnel, db.dbLogin(s))
      try {
        const plan = await fontys.plan(conn, rows, st, path.basename(String(file)))
        fontysLast = { file: String(file), settings: st, plan }
        return plan
      } finally {
        await conn.end().catch(() => conn.destroy())
      }
    }),
  fontysApply: () =>
    wrap(async () => {
      const s = need()
      if (!s.canUseScript('fontys-studenten')) throw new Error('Geen toegang.')
      if (!fontysLast) throw new Error('Controleer eerst het Excel-bestand.')
      const prev = fontysLast
      await db.ensureOpen(s)
      const conn = await dbConnect(db.tunnel, db.dbLogin(s))
      try {
        // Vlak voor het aanmaken opnieuw controleren: de database kan intussen veranderd zijn
        const fresh = await fontys.plan(conn, await fontys.readExcel(prev.file), prev.settings, prev.plan.file)
        const sig = (p: FontysPlan): string => p.rows.map((r) => `${r.email}:${r.action}`).join('|')
        if (sig(fresh) !== sig(prev.plan)) {
          fontysLast = { ...prev, plan: fresh }
          throw new Error('Sinds de controle is er iets veranderd (in het bestand of in de database). Bekijk het nieuwe overzicht en klik daarna opnieuw op "Accounts aanmaken".')
        }
        const r = await fontys.apply(conn, fresh, s.info().name)
        for (const row of fresh.rows.filter((x) => x.action === 'subadres')) audit(s.info().name, 'e-mail gewijzigd (Fontys-subadres)', row.existing!.id, `${row.email} -> ${row.existing!.newEmail}`)
        audit(s.info().name, 'Fontys-studenten aangemaakt', 0, `${r.created} professional(s) bij org ${fresh.settings.organizationId} uit ${fresh.file}`)
        fontysLast = null
        return r
      } finally {
        await conn.end().catch(() => conn.destroy())
      }
    }),
  fontysSaveSql: () =>
    wrap(async () => {
      const s = need()
      if (!s.canUseScript('fontys-studenten')) throw new Error('Geen toegang.')
      if (!fontysLast) throw new Error('Controleer eerst het Excel-bestand.')
      const stamp = new Date().toISOString().slice(0, 10)
      const r = await dialog.showSaveDialog(win!, {
        defaultPath: path.join(app.getPath('documents'), `insert_fontys_studenten_${stamp}.sql`),
        filters: [{ name: 'SQL', extensions: ['sql'] }]
      })
      if (r.canceled || !r.filePath) return null
      fs.writeFileSync(r.filePath, fontys.buildSql(fontysLast.plan, s.info().name), 'utf8')
      return r.filePath
    }),

  linkInstitutions: () =>
    wrap(() => {
      if (!need().canUseScript('linkchecker')) throw new Error('Geen toegang.')
      return db.linkInstitutions()
    }),
  linkUrlsFromDb: (id) =>
    wrap(() => {
      if (!need().canUseScript('linkchecker')) throw new Error('Geen toegang.')
      return db.linkUrlsFromDb(need(), id)
    }),
  linkUrlsFromFile: () =>
    wrap(async () => {
      if (!need().canUseScript('linkchecker')) throw new Error('Geen toegang.')
      const r = await dialog.showOpenDialog(win!, {
        defaultPath: path.join(loadSettings().scriptsRoot, 'Links_checken_gouden_onderwijs'),
        filters: [{ name: 'Tekst', extensions: ['txt'] }],
        properties: ['openFile']
      })
      if (r.canceled || !r.filePaths[0]) return null
      const urls = fs.readFileSync(r.filePaths[0], 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
      return { file: r.filePaths[0], urls }
    }),
  linkCheck: (urls) =>
    wrap(() => {
      if (!need().canUseScript('linkchecker')) throw new Error('Geen toegang.')
      if (!Array.isArray(urls) || urls.length === 0) throw new Error('Geen links om te controleren.')
      if (urls.length > 5000) throw new Error('Maximaal 5000 links per keer.')
      return checkLinks(urls.map(String), (done, total) => {
        touch()
        win?.webContents.send('icares:linkProgress', done, total)
      })
    }),
  linkCancel: () => cancelLinkCheck(),

  adminStatus: () =>
    wrap(() => {
      if (!need().canUseScript('administratie')) throw new Error('Je hebt geen toegang tot de administratie.')
      return administratie.status(loadSettings().adminRoot)
    }),
  adminStart: () =>
    wrap(async () => {
      if (!need().canUseScript('administratie')) throw new Error('Je hebt geen toegang tot de administratie.')
      const s = need()
      const root = loadSettings().adminRoot
      // In de demo mag de WeFact-sleutel uit de kluis gebruikt worden om live te lezen (opslaan blijft geblokkeerd)
      const key = kiesWefactSleutel(s.listEntries())?.sleutel
      await administratie.start(root, key)
      return administratie.status(root)
    }),
  adminInstall: () =>
    wrap(() => {
      if (!need().canUseScript('administratie')) throw new Error('Je hebt geen toegang tot de administratie.')
      administratie.install(loadSettings().adminRoot)
    }),

  adminMakeDemo: () =>
    wrap(async () => {
      needSuper()
      const r = await dialog.showOpenDialog(win!, { title: 'Waar moet het demopakket komen? (bijv. je USB-stick)', properties: ['openDirectory', 'createDirectory'] })
      if (r.canceled || !r.filePaths[0]) return null
      const dest = await administratie.makeDemoPackage(loadSettings().adminRoot, r.filePaths[0], (line) => {
        touch()
        win?.webContents.send('icares:adminProgress', line)
      })
      audit(need().info().name, 'demopakket administratie gemaakt', 0, dest)
      return dest
    }),
  adminOpenDemo: () =>
    wrap(async () => {
      if (!need().canUseScript('administratie')) throw new Error('Je hebt geen toegang tot de administratie.')
      const r = await dialog.showOpenDialog(win!, { title: 'Kies de map "Icares-administratie-demo_…"', properties: ['openDirectory'] })
      if (r.canceled || !r.filePaths[0]) return false
      await administratie.openDemoPackage(r.filePaths[0])
      return true
    }),
  adminRemoveDemo: () =>
    wrap(() => {
      if (!need().canUseScript('administratie')) throw new Error('Geen toegang.')
      administratie.removeDemo()
    }),

  checkRequirements: async (ids) => {
    const s = need()
    const list = ids?.length ? ids : PC_REQUIREMENTS
    return Promise.all(
      list.map(async (id) => {
        if (id !== 'tunnel') return checkRequirement(id)
        const p = db.problems(s)
        return { id, ...LABELS.tunnel, ok: p.length === 0, detail: p.length ? p.join(' ') : 'Klaar voor gebruik.' }
      })
    )
  },
  installRequirement: (id) =>
    wrap(async () => {
      need()
      await installRequirement(id)
    }),
  // Microsoft 365: wat iemand ziet, bepalen de rechten in SharePoint en Entra. Wel eerst ingelogd in het dashboard.
  m365Status: () => wrap(() => (need(), m365.status())),
  m365Configure: (clientId, tenantId) => wrap(() => (need(), m365.configure(String(clientId), String(tenantId)))),
  m365Connect: () => wrap(() => (need(), m365.connect())),
  m365Disconnect: () => wrap(() => (need(), m365.disconnect())),
  m365Libraries: () => wrap(() => (need(), m365.configuredLibraries())),
  m365AddLibrary: (siteName) => wrap(() => (need(), m365.addLibrary(String(siteName)))),
  m365RemoveLibrary: (driveId) => wrap(() => (need(), m365.removeLibrary(String(driveId)))),
  docsLibraries: () => wrap(() => (need(), m365.listLibraries())),
  docsSearch: (query) => wrap(() => (need(), m365.search(query))),
  docsList: (driveId, itemId) => wrap(() => (need(), m365.list(driveId, itemId))),
  docsRecent: () => wrap(() => (need(), m365.recent())),
  docsChanged: () => wrap(() => (need(), m365.changed())),
  docsPinned: () => wrap(() => (need(), m365.pinned())),
  docsPin: (ref) => wrap(() => (need(), m365.pin(docRef(ref)))),
  docsUnpin: (ref) => wrap(() => (need(), m365.unpin(docRef(ref)))),
  docsOpen: (ref) => wrap(() => (need(), m365.open(docRef(ref)))),
  docsOpenFolder: (ref) => wrap(() => (need(), m365.openFolder(docRef(ref)))),
  colleaguesList: () => wrap(() => (need(), m365.colleagues())),
  colleaguePhoto: (id) => wrap(() => (need(), m365.photo(String(id)))),
  colleagueContact: (id, way) =>
    wrap(() => {
      need()
      if (way !== 'mail' && way !== 'call' && way !== 'chat') throw new Error('Onbekende manier van contact.')
      return m365.contact(String(id), way)
    }),

  // mail (Combell: support@ uit de kluis en zelf gekoppelde adressen)
  mailboxen: () =>
    wrap(() => {
      const s = need()
      const { userId, name } = s.info()
      const v = voorkeurenVan(userId)
      const { boxen, onleesbaar } = mailboxenVan(s)
      const gekoppeld = new Set(boxen.filter((b) => b.soort === 'eigen').map((b) => b.adres))
      return {
        mailboxen: boxen.map(({ id, adres, titel, soort }) => ({ id, adres, titel, soort })),
        koppelbaar: KOPPELBARE_ADRESSEN.filter((a) => !gekoppeld.has(a) && !boxen.some((b) => b.adres === a)),
        opnieuwKoppelen: onleesbaar,
        laatsteVan: v.laatsteVan,
        handtekeningen: v.handtekeningen,
        naam: name
      }
    }),
  mailKoppelen: (adres, wachtwoord) =>
    wrap(async () => {
      const s = need()
      const a = String(adres ?? '').trim().toLowerCase()
      if (!KOPPELBARE_ADRESSEN.includes(a)) throw new Error('Kies een van de e-mailadressen uit de lijst.')
      const pass = String(wachtwoord ?? '')
      if (!pass.trim()) throw new Error('Vul het wachtwoord van de mailbox in.')
      const box = eigenMailbox(a, pass)
      if (!mailTestMap()) await controleerLogin(box) // eerst kijken of inloggen lukt
      const { userId, name } = s.info()
      bewaarKoppeling(userId, a, s.sealForSelf(pass, mailDoel(a)))
      bewaarLaatsteVan(userId, box.id)
      audit(name, 'mailadres gekoppeld', 0, a)
      return { id: box.id, adres: box.adres, titel: box.titel, soort: box.soort }
    }),
  mailOntkoppelen: (adres) =>
    wrap(() => {
      const s = need()
      const a = String(adres ?? '').trim().toLowerCase()
      const { userId, name } = s.info()
      verwijderKoppeling(userId, a)
      audit(name, 'mailadres ontkoppeld', 0, a)
    }),
  mailHandtekening: (adres, tekst) =>
    wrap(() => {
      const s = need()
      const a = String(adres ?? '').trim().toLowerCase()
      if (!mailboxenVan(s).boxen.some((m) => m.adres === a)) throw new Error('Onbekende mailbox.')
      bewaarHandtekening(s.info().userId, a, String(tekst ?? ''))
    }),
  mailBijlageKiezen: () =>
    wrap(async () => {
      need()
      const r = await dialog.showOpenDialog(win!, { title: 'Bijlagen kiezen', properties: ['openFile', 'multiSelections'] })
      if (r.canceled) return []
      return r.filePaths.map((p) => {
        const pad = path.resolve(p)
        gekozenBijlagen.add(pad.toLowerCase())
        return { pad, naam: path.basename(pad), aan: true, grootte: fs.statSync(pad).size }
      })
    }),
  mailVersturen: (concept) =>
    wrap(async () => {
      const s = need()
      const c = (concept ?? {}) as MailConcept
      const box = mailboxMetId(s, c.van)
      const bijlagen = controleerBijlagen(Array.isArray(c.bijlagen) ? c.bijlagen.map(String) : [], (p) => magBijlage(s, p))
      const { userId, name } = s.info()
      const r = await verstuur(box, name, c, bijlagen, { testMap: mailTestMap() })
      bewaarLaatsteVan(userId, box.id)
      audit(name, 'mail verstuurd', 0, `van ${box.adres} aan ${r.ontvangers.join(', ')}: ${String(c.onderwerp ?? '').trim()}${bijlagen.length ? ` [${bijlagen.map((b) => b.naam).join(', ')}]` : ''}`)
      return r
    }),
  mailInbox: (mailboxId, overslaan) =>
    wrap(async () => {
      const box = mailboxMetId(need(), mailboxId)
      const t = mailTestMap()
      return t ? testInbox(t).lijst() : inboxLijst(box, Math.max(0, Math.floor(Number(overslaan) || 0)))
    }),
  mailLezen: (mailboxId, uid) =>
    wrap(async () => {
      const box = mailboxMetId(need(), mailboxId)
      const t = mailTestMap()
      return t ? testInbox(t).lees(Number(uid)) : inboxLees(box, Number(uid))
    }),
  mailBijlageOpslaan: (mailboxId, uid, deel) =>
    wrap(async () => {
      const box = mailboxMetId(need(), mailboxId)
      const t = mailTestMap()
      const b = t ? testInbox(t).bijlage(Number(uid), String(deel)) : await inboxBijlage(box, Number(uid), String(deel))
      const r = await dialog.showSaveDialog(win!, { title: 'Bijlage opslaan', defaultPath: path.join(app.getPath('downloads'), veiligeNaam(b.naam)) })
      if (r.canceled || !r.filePath) return null
      fs.writeFileSync(r.filePath, b.data)
      return r.filePath
    }),
  mailMeldingen: (aan) =>
    wrap(() => {
      const id = need().info().userId
      if (typeof aan === 'boolean') zetMeldingen(id, aan)
      return meldingenAan(id)
    }),
  mailBijlagenDoorsturen: (mailboxId, uid) =>
    wrap(async () => {
      const box = mailboxMetId(need(), mailboxId)
      const t = mailTestMap()
      const inhoud = t ? testInbox(t).lees(Number(uid)) : await inboxLees(box, Number(uid))
      if (!inhoud.bijlagen.length) return []
      // In een eigen tijdelijke map; deze bestanden mogen daarna als bijlage mee (zoals zelf gekozen bestanden)
      const map = fs.mkdtempSync(path.join(app.getPath('temp'), 'icares-doorsturen-'))
      const uit = []
      for (const x of inhoud.bijlagen) {
        const b = t ? testInbox(t).bijlage(Number(uid), x.deel) : await inboxBijlage(box, Number(uid), x.deel)
        let pad = path.join(map, veiligeNaam(b.naam))
        for (let i = 2; fs.existsSync(pad); i++) pad = path.join(map, `${i}-${veiligeNaam(b.naam)}`)
        fs.writeFileSync(pad, b.data)
        gekozenBijlagen.add(path.resolve(pad).toLowerCase())
        uit.push({ pad: path.resolve(pad), naam: b.naam, aan: true, grootte: b.data.length })
      }
      return uit
    }),


  prijzenLaden: () =>
    wrap(() => {
      needOffertes()
      return laadPrijzen(loadSettings().salesRoot)
    }),
  prijzenOpslaan: (tabel, versie) =>
    wrap(() => {
      const s = needSuper()
      controleerPrijstabel(tabel)
      const root = loadSettings().salesRoot
      slaPrijzenOp(root, tabel, String(versie), s.info().name)
      audit(s.info().name, 'prijzen opgeslagen', 0, `jaren ${tabel.jaren.map((j) => j.jaar).join(', ')}`)
      return laadPrijzen(root)
    }),
  wefactDebiteuren: (tekst) =>
    wrap(async () => {
      const s = needOffertes()
      const t = String(tekst ?? '').trim()
      return t.length < 2 ? [] : metWefact(s, (w) => w.zoekDebiteuren(t.slice(0, 100)))
    }),
  wefactDebiteur: (id) => wrap(async () => metWefact(needOffertes(), (w) => w.debiteur(Number(id)))),
  documentMaken: (opdracht) =>
    wrap(async () => {
      const s = needOffertes()
      const root = loadSettings().salesRoot
      const pdf = wefactTest() && process.env.ICARES_GEEN_PDF === '1' ? async () => ({ ok: false as const, reden: 'testmodus' }) : naarPdf
      const r = await maakDocument(root, laadPrijzen(root).tabel, opdracht, s.info().name, pdf)
      audit(s.info().name, `${opdracht.soort} gemaakt`, 0, r.docx)
      return r
    }),
  documentOpenen: (pad, hoe) =>
    wrap(async () => {
      needOffertes()
      const p = binnenSales(pad)
      const log = process.env.ICARES_OPEN_LOG
      if (wefactTest() && log) return void fs.appendFileSync(log, `${hoe} ${p}\n`)
      if (hoe === 'map') return void shell.showItemInFolder(p)
      const fout = await shell.openPath(p)
      if (fout) throw new Error(`Openen lukte niet: ${fout}`)
    }),

  highriseStatus: (rescan) =>
    wrap(async () => {
      const s = needHighrise()
      const st = await highrise.check(highriseHooks(s.info().name), !!rescan)
      const configured = !!kiesHighriseSleutel(s.listEntries())
      return { ...st, user: s.info().name, ...(staffVan(s) ? { staff: staffVan(s) } : {}), ...(st.live ? { live: { ...st.live, configured } } : {}), mails: mailArchiefStatus(s) }
    }),
  highriseSyncNow: () =>
    wrap(async () => {
      const s = needHighrise()
      const cfg = kiesHighriseSleutel(s.listEntries())
      await mailArchief(s)
      if (!cfg) throw new Error(GEEN_HIGHRISE_SLEUTEL)
      await highrise.liveSync(cfg, hrLiveHooks)
      const st = highrise.status()
      if (st.live?.error) throw new Error(st.live.error)
      return { ...st, user: s.info().name, ...(st.live ? { live: { ...st.live, configured: true } } : {}), mails: mailArchiefStatus(s) }
    }),
  highriseSearch: (q) =>
    wrap(() => {
      needHighrise()
      return highrise.search({
        text: String(q?.text ?? '').slice(0, 200),
        kind: ['all', 'company', 'person', 'deal', 'case'].includes(q?.kind) ? q.kind : 'all',
        ...(q?.tag ? { tag: String(q.tag) } : {}),
        inNotes: !!q?.inNotes,
        sort: q?.sort === 'updated' ? 'updated' : 'name',
        limit: Number(q?.limit) || 200
      })
    }),
  highriseDetail: (id) => wrap(() => highrise.detail(String(id), needHighrise().info().name)),
  highriseFeed: (offset, limit) =>
    wrap(() => highrise.feed(Math.max(0, Number(offset) || 0), Math.min(200, Math.max(1, Number(limit) || 50)), needHighrise().info().name)),
  highriseRecent: () => wrap(() => highrise.recent(needHighrise().info().name)),
  highriseTasks: () =>
    wrap(() => {
      needHighrise()
      return highrise.tasks()
    }),
  highriseAddNote: (contactId, body) => wrap(() => highrise.addNote(needHighrise().info().name, String(contactId), String(body ?? ''))),
  highriseDeleteNote: (id) => wrap(() => highrise.deleteNote(needHighrise().info().name, String(id))),
  highriseAddTask: (input) => wrap(() => naTaak(highrise.addTask(needHighrise().info().name, input ?? {}))),
  highriseUpdateTask: (id, patch) => wrap(() => naTaak(highrise.updateTask(needHighrise().info().name, String(id), patch ?? {}))),
  highriseDeleteTask: (id) => wrap(() => highrise.deleteTask(needHighrise().info().name, String(id))),
  highriseCreateContact: (input) => wrap(() => highrise.createContact(needHighrise().info().name, input)),
  highriseUpdateContact: (id, patch) => wrap(() => highrise.updateContact(needHighrise().info().name, String(id), patch)),
  highriseDeleteContact: (id) => wrap(() => highrise.deleteContact(needHighrise().info().name, String(id))),
  homeOverview: () =>
    wrap(() => {
      // Niet need(): het scherm vraagt dit regelmatig, en dat mag de automatische vergrendeling niet uitstellen
      const s = session
      if (!s) throw new VaultError('Je bent niet (meer) ingelogd.')
      return highrise.home(s.info().name, s.canUseScript('highrise'), staffVan(s))
    }),
  homeNaam: (naam) =>
    wrap(() => {
      const s = need()
      bewaarTakenNaam(s.info().userId, String(naam ?? ''))
      taakMelderTick() // je taken horen nu bij deze naam
    }),
  mailTaak: (mailboxId, kop, assignee) =>
    wrap(() => {
      const s = needHighrise()
      const box = mailboxMetId(s, mailboxId)
      const k = kop ?? ({} as Record<string, unknown>)
      const m = { uid: Number(k.uid), van: String(k.van ?? ''), vanAdres: String(k.vanAdres ?? ''), onderwerp: String(k.onderwerp ?? ''), datum: String(k.datum ?? '') }
      if (!Number.isFinite(m.uid)) throw new Error('Onbekende mail.')
      const t = highrise.mailTaak(s.info().name, box.adres, m, String(assignee ?? ''))
      win?.webContents.send('icares:home')
      return naTaak(t)
    }),
  mailTaken: (mailboxId, koppen) =>
    wrap(() => {
      const s = needHighrise()
      const box = mailboxMetId(s, mailboxId)
      const lijst = (Array.isArray(koppen) ? koppen : []).slice(0, 500).map((k) => ({ uid: Number(k.uid), datum: String(k.datum ?? ''), onderwerp: String(k.onderwerp ?? '') }))
      return highrise.mailTaken(box.adres, lijst)
    }),
  todoAdd: (text, day) => wrap(() => highrise.todoAdd(need().info().name, String(text ?? ''), day ? String(day) : undefined)),
  todoUpdate: (id, patch) => wrap(() => highrise.todoUpdate(need().info().name, String(id), patch ?? {})),
  todoDelete: (id) => wrap(() => highrise.todoDelete(need().info().name, String(id))),
  highriseFiles: (id) =>
    wrap(async () => {
      const s = needHighrise()
      const { files, subjects } = highrise.filesFor(String(id))
      if (!subjects.length) return { files, highrise: 'ok' }
      const cfg = kiesHighriseSleutel(s.listEntries())
      if (!cfg) return { files, highrise: 'geen-sleutel' }
      try {
        const hr = await highriseFiles(new HighriseApi(cfg), subjects)
        return { files: [...files, ...hr].sort((a, b) => (b.written ?? '').localeCompare(a.written ?? '')), highrise: 'ok' }
      } catch (e) {
        return { files, highrise: e instanceof Error ? e.message : String(e) }
      }
    }),
  highriseOpenFile: (ref, name) =>
    wrap(async () => {
      const s = needHighrise()
      const r = String(ref ?? '')
      let file: string
      if (r.startsWith('crm:')) file = highrise.crmFilePath(r)
      else if (r.startsWith('hr:')) {
        const cfg = kiesHighriseSleutel(s.listEntries())
        if (!cfg) throw new Error(GEEN_HIGHRISE_SLEUTEL)
        const data = await new HighriseApi(cfg).download(r.slice(3))
        const dir = path.join(app.getPath('temp'), 'IcaresDashboard', 'highrise-bestanden')
        fs.mkdirSync(dir, { recursive: true })
        const kort = crypto.createHash('sha1').update(r).digest('hex').slice(0, 8)
        file = path.join(dir, `${kort} ${veiligeNaam(String(name ?? '') || 'bestand')}`)
        fs.writeFileSync(file, data)
      } else throw new Error('Onbekend bestand.')
      await openBestand(file)
    }),
  highriseBody: (contactId, activityId) =>
    wrap(() => {
      needHighrise()
      return highrise.body(String(contactId), String(activityId))
    }),

  getSettings: () => settingsView(),
  saveSettings: (s) =>
    wrap(() => {
      need()
      saveSettings(s)
      return settingsView()
    }),
  pickFolder: async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  }
}

db.onTunnelChange((s) => win?.webContents.send('icares:tunnel', s))

for (const [name, fn] of Object.entries(handlers)) {
  if (name === 'activity') {
    ipcMain.on(channel('activity'), () => touch())
    continue
  }
  ipcMain.handle(channel(name as keyof Api), (event, ...args: unknown[]) => {
    // Alleen ons eigen venster mag de kluis aanspreken
    if (!win || event.sender !== win.webContents) throw new Error('Onbekende afzender.')
    return (fn as (...a: unknown[]) => unknown)(...args)
  })
}

// ---------- venster ----------
function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 640,
    title: 'Icares Dashboard',
    backgroundColor: '#F6F5FF',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(here, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })
  // Geen nieuwe vensters of navigatie naar buiten; links gaan naar de browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(path.join(here, '../renderer/index.html'))
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
})

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  void app.whenReady().then(createWindow)
  app.on('will-quit', () => administratie.stopDemo())
  app.on('window-all-closed', async () => {
    administratie.stopDemo() // de demo-administratie stopt mee; de echte blijft draaien zoals altijd
    try {
      if (lastCopied && (await clipboard.readText()) === lastCopied) clipboard.clear()
    } finally {
      app.quit()
    }
  })
}
