// Instellingen per pc (geen geheimen).
import fs from 'node:fs'
import path from 'node:path'
import { ICARES_M365, type DocItem, type Library } from '../shared/m365'
import { defaultSalesRoot, defaultScriptsRoot, settingsPath } from './paths'
import { defaultAdminRoot } from './administratie'

/** De koppeling met Microsoft 365. Client-ID en tenant-ID zijn geen geheimen. */
export interface M365Settings {
  clientId: string
  tenantId: string
  /** Gevonden SharePoint-bibliotheken (Company, MT, Personeel, eventueel meer) */
  libraries: Library[]
  /** Favorieten per Microsoft-account (heet hier nog "pinned") */
  pinned: Record<string, DocItem[]>
}

export interface Settings {
  scriptsRoot: string
  adminRoot: string
  /** "01 Marketing - Sales - Klanten": prijzen, offertesjablonen en klantmappen. */
  salesRoot: string
  tunnel: {
    host: string
    user: string
    localPort: number
    remotePort: number
    database: string
  }
  /** Vingerafdrukken van servers die we eerder vertrouwd hebben (host -> sha256). */
  knownHosts: Record<string, string>
  m365: M365Settings
}

export function defaultSettings(): Settings {
  return {
    scriptsRoot: defaultScriptsRoot(),
    adminRoot: defaultAdminRoot(),
    salesRoot: defaultSalesRoot(),
    tunnel: {
      host: 'platform.icares.com',
      user: 'icaresdba',
      localPort: 10000,
      remotePort: 3306,
      database: 'icares'
    },
    knownHosts: {},
    m365: { clientId: ICARES_M365.clientId, tenantId: ICARES_M365.tenantId, libraries: [], pinned: {} }
  }
}

export function loadSettings(): Settings {
  const d = defaultSettings()
  try {
    const s = JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) as Partial<Settings>
    return {
      ...d,
      ...s,
      tunnel: { ...d.tunnel, ...(s.tunnel ?? {}) },
      knownHosts: { ...(s.knownHosts ?? {}) },
      m365: {
        ...d.m365,
        ...(s.m365 ?? {}),
        // Leeg opgeslagen (versie 0.4.0) = de standaard-ID's van Icares
        clientId: s.m365?.clientId || d.m365.clientId,
        tenantId: s.m365?.tenantId || d.m365.tenantId,
        libraries: s.m365?.libraries ?? [],
        pinned: s.m365?.pinned ?? {}
      }
    }
  } catch {
    return d
  }
}

function writeSettings(s: Settings): void {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true })
  fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 2), 'utf8')
}

/** Slaat de gewone instellingen op. Het Microsoft 365-blok blijft zoals het was; dat wijzigt alleen via updateM365. */
export function saveSettings(s: Omit<Settings, 'knownHosts' | 'm365'> & { knownHosts?: Record<string, string> }): Settings {
  const current = loadSettings()
  const clean: Settings = {
    scriptsRoot: String(s.scriptsRoot).trim(),
    adminRoot: String(s.adminRoot ?? defaultAdminRoot()).trim(),
    salesRoot: String(s.salesRoot || defaultSalesRoot()).trim(),
    tunnel: {
      host: String(s.tunnel.host).trim(),
      user: String(s.tunnel.user).trim(),
      localPort: Number(s.tunnel.localPort) || 10000,
      remotePort: Number(s.tunnel.remotePort) || 3306,
      database: String(s.tunnel.database ?? 'icares').trim() || 'icares'
    },
    knownHosts: s.knownHosts ?? current.knownHosts,
    m365: current.m365
  }
  if (!/^[A-Za-z0-9.-]+$/.test(clean.tunnel.host) || !/^[A-Za-z0-9._-]+$/.test(clean.tunnel.user) || !/^[A-Za-z0-9_]+$/.test(clean.tunnel.database)) {
    throw new Error('Ongeldige servernaam of gebruikersnaam voor de tunnel.')
  }
  writeSettings(clean)
  return clean
}

/** Wijzigt alleen het Microsoft 365-blok. */
export function updateM365(change: (m: M365Settings) => M365Settings): M365Settings {
  const all = loadSettings()
  const next = change(all.m365)
  writeSettings({ ...all, m365: next })
  return next
}
