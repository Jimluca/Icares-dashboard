// Documenten en Wie is wie uit Microsoft 365: gegevens die hoofdproces en schermen allebei kennen.

/** Een SharePoint-documentenbibliotheek die het dashboard doorzoekt, zoals "MT". */
export interface Library {
  /** Drive-id in Microsoft Graph */
  id: string
  /** Weergavenaam, zoals "Company" */
  name: string
  /** Webadres van de site, zoals https://icaresbv.sharepoint.com/sites/MT */
  siteUrl: string
  /** Webadres van de bibliotheek zelf */
  webUrl: string
  /** Mapnaam onder %USERPROFILE%\Icares B.V, zoals "MT - Documents" */
  localFolder: string
}

export type FileKind = 'word' | 'excel' | 'powerpoint' | 'pdf' | 'image' | 'folder' | 'other'

/** De filters op type die in het scherm te kiezen zijn. */
export const TYPE_FILTERS: { kind: FileKind; label: string }[] = [
  { kind: 'word', label: 'Word' },
  { kind: 'excel', label: 'Excel' },
  { kind: 'powerpoint', label: 'PowerPoint' },
  { kind: 'pdf', label: 'PDF' }
]

/** Een stukje tekst uit een zoekresultaat; `hit` is het gevonden zoekwoord. */
export interface SnippetPart {
  text: string
  hit: boolean
}

/** Verwijzing naar een bestand of map: genoeg om het in het hoofdproces opnieuw op te halen. */
export interface DocRef {
  driveId: string
  itemId: string
}

export interface DocItem extends DocRef {
  name: string
  kind: FileKind
  isFolder: boolean
  /** Naam van de bibliotheek, zoals "MT" */
  library: string
  /** Leesbare plek, zoals "MT › Notulen" */
  location: string
  webUrl: string
  modified: string | null
  modifiedBy: string | null
  snippet?: SnippetPart[]
}

export interface DocSearchQuery {
  text: string
  /** Drive-id's; leeg = alle bibliotheken */
  libraries: string[]
  /** Leeg = alle typen */
  kinds: FileKind[]
}

export interface DocFolder {
  items: DocItem[]
  /** Kruimelpad: de bibliotheek (itemId null) en daarna de mappen */
  trail: { itemId: string | null; name: string }[]
}

export interface M365Status {
  /** Client-ID en tenant-ID zijn ingevuld */
  configured: boolean
  connected: boolean
  account?: string
  clientId: string
  tenantId: string
}

export interface Colleague {
  id: string
  name: string
  jobTitle: string
  department: string
  mail: string
  phone: string
}

export type ContactWay = 'mail' | 'call' | 'chat'

/**
 * De app-registratie "Icares Dashboard" in Microsoft Entra (tenant Icares B.V.), ingesteld door de systeembeheerder.
 * Geen geheimen: zo hoeven medewerkers alleen op "Koppelen" te klikken. Op Deze pc kan de beheerder ze overschrijven.
 */
export const ICARES_M365 = { clientId: '32e7d4d1-9397-430b-a0aa-f6b05a2978b9', tenantId: '33d45383-ec09-45a7-8752-8b0bf9cd7719' } as const

/** De melding als de koppeling verlopen of ingetrokken is; het scherm toont dan de koppelknop. */
export const RECONNECT_MESSAGE = 'Je koppeling met Microsoft 365 is verlopen. Koppel opnieuw.'
export const NOT_CONFIGURED_MESSAGE = 'Microsoft 365 is nog niet ingesteld. De beheerder vult de koppeling in bij Deze pc.'
export const OFFLINE_MESSAGE = 'Geen verbinding met Microsoft 365. Controleer je internetverbinding.'
