// End-to-end: Offertes & licenties (rekenhulp en prijsbeheer).
//   npm run e2e:offertes
// Raakt de echte kluis, instellingen, SharePoint en WeFact niet: alles staat in een tijdelijke map.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from 'playwright'

const root = path.resolve(import.meta.dirname, '..')
const PASSWORD = 'test-wachtwoord-e2e-123'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'offertes-'))
const shots = path.join(root, 'test-output')
fs.mkdirSync(shots, { recursive: true })

// Testkluis, en een nep-SharePoint-map "01 Marketing - Sales - Klanten"
execFileSync(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(root, 'tests', 'helpers', 'test-vault.ts'), path.join(tmp, 'vault.json'), PASSWORD], { stdio: 'inherit' })
const sales = path.join(tmp, 'sales')
fs.mkdirSync(path.join(sales, '02 Prijslijsten'), { recursive: true })
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ salesRoot: sales }))

const app = await electron.launch({
  args: [path.join(root, 'out', 'main', 'index.js')],
  env: {
    ...process.env,
    ICARES_VAULT: path.join(tmp, 'vault.json'),
    ICARES_SETTINGS: path.join(tmp, 'settings.json'),
    ICARES_USERDATA: path.join(tmp, 'userdata')
  }
})
const page = await app.firstWindow()
await page.setViewportSize({ width: 1280, height: 900 })
let fails = 0
const ok = (n, c, x = '') => {
  if (!c) fails++
  console.log(`${c ? 'OK  ' : 'FOUT'} ${n}${x ? ` (${x})` : ''}`)
}
const main = page.locator('main')
const totaal = async () => (await main.locator('.offerte-totaal .strong').innerText()).replace(/\s+/g, ' ')
// Keuzelijst via de tekst van het label (de toegankelijke naam bevat ook de gekozen waarde)
const kies = (label, waarde) => main.locator('label.field').filter({ has: page.locator(`span:text-is("${label}")`) }).locator('select').selectOption(waarde)

try {
  await page.getByLabel('Wachtwoord', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Inloggen' }).click()
  await page.getByRole('heading', { name: 'Documenten' }).waitFor()

  // Menu
  ok('zijbalk heeft geen "Prijslijsten (binnenkort)" meer', !(await page.locator('nav').innerText()).includes('Binnenkort'))
  await page.locator('nav').getByRole('button', { name: 'Offertes & licenties' }).click()
  await main.getByRole('heading', { name: 'Offertes & licenties' }).waitFor()
  ok('bron: ingebouwde prijzen', (await main.innerText()).includes('Prijzen: ingebouwde prijslijsten'))

  // IP Standaard 2026, Basis met 5 instrumenten en Skills Match
  await kies('Jaar', '2026')
  await kies('Product', 'ip-standaard')
  for (const i of ['CUBE8', 'CAPAZ-Studie', 'Loopbaanwaarden', 'Enneagram', 'OASE-Z']) await main.getByLabel(i, { exact: true }).check()
  await main.getByLabel('Skills Match (Skillstest, Skillswiper en Skillsdashboard)').check()
  const t1 = await totaal()
  ok('IP Standaard Basis + 2 extra + Skills Match = € 2.930 excl. → € 3.545,30 incl.', t1.includes('€ 3.545,30'), t1)
  await page.screenshot({ path: path.join(shots, 'offertes-ip-standaard.png') })

  // Te veel extra's: tip voor Groot pakket
  for (const i of ['Beroepsaspecten', 'CAPAZ-Werk', 'Functionele Beperkingen Lijst', 'TaCo’s']) await main.getByLabel(i, { exact: true }).check()
  for (const m of ['Beroepenfilter', 'Functionele Beperkingen Filter', 'Rapportage']) await main.getByLabel(new RegExp(`^${m}`)).check()
  ok('tip: Groot of Compleet is goedkoper', /pakket is € [\d.,]+ goedkoper/.test(await main.innerText()))

  // Quest met IPO-combinatie
  await kies('Product', 'quest')
  await main.getByLabel('Aantal leerlingen').fill('150')
  await main.getByLabel(/Gecombineerd met Icares Professional Onderwijs/).check()
  await main.getByRole('button', { name: 'Compleet (ook Skills Match)' }).click()
  const quest = await main.locator('.offerte-overzicht').innerText()
  ok('Quest 150 leerlingen + IPO Compleet met 10% korting', quest.includes('10% korting') && quest.includes('€ 3.135,00'), quest.replace(/\s+/g, ' ').slice(0, 300))
  await page.screenshot({ path: path.join(shots, 'offertes-quest-ipo.png') })

  // Study HBO 100 opleidingen
  await kies('Product', 'study')
  await main.getByRole('button', { name: 'HBO', exact: true }).click()
  await main.getByLabel(/Gekoppelde opleidingen/).fill('100')
  ok('Study HBO 100 = € 3.805,90 (vrijgesteld)', (await totaal()).includes('€ 3.805,90'))

  // Jaar zonder prijs
  await kies('Jaar', '2027')
  await kies('Product', 'quest')
  ok('Quest 2027: nog geen prijs', (await main.innerText()).includes('Voor 2027 is nog geen prijs voor Icares Quest ingevuld.'))

  // Beheer > Prijzen: Quest overnemen in 2027, nieuw jaar 2028 (+3%), opslaan in het gedeelde bestand
  await page.locator('nav').getByRole('button', { name: 'Beheer' }).click()
  await main.locator('.tabs').getByRole('button', { name: 'Prijzen' }).click()
  await kies('Jaar', '2027')
  await main.locator('.notice-warn', { hasText: 'Icares Quest' }).getByRole('button', { name: 'Overnemen uit 2026' }).first().click()
  ok('Quest overgenomen in 2027', await main.getByRole('heading', { name: 'Icares Quest', exact: true }).isVisible())
  await main.getByRole('button', { name: 'Nieuw jaar…' }).click()
  await page.getByRole('button', { name: 'Jaar maken' }).click()
  const basis2028 = await main.locator('section', { has: page.getByRole('heading', { name: 'Icares Professional Standaard', exact: true }) }).getByLabel('Basispakket (euro)').inputValue()
  ok('2028: IP Standaard Basis 2200 + 3% = 2266', basis2028 === '2266', basis2028)
  await page.screenshot({ path: path.join(shots, 'offertes-prijzenbeheer.png') })
  await main.getByRole('button', { name: 'Opslaan' }).click()
  await main.getByText(/Laatst bijgewerkt/).waitFor()
  const bestand = path.join(sales, '02 Prijslijsten', 'dashboard-prijzen.json')
  ok('gedeeld bestand geschreven', fs.existsSync(bestand) && JSON.parse(fs.readFileSync(bestand, 'utf8')).jaren.some((j) => j.jaar === 2028))

  await page.locator('nav').getByRole('button', { name: 'Offertes & licenties' }).click()
  await main.getByText(/Prijzen: gedeeld bestand/).waitFor()
  await kies('Jaar', '2027')
  await kies('Product', 'quest')
  await main.getByLabel('Aantal leerlingen').fill('30')
  ok('Quest 2027 rekent nu met de overgenomen prijs', (await totaal()).includes('€ 400,00'))
} catch (e) {
  fails++
  console.log('Afgebroken:', e.message.split('\n')[0])
  await page.screenshot({ path: path.join(shots, 'offertes-fout.png') }).catch(() => {})
} finally {
  await app.close()
  fs.rmSync(tmp, { recursive: true, force: true })
}
console.log(fails ? `${fails} fout(en)` : 'Alles in orde')
process.exit(fails ? 1 : 0)
