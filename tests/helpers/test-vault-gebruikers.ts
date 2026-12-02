// Maakt een testkluis met een super admin plus gewone gebruikers met eigen onderdelen (rechten),
// voor end-to-end-tests die de echte kluis niet mogen raken.
//   npx tsx tests/helpers/test-vault-gebruikers.ts <bestand> <wachtwoord-super-admin> '[{"naam":"…","wachtwoord":"…","onderdelen":["organisaties"]}]'
import { createVault, openVault, writeVaultFile } from '../../src/main/vault/vault'

const [file, password, gebruikers] = process.argv.slice(2)
if (!file || !password || !gebruikers) throw new Error('Gebruik: test-vault-gebruikers.ts <bestand> <wachtwoord> <gebruikers-json>')

const kluis = createVault('Test medewerker', password, [{ name: 'Test', entries: [] }])
writeVaultFile(file, kluis)
const sessie = openVault(kluis, password, (f) => writeVaultFile(file, f))
for (const g of JSON.parse(gebruikers) as { naam: string; wachtwoord: string; onderdelen: string[] }[]) {
  sessie.createUser(g.naam, 'admin', g.wachtwoord, [], g.onderdelen)
}
