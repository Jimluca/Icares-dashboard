// Maakt een lege testkluis met één super admin, voor end-to-end-tests die de echte kluis niet mogen raken.
//   npx tsx tests/helpers/test-vault.ts <bestand> <wachtwoord>
import { createVault, writeVaultFile } from '../../src/main/vault/vault'

const [file, password] = process.argv.slice(2)
if (!file || !password) throw new Error('Gebruik: test-vault.ts <bestand> <wachtwoord>')
writeVaultFile(file, createVault('Test medewerker', password, [{ name: 'Test', entries: [] }]))
