// Koppelen met Microsoft 365: inloggen in de eigen browser van de medewerker (PKCE, geen geheim),
// daarna stil verversen. Tokens blijven in het hoofdproces.
import fs from 'node:fs'
import path from 'node:path'
import { InteractionRequiredAuthError, PublicClientApplication, type AccountInfo } from '@azure/msal-node'
import { safeStorage, shell } from 'electron'
import { NOT_CONFIGURED_MESSAGE, RECONNECT_MESSAGE } from '../../shared/m365'
import { appDataDir } from '../paths'
import { createCachePlugin } from './cache'
import { GraphError, isTestMode } from './graph'

/** Alleen leesrechten. offline_access voegt MSAL zelf toe. */
export const SCOPES = ['User.Read', 'Files.Read.All', 'Sites.Read.All', 'User.Read.All']

export interface M365Config {
  clientId: string
  tenantId: string
}

function cachePath(): string {
  if (process.env.ICARES_M365_CACHE) return process.env.ICARES_M365_CACHE
  // Tests met een eigen instellingenbestand mogen de echte koppeling van deze pc niet lezen.
  if (process.env.ICARES_SETTINGS) return path.join(path.dirname(process.env.ICARES_SETTINGS), 'm365-cache.bin')
  return path.join(appDataDir(), 'm365-cache.bin')
}

const page = (title: string, text: string): string =>
  `<!doctype html><meta charset="utf-8"><title>Icares Dashboard</title>
<body style="font-family:Segoe UI,system-ui,sans-serif;background:#f6f5ff;color:#0d0e24;display:grid;place-items:center;height:100vh;margin:0">
<div style="background:#fff;border:1px solid #e4e2f3;border-radius:16px;padding:32px 40px;max-width:420px;text-align:center">
<div style="width:34px;height:34px;border-radius:50%;background:#ffb81c;margin:0 auto 14px"></div>
<h1 style="font-size:20px;margin:0 0 8px">${title}</h1><p style="color:#6b6d86;margin:0">${text}</p></div></body>`

let pca: PublicClientApplication | null = null
let pcaKey = ''
// Testmodus: geen echte Microsoft-login; alleen geldig met een Graph-nepserver op deze pc.
let testAccount: string | null = null

function client(cfg: M365Config): PublicClientApplication {
  if (!cfg.clientId || !cfg.tenantId) throw new GraphError(NOT_CONFIGURED_MESSAGE, 'other')
  const key = `${cfg.clientId}|${cfg.tenantId}`
  if (pca && pcaKey === key) return pca
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows kan de Microsoft-koppeling op deze pc niet veilig bewaren.')
  pca = new PublicClientApplication({
    auth: { clientId: cfg.clientId, authority: `https://login.microsoftonline.com/${cfg.tenantId}` },
    cache: {
      cachePlugin: createCachePlugin(cachePath(), {
        encrypt: (plain) => safeStorage.encryptString(plain),
        decrypt: (data) => safeStorage.decryptString(data)
      })
    }
  })
  pcaKey = key
  return pca
}

async function account(cfg: M365Config): Promise<AccountInfo | null> {
  const accounts = await client(cfg).getAllAccounts()
  return accounts[0] ?? null
}

export async function currentAccount(cfg: M365Config): Promise<string | null> {
  if (isTestMode()) return testAccount
  if (!cfg.clientId || !cfg.tenantId) return null
  return (await account(cfg))?.username ?? null
}

/** Stabiele sleutel per Microsoft-account, voor de favorieten. */
export async function accountKey(cfg: M365Config): Promise<string> {
  if (isTestMode()) return testAccount ?? 'test'
  return (await account(cfg))?.homeAccountId ?? 'onbekend'
}

export async function connect(cfg: M365Config): Promise<string> {
  if (isTestMode()) {
    testAccount = 'medewerker@icares.test'
    return testAccount
  }
  const result = await client(cfg).acquireTokenInteractive({
    scopes: SCOPES,
    // Altijd laten kiezen: de browser kan met een ander account (bijv. een beheerdersaccount) ingelogd zijn.
    prompt: 'select_account',
    openBrowser: async (url) => {
      if (!url.startsWith('https://login.microsoftonline.com/')) throw new Error('Onverwacht inlogadres.')
      await shell.openExternal(url)
    },
    successTemplate: page('Gekoppeld met Microsoft 365', 'Je kunt dit venster sluiten en teruggaan naar het Icares Dashboard.'),
    errorTemplate: page('Koppelen is niet gelukt', 'Ga terug naar het Icares Dashboard en probeer het opnieuw.')
  })
  return result.account?.username ?? ''
}

export async function token(cfg: M365Config): Promise<string> {
  if (isTestMode()) {
    if (!testAccount) throw new GraphError(RECONNECT_MESSAGE, 'reconnect')
    return 'test-token'
  }
  const acc = await account(cfg)
  if (!acc) throw new GraphError(RECONNECT_MESSAGE, 'reconnect')
  try {
    return (await client(cfg).acquireTokenSilent({ account: acc, scopes: SCOPES })).accessToken
  } catch (e) {
    if (e instanceof InteractionRequiredAuthError) throw new GraphError(RECONNECT_MESSAGE, 'reconnect')
    throw e
  }
}

export async function disconnect(cfg: M365Config): Promise<void> {
  testAccount = null
  if (cfg.clientId && cfg.tenantId && !isTestMode()) {
    const c = client(cfg)
    for (const a of await c.getAllAccounts()) await c.getTokenCache().removeAccount(a)
  }
  fs.rmSync(cachePath(), { force: true })
}

/** Na het wijzigen van client-ID of tenant-ID: oude koppeling vergeten. */
export function resetClient(): void {
  pca = null
  pcaKey = ''
}
