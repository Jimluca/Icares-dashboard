// Het contract tussen schermen (renderer) en hoofdproces.
import type { IpiConfig, IpiPreview, IpiSendOptions, IpiSendResult, MarkPaidResult, OpenInvoice } from './ipi'
import type { DeleteOutcome, OrgPerson, OrgSearchHit } from './people'
import type { FontysPlan, FontysResult, FontysSettings } from './fontys'
import type { ScriptDef } from './scripts'
import type { Colleague, ContactWay, DocItem, DocRef, DocSearchQuery, Library, M365Status } from './m365'
import type { InboxView, MailBijlage, Mailbox, MailboxenView, MailConcept, MailInhoud, MailStatus, MailUitkomst } from './mail'
import type { Prijstabel } from './prijzen/types'
import type { DocumentOpdracht, DocumentResultaat } from './prijzen/document'
import type { Debiteur } from './wefact'
import type { HrActivity, HrContact, HrContactInput, HrContactPatch, HrDetail, HrFeed, HrFiles, HrHome, HrListItem, HrMailTaak, HrProgress, HrQuery, HrSearchResult, HrStatus, HrTask, HrTaskInput, HrTaskPatch, HrTodo } from './highrise'
import type {
  Entry,
  EntryInput,
  EntrySummary,
  Group,
  Result,
  Role,
  SessionInfo,
  TotpCode,
  UserSummary
} from './types'

export interface RequirementStatus {
  id: string
  label: string
  help: string
  ok: boolean
  detail: string
  canInstall?: boolean
}

export interface ScriptView extends ScriptDef {
  allRequires: string[]
  exists: boolean
  fullPath: string
  /** Ingebouwde kopie gebruikt omdat de SharePoint-map ontbreekt. */
  bundled?: boolean
}

export interface SettingsView {
  scriptsRoot: string
  scriptsRootExists: boolean
  adminRoot: string
  salesRoot: string
  salesRootExists: boolean
  tunnel: { host: string; user: string; localPort: number; remotePort: number; database: string }
}

/** De prijstabel zoals het dashboard hem gebruikt (ingebouwd, of samengevoegd met het gedeelde bestand). */
export interface PrijzenView {
  tabel: Prijstabel
  /** Versie van het gedeelde bestand; nodig bij opslaan om gelijktijdige wijzigingen te herkennen. */
  versie: string
  bron: 'ingebouwd' | 'gedeeld'
  bestand: string
  waarschuwing?: string
}

export interface AdminAppStatus {
  url: string
  root: string
  mode: 'echt' | 'demo' | 'geen'
  folderExists: boolean
  installed: boolean
  running: boolean
  /** Tijdstip van de momentopname die de app toont. */
  snapshot: string
  /** Wanneer de WeFact-gegevens van de demo zijn vastgelegd. */
  recorded: string
  /** De echte administratie staat op deze pc, dus een demopakket maken kan. */
  canMakeDemo: boolean
}

export interface TunnelState {
  open: boolean
  connecting: boolean
  localPort?: number
  localListening: boolean
  error?: string
  since?: string
}

export interface QueryResult {
  columns: string[]
  rows: (string | number | null)[][]
  truncated: boolean
  ms: number
}

export interface LinkResult {
  url: string
  status: string
  finalUrl: string
  redirects: string
  error: string
  ok: boolean
}

export interface Institution {
  id: number
  name: string
}

export interface DbConfigView {
  tunnelEntryId: string | null
  dbEntryId: string | null
  candidates: { id: string; title: string; hasPrivateKey: boolean; groupName: string }[]
  /** Waarom de koppeling (nog) niet werkt; leeg als alles klaarstaat. */
  problems: string[]
}

export type CopyField = 'username' | 'password' | 'totp' | 'notes' | 'extra'

export interface EditableEntry extends Omit<Entry, 'totp'> {
  totpUri: string
}

export interface Api {
  // inloggen
  login(password: string): Promise<Result<SessionInfo>>
  logout(): Promise<void>
  session(): Promise<SessionInfo | null>
  vaultExists(): Promise<boolean>
  importVault(): Promise<Result<boolean>>
  exportVault(): Promise<Result<string | null>>
  changeOwnPassword(current: string, next: string): Promise<Result>
  activity(): void
  onLocked(cb: () => void): () => void
  /** Na elke controle van support@: teller ongelezen en eventuele nieuwe mails. */
  onMailStatus(cb: (s: MailStatus) => void): () => void
  /** Klik op een Windows-melding: open deze mail (of alleen de inbox) op de pagina Mail. */
  onMailOpenen(cb: (o: { mailboxId: string; uid?: number }) => void): () => void

  // kluis
  listEntries(): Promise<Result<EntrySummary[]>>
  reveal(id: string): Promise<Result<string>>
  copy(id: string, field: CopyField): Promise<Result<number>> // seconden tot klembord leeg
  totpCodes(): Promise<Result<TotpCode[]>>
  openUrl(url: string): Promise<Result>

  // beheer (super admin)
  getEntry(id: string): Promise<Result<EditableEntry>>
  saveEntry(id: string | null, input: EntryInput): Promise<Result<EntrySummary>>
  deleteEntry(id: string): Promise<Result>
  addGroup(name: string): Promise<Result<Group>>
  renameGroup(id: string, name: string): Promise<Result>
  deleteGroup(id: string): Promise<Result>
  allGroups(): Promise<Result<Group[]>>
  listUsers(): Promise<Result<UserSummary[]>>
  createUser(name: string, role: Role, password: string, groupIds: string[], scriptIds: string[]): Promise<Result<UserSummary>>
  setAccess(userId: string, groupIds: string[], scriptIds: string[]): Promise<Result>
  resetPassword(userId: string, password: string): Promise<Result>
  deleteUser(userId: string): Promise<Result>
  generatePassword(): Promise<string>
  totpFromImage(): Promise<Result<{ label: string; issuer: string; uri: string }[] | null>>

  // scripts
  listScripts(): Promise<Result<ScriptView[]>>
  allScripts(): Promise<Result<ScriptDef[]>>
  runScript(id: string, args: Record<string, string>): Promise<Result>
  openScriptFolder(id: string): Promise<Result>
  openScriptFile(id: string): Promise<Result>
  editScript(id: string): Promise<Result>
  copySql(id: string): Promise<Result<number>>
  openDoc(id: string, index: number): Promise<Result>
  pickFile(scriptId: string, argId: string, save: boolean): Promise<Result<string | null>>

  // database en tunnel
  tunnelState(): Promise<TunnelState>
  tunnelOpen(): Promise<Result>
  tunnelClose(): Promise<void>
  onTunnel(cb: (s: TunnelState) => void): () => void
  runSql(scriptId: string): Promise<Result<QueryResult>>
  exportResult(name: string, result: QueryResult, format: 'xlsx' | 'tsv'): Promise<Result<string | null>>
  copyResult(result: QueryResult): Promise<Result>
  openPath(path: string): Promise<Result>
  dbConfig(): Promise<Result<DbConfigView>>
  setDbConfig(tunnelEntryId: string | null, dbEntryId: string | null): Promise<Result>
  importSshKey(entryId: string): Promise<Result<boolean>>
  testDb(): Promise<Result<string>>

  // IPI-facturatie
  ipiPreview(): Promise<Result<IpiPreview>>
  ipiSamplePdf(orgId: number): Promise<Result>
  ipiSend(opts: IpiSendOptions): Promise<Result<IpiSendResult>>
  ipiResend(runId: string): Promise<Result>
  ipiOpenFile(file: string): Promise<Result>
  ipiConfig(): Promise<Result<IpiConfig>>
  ipiSetConfig(cfg: Partial<IpiConfig>): Promise<Result<IpiConfig>>
  onIpiLog(cb: (line: string) => void): () => void
  ipiOpenInvoices(): Promise<Result<OpenInvoice[]>>
  ipiMarkPaid(userIds: number[]): Promise<Result<MarkPaidResult>>

  // personen verwijderen
  peopleSearchOrgs(q: string): Promise<Result<OrgSearchHit[]>>
  peopleList(orgId: number): Promise<Result<OrgPerson[]>>
  peopleDryRun(userId: number): Promise<Result<string>>
  peopleDelete(orgId: number, userId: number): Promise<Result<DeleteOutcome>>
  peopleStatusOptions(): Promise<Result<string[]>>
  peopleSetStatus(orgId: number, userId: number, status: string): Promise<Result<string>>
  peopleSetEmail(orgId: number, userId: number, email: string): Promise<Result<string>>
  openAuditLog(): Promise<Result>

  // Fontys-studenten
  fontysPickExcel(): Promise<Result<string | null>>
  fontysPlan(file: string, settings: FontysSettings): Promise<Result<FontysPlan>>
  fontysApply(): Promise<Result<FontysResult>>
  fontysSaveSql(): Promise<Result<string | null>>

  // linkchecker
  linkInstitutions(): Promise<Result<Institution[]>>
  linkUrlsFromDb(institutionId: number): Promise<Result<QueryResult>>
  linkUrlsFromFile(): Promise<Result<{ file: string; urls: string[] } | null>>
  linkCheck(urls: string[]): Promise<Result<LinkResult[]>>
  linkCancel(): Promise<void>
  onLinkProgress(cb: (done: number, total: number) => void): () => void

  // administratie
  adminStatus(): Promise<Result<AdminAppStatus>>
  adminStart(): Promise<Result<AdminAppStatus>>
  adminInstall(): Promise<Result>
  adminMakeDemo(): Promise<Result<string | null>>
  adminOpenDemo(): Promise<Result<boolean>>
  adminRemoveDemo(): Promise<Result>
  onAdminProgress(cb: (line: string) => void): () => void

  // microsoft 365: koppeling en bibliotheken
  m365Status(): Promise<Result<M365Status>>
  m365Configure(clientId: string, tenantId: string): Promise<Result<M365Status>>
  m365Connect(): Promise<Result<M365Status>>
  m365Disconnect(): Promise<Result<M365Status>>
  m365Libraries(): Promise<Result<Library[]>>
  m365AddLibrary(siteName: string): Promise<Result<Library[]>>
  m365RemoveLibrary(driveId: string): Promise<Result<Library[]>>

  // documenten
  docsLibraries(): Promise<Result<Library[]>>
  docsSearch(query: DocSearchQuery): Promise<Result<DocItem[]>>
  docsList(driveId: string, itemId: string | null): Promise<Result<DocItem[]>>
  docsRecent(): Promise<Result<DocItem[]>>
  docsChanged(): Promise<Result<DocItem[]>>
  docsPinned(): Promise<Result<DocItem[]>>
  docsPin(ref: DocRef): Promise<Result<DocItem[]>>
  docsUnpin(ref: DocRef): Promise<Result<DocItem[]>>
  docsOpen(ref: DocRef): Promise<Result<'lokaal' | 'browser'>>
  docsOpenFolder(ref: DocRef): Promise<Result<'lokaal' | 'browser'>>

  // wie is wie
  colleaguesList(): Promise<Result<Colleague[]>>
  colleaguePhoto(id: string): Promise<Result<string | null>>
  colleagueContact(id: string, way: ContactWay): Promise<Result>

  // mail (Combell: support@ uit de kluis en zelf gekoppelde adressen)
  /** De mailboxen van deze gebruiker, plus laatst gekozen mailbox en handtekeningen op deze pc. */
  mailboxen(): Promise<Result<MailboxenView>>
  /** Eigen adres koppelen (de +): eerst inloggen testen, dan het wachtwoord versleuteld voor deze gebruiker bewaren. */
  mailKoppelen(adres: string, wachtwoord: string): Promise<Result<Mailbox>>
  mailOntkoppelen(adres: string): Promise<Result>
  mailHandtekening(adres: string, tekst: string): Promise<Result>
  /** Bestandskiezer van Windows; alleen zo gekozen bestanden (of bestanden in de sales-map) mogen als bijlage mee. */
  mailBijlageKiezen(): Promise<Result<MailBijlage[]>>
  mailVersturen(concept: MailConcept): Promise<Result<MailUitkomst>>
  /** Inbox van een mailbox: de nieuwste 50 mails na de eerste `overslaan`. */
  mailInbox(mailboxId: string, overslaan?: number): Promise<Result<InboxView>>
  /** Een mail openen (wordt als gelezen gemarkeerd). */
  mailLezen(mailboxId: string, uid: number): Promise<Result<MailInhoud>>
  /** Een bijlage opslaan via "Opslaan als"; null als de gebruiker annuleert. */
  mailBijlageOpslaan(mailboxId: string, uid: number, deel: string): Promise<Result<string | null>>
  /** De bijlagen van een mail klaarzetten om door te sturen. */
  mailBijlagenDoorsturen(mailboxId: string, uid: number): Promise<Result<MailBijlage[]>>
  /** Meldingen bij nieuwe mail op support@: zonder argument opvragen, met argument aan- of uitzetten. */
  mailMeldingen(aan?: boolean): Promise<Result<boolean>>

  // offertes en licenties: prijzen
  prijzenLaden(): Promise<Result<PrijzenView>>
  prijzenOpslaan(tabel: Prijstabel, versie: string): Promise<Result<PrijzenView>>
  // offertes en licenties: klant en documenten
  /** Super admin: in welke wachtwoordgroep staat de WeFact-sleutel (voor de waarschuwing bij rechten). */
  wefactSleutelGroep(): Promise<Result<{ groepId: string; groepNaam: string; titel: string } | null>>
  wefactDebiteuren(tekst: string): Promise<Result<Debiteur[]>>
  wefactDebiteur(id: number): Promise<Result<Debiteur>>
  documentMaken(opdracht: DocumentOpdracht): Promise<Result<DocumentResultaat>>
  documentOpenen(pad: string, hoe: 'bestand' | 'map'): Promise<Result>

  // highrise
  /** Zoekt (zo nodig) de export in de SharePoint-map en zet hem klaar; rescan = nu opnieuw zoeken */
  highriseStatus(rescan?: boolean): Promise<Result<HrStatus>>
  highriseSearch(q: HrQuery): Promise<Result<HrSearchResult>>
  highriseDetail(id: string): Promise<Result<HrDetail>>
  highriseBody(contactId: string, activityId: string): Promise<Result<string>>
  /** Laatste activiteit van iedereen, nieuwste eerst */
  highriseFeed(offset: number, limit: number): Promise<Result<HrFeed>>
  /** Recent bekeken door deze gebruiker (het laatst bekeken bovenaan) */
  highriseRecent(): Promise<Result<HrListItem[]>>
  highriseTasks(): Promise<Result<HrTask[]>>
  highriseAddNote(contactId: string, body: string): Promise<Result<HrActivity>>
  highriseDeleteNote(id: string): Promise<Result<void>>
  highriseAddTask(input: HrTaskInput): Promise<Result<HrTask>>
  highriseUpdateTask(id: string, patch: HrTaskPatch): Promise<Result<HrTask>>
  highriseDeleteTask(id: string): Promise<Result<void>>
  /** CRM Icares: nieuw contact of nieuwe organisatie (eventueel meteen met een nieuwe organisatie erbij) */
  highriseCreateContact(input: HrContactInput): Promise<Result<HrListItem>>
  /** Contactgegevens, naam, functie, organisatie, tags of achtergrond aanpassen (ook van contacten uit Highrise) */
  highriseUpdateContact(id: string, patch: HrContactPatch): Promise<Result<HrContact>>
  /** Alleen wat in CRM Icares gemaakt is */
  highriseDeleteContact(id: string): Promise<Result<void>>
  /** Bestanden bij een contact (bij een organisatie ook die van haar personen): bijlagen van verstuurde mails en uit Highrise */
  highriseFiles(id: string): Promise<Result<HrFiles>>
  /** Een bestand openen ("crm:…" uit de SharePoint-map, "hr:…" downloaden uit Highrise) */
  highriseOpenFile(ref: string, name: string): Promise<Result>
  onHighriseProgress(cb: (p: HrProgress) => void): () => void
  /** Nu bijwerken via de Highrise-API (gebeurt ook vanzelf elke paar minuten); geeft de nieuwe status */
  highriseSyncNow(): Promise<Result<HrStatus>>
  /** Er kwam iets binnen via de Highrise-API (of het bijwerken begon/stopte) */
  onHighriseUpdated(cb: (changed: boolean) => void): () => void

  // homescreen
  /** Welkom, jouw taken, de support-mail en je to-do-lijst (telt niet als activiteit: het scherm vraagt dit regelmatig) */
  homeOverview(): Promise<Result<HrHome>>
  /** Een punt op je to-do-lijst, voor een dag (YYYY-MM-DD; standaard vandaag) */
  todoAdd(text: string, day?: string): Promise<Result<HrTodo>>
  /** Wie je bent in de takenlijst (als dat niet uit je naam blijkt); '' = weer uit je naam afleiden */
  homeNaam(naam: string): Promise<Result<void>>
  /** "Toewijzen aan" bij een mail: de taak bij die mail maken en aan iemand geven ('' = nog niemand) */
  mailTaak(mailboxId: string, kop: { uid: number; van: string; vanAdres: string; onderwerp: string; datum: string }, assignee: string): Promise<Result<HrTask>>
  /** Hoe ver de mails in de lijst zijn (alleen mails met een taak) */
  mailTaken(mailboxId: string, koppen: { uid: number; datum: string; onderwerp: string }[]): Promise<Result<Record<number, HrMailTaak>>>
  /** Melding: er is een nieuwe taak voor jou */
  onTaakMelding(cb: (m: { titel: string; tekst: string }) => void): () => void
  /** Op een melding geklikt: naar Home */
  onNaarHome(cb: () => void): () => void
  todoUpdate(id: string, patch: { done?: boolean; text?: string }): Promise<Result<void>>
  todoDelete(id: string): Promise<Result<void>>
  /** Er is een taak bijgekomen (bijv. uit de support-mail) */
  onHome(cb: () => void): () => void

  // pc
  checkRequirements(ids?: string[]): Promise<RequirementStatus[]>
  installRequirement(id: string): Promise<Result>
  getSettings(): Promise<SettingsView>
  saveSettings(s: SettingsView): Promise<Result<SettingsView>>
  pickFolder(): Promise<string | null>
}

/** Namen van de IPC-kanalen: 'icares:<methode>'. */
export const channel = (name: keyof Api): string => `icares:${name}`
