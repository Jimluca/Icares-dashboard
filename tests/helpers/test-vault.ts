// Maakt een lege testkluis met één super admin, voor end-to-end-tests die de echte kluis niet mogen raken.
//   npx tsx tests/helpers/test-vault.ts <bestand> <wachtwoord> [vermeldingen als JSON: [{"title":"…","password":"…","username":"…"}]]
import { randomUUID } from 'node:crypto'
import { createVault, writeVaultFile } from '../../src/main/vault/vault'

const [file, password, extra] = process.argv.slice(2)
if (!file || !password) throw new Error('Gebruik: test-vault.ts <bestand> <wachtwoord> [vermeldingen-json]')
const vermeldingen = (extra ? (JSON.parse(extra) as { title: string; password: string; username?: string; urls?: string[] }[]) : []).map((v) => ({
  id: randomUUID(),
  title: v.title,
  kind: 'login' as const,
  urls: v.urls ?? [],
  ...(v.username ? { username: v.username } : {}),
  password: v.password,
  updatedAt: new Date().toISOString()
}))
// Naam van de gebruiker (standaard "Test medewerker"; met TEST_VAULT_NAAM bijv. "Jim Tester" voor het homescreen)
writeVaultFile(file, createVault(process.env.TEST_VAULT_NAAM || 'Test medewerker', password, [{ name: 'Test', entries: vermeldingen }]))
