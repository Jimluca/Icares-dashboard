// Maakt een lege testkluis met één super admin, voor end-to-end-tests die de echte kluis niet mogen raken.
//   npx tsx tests/helpers/test-vault.ts <bestand> <wachtwoord> [vermeldingen als JSON: [{"title":"…","password":"…"}]]
import { randomUUID } from 'node:crypto'
import { createVault, writeVaultFile } from '../../src/main/vault/vault'

const [file, password, extra] = process.argv.slice(2)
if (!file || !password) throw new Error('Gebruik: test-vault.ts <bestand> <wachtwoord> [vermeldingen-json]')
const vermeldingen = (extra ? (JSON.parse(extra) as { title: string; password: string }[]) : []).map((v) => ({
  id: randomUUID(),
  title: v.title,
  kind: 'login' as const,
  urls: [],
  password: v.password,
  updatedAt: new Date().toISOString()
}))
writeVaultFile(file, createVault('Test medewerker', password, [{ name: 'Test', entries: vermeldingen }]))
