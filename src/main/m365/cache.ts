// De Microsoft-tokencache, versleuteld op schijf. Het versleutelen doet Windows (Electron safeStorage);
// in tests geven we een eigen versleuteling mee.
import fs from 'node:fs'
import path from 'node:path'
import type { ICachePlugin } from '@azure/msal-node'

export interface CacheCrypto {
  encrypt(plain: string): Buffer
  decrypt(data: Buffer): string
}

export function createCachePlugin(file: string, crypto: CacheCrypto): ICachePlugin {
  return {
    async beforeCacheAccess(ctx) {
      if (!fs.existsSync(file)) return
      try {
        ctx.tokenCache.deserialize(crypto.decrypt(fs.readFileSync(file)))
      } catch {
        // Onleesbaar (bijv. van een andere Windows-gebruiker): weggooien, dan koppelt de medewerker opnieuw.
        fs.rmSync(file, { force: true })
      }
    },
    async afterCacheAccess(ctx) {
      if (!ctx.cacheHasChanged) return
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const tmp = `${file}.tmp`
      fs.writeFileSync(tmp, crypto.encrypt(ctx.tokenCache.serialize()))
      fs.renameSync(tmp, file)
    }
  }
}
