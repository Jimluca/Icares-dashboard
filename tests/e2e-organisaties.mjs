// End-to-end: Organisaties en verbruik.
//   npm run e2e:organisaties
// Raakt de echte kluis, instellingen, SharePoint en database niet: alles staat in een tijdelijke map,
// en de platformgegevens komen uit een testbestand (ICARES_ORG_FIXTURE) met datums ten opzichte van vandaag.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from 'playwright'

const root = path.resolve(import.meta.dirname, '..')
const SUPER = 'test-wachtwoord-e2e-123'
const MET = 'met-organisaties-wachtwoord-1'
const ZONDER = 'zonder-organisaties-wachtwoord-1'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'organisaties-'))
const shots = path.join(root, 'test-output')
fs.mkdirSync(shots, { recursive: true })

// Testkluis met twee gewone gebruikers: met en zonder het recht "organisaties"
execFileSync(
  process.execPath,
  [
    path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
    path.join(root, 'tests', 'helpers', 'test-vault-gebruikers.ts'),
    path.join(tmp, 'vault.json'),
    SUPER,
    JSON.stringify([
      { naam: 'Met organisaties', wachtwoord: MET, onderdelen: ['organisaties'] },
      { naam: 'Zonder organisaties', wachtwoord: ZONDER, onderdelen: [] }
    ])
  ],
  { stdio: 'inherit' }
)

// Nep-SharePoint: klantmappen met een onderwijsklant
const sales = path.join(tmp, 'sales')
const klanten = path.join(sales, '01 Klanten', 'Icares Professional')
fs.mkdirSync(path.join(klanten, '02 Onderwijsversie', 'Albeda College'), { recursive: true })
fs.mkdirSync(path.join(klanten, '01 Marktgerichte versie'), { recursive: true })
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ salesRoot: sales }))
const correcties = path.join(klanten, 'dashboard-organisaties.json')

// Testgegevens, ten opzichte van vandaag (lokale datum)
const nu = new Date()
const Y = nu.getFullYear()
const dit = `${Y}-01-01`
const vorig = `${Y - 1}-06-01`
const org = (id, naam, licentietype, licentieStart = null, status = 'active') => ({ id, naam, status, licentietype, licentieStart, ipiPrijs: false })
const fixture = {
  organisaties: [
    org(228, 'Zorg BV', 'normal', `${Y - 3}-01-01`),
    org(10, 'Albeda', 'normal', `${Y - 5}-01-01`),
    org(103, 'MEE Noord', 'normal'),
    org(147, 'Coach Solo', 'solo'),
    org(1, 'Icares', 'normal'),
    org(300, 'Oud BV', 'normal', null, 'inactive')
  ],
  clienten: [
    { orgId: 10, dag: dit, aantal: 230 },
    { orgId: 10, dag: vorig, aantal: 180 },
    { orgId: 228, dag: dit, aantal: 150 },
    { orgId: 103, dag: dit, aantal: 20 },
    { orgId: 147, dag: dit, aantal: 10 },
    { orgId: 300, dag: vorig, aantal: 5 }
  ],
  professionals: [
    { orgId: 10, aangemaakt: '2020-01-01', verwijderd: null },
    { orgId: 10, aangemaakt: '2021-01-01', verwijderd: null },
    { orgId: 228, aangemaakt: '2021-01-01', verwijderd: null },
    { orgId: 103, aangemaakt: '2021-01-01', verwijderd: null },
    { orgId: 147, aangemaakt: '2021-01-01', verwijderd: null }
  ],
  afnames: [
    ...[1, 2, 3].map(() => ({ orgId: 10, type: 'career_choice_test', gestart: dit, afgerond: dit })),
    { orgId: 10, type: 'cube8_photo_test', gestart: dit, afgerond: null },
    { orgId: 10, type: 'education_choice_test', gestart: dit, afgerond: dit },
    { orgId: 10, type: 'enneagram_test', gestart: dit, afgerond: null },
    { orgId: 10, type: 'career_choice_test', gestart: vorig, afgerond: vorig }
  ]
}
const fixtureFile = path.join(tmp, 'organisaties.json')
fs.writeFileSync(fixtureFile, JSON.stringify(fixture))

const app = await electron.launch({
  args: [path.join(root, 'out', 'main', 'index.js')],
  env: {
    ...process.env,
    ICARES_VAULT: path.join(tmp, 'vault.json'),
    ICARES_SETTINGS: path.join(tmp, 'settings.json'),
    ICARES_USERDATA: path.join(tmp, 'userdata'),
    ICARES_ORG_FIXTURE: fixtureFile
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
const nav = page.locator('nav')
const inloggen = async (wachtwoord) => {
  await page.getByLabel('Wachtwoord', { exact: true }).fill(wachtwoord)
  await page.getByRole('button', { name: 'Inloggen' }).click()
  await page.getByRole('heading', { name: 'Documenten' }).waitFor()
}
const tab = (naam) => main.getByRole('tab', { name: new RegExp(`^${naam}`) })
const namen = async () => (await main.locator('.org-naam').allInnerTexts()).map((t) => t.trim())
const extraBlok = () => main.locator('section[aria-label="Extra verbruik"]')
const leesCorrecties = () => (fs.existsSync(correcties) ? JSON.parse(fs.readFileSync(correcties, 'utf8')).organisaties : {})

try {
  // Zonder recht: geen menuknop
  await inloggen(ZONDER)
  ok('zonder recht: geen knop Organisaties', (await nav.getByRole('button', { name: 'Organisaties' }).count()) === 0)
  await page.getByRole('button', { name: 'Vergrendelen' }).click()

  // Met recht
  await inloggen(MET)
  await nav.getByRole('button', { name: 'Organisaties' }).click()
  await main.getByRole('heading', { name: 'Organisaties' }).waitFor()
  await main.locator('.org-naam').first().waitFor()
  ok('tabjes met aantallen', (await tab('Onderwijs').innerText()).includes('(1)') && (await tab('Professional').innerText()).includes('(3)') && (await tab('Overig').innerText()).includes('(1)'),
    `${await tab('Onderwijs').innerText()} / ${await tab('Professional').innerText()} / ${await tab('Overig').innerText()}`)
  ok('onderwijs: Albeda (via de klantmap)', JSON.stringify(await namen()) === '["Albeda"]', JSON.stringify(await namen()))
  const albedaRij = main.locator('tr', { has: page.getByRole('button', { name: 'Albeda' }) })
  ok('Albeda: 230 cliënten, extra € 150,00', (await albedaRij.innerText()).includes('230') && (await albedaRij.innerText()).includes('Extra € 150,00'), (await albedaRij.innerText()).replace(/\s+/g, ' '))
  await page.screenshot({ path: path.join(shots, 'organisaties-lijst.png') })

  await tab('Professional').click()
  ok('professional: A–Z', JSON.stringify(await namen()) === '["Coach Solo","MEE Noord","Zorg BV"]', JSON.stringify(await namen()))
  const zorg = await main.locator('tr', { has: page.getByRole('button', { name: 'Zorg BV' }) }).innerText()
  ok('Zorg BV: IP Standaard, extra € 250,00', zorg.includes('IP Standaard') && zorg.includes('Extra € 250,00'), zorg.replace(/\s+/g, ' '))
  ok('MEE Noord herkend als IP MEE', (await main.locator('tr', { has: page.getByRole('button', { name: 'MEE Noord' }) }).innerText()).includes('IP MEE'))

  await main.getByLabel('Zoek organisatie').fill('mee')
  ok('zoeken op "mee"', JSON.stringify(await namen()) === '["MEE Noord"]', JSON.stringify(await namen()))
  ok('tabjes tellen de zoekresultaten', (await tab('Onderwijs').innerText()).includes('(0)'))
  await main.getByLabel('Zoek organisatie').fill('228')
  ok('zoeken op platform-id', JSON.stringify(await namen()) === '["Zorg BV"]', JSON.stringify(await namen()))
  await main.getByLabel('Zoek organisatie').fill('')
  await main.getByLabel('Ook niet-actieve organisaties').check()
  ok('niet-actief erbij', (await tab('Professional').innerText()).includes('(4)') && (await namen()).includes('Oud BV'))
  await main.getByLabel('Ook niet-actieve organisaties').uncheck()

  // Detail Albeda
  await tab('Onderwijs').click()
  await main.getByRole('button', { name: 'Albeda' }).click()
  await main.getByRole('heading', { name: 'Albeda' }).waitFor()
  const tegels = await main.locator('.org-tegel').allInnerTexts()
  ok('tegels: 230 nu, 180 vorig, 2 professionals', tegels[0].includes('230') && tegels[0].includes('+50') && tegels[1].includes('180') && tegels[2].includes('2'), tegels.join(' | ').replace(/\s+/g, ' '))
  const instr = (await main.locator('.org-instrumenten').innerText()).replace(/\s+/g, ' ')
  const iBeroep = instr.indexOf('Beroepentest')
  const iOverig = instr.indexOf('OVERIG') >= 0 ? instr.indexOf('OVERIG') : instr.indexOf('Overig')
  ok('instrumenten: begeleiding eerst, studiekeuzetest en onbekend type onder Overig', iBeroep > 0 && iOverig > iBeroep && instr.indexOf('Studiekeuzetest') > iOverig && instr.indexOf('enneagram_test · onbekend type') > iOverig, instr)
  ok('Beroepentest: 3 gestart dit jaar, 1 vorig jaar', /Beroepentest 3 1 3 1/.test(instr), instr)
  const extra = (await extraBlok().innerText()).replace(/\s+/g, ' ')
  ok('extra verbruik: 30 te veel → € 150,00', extra.includes('30 te veel') && extra.includes('€ 150,00'), extra)
  await page.screenshot({ path: path.join(shots, 'organisaties-detail.png') })

  // Aanpassen: afgenomen 300
  await main.getByRole('button', { name: 'Aanpassen' }).click()
  const venster = page.getByRole('dialog')
  ok('voorstel in het venster', (await venster.innerText()).includes('Voorstel: IP Onderwijs, 200 cliënten (2 professionals)'), (await venster.innerText()).replace(/\s+/g, ' '))
  await venster.getByLabel('Afgenomen aantal cliënten').fill('300')
  await page.screenshot({ path: path.join(shots, 'organisaties-aanpassen.png') })
  await venster.getByRole('button', { name: 'Opslaan' }).click()
  await extraBlok().getByText('niet meer dan afgenomen').waitFor()
  ok('na aanpassen: geen extra verbruik', (await extraBlok().innerText()).includes('€ 0,00'))
  const c = leesCorrecties()['10']
  ok('correctie in het gedeelde bestand', c?.product === 'ip-onderwijs' && c?.afgenomen === 300 && c?.door === 'Met organisaties', JSON.stringify(c))

  // Terug naar voorstel
  await main.getByRole('button', { name: 'Aanpassen' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Terug naar voorstel' }).click()
  await extraBlok().getByText('30 te veel', { exact: false }).waitFor()
  ok('terug naar voorstel: weer € 150,00', (await extraBlok().innerText()).includes('€ 150,00'))
  ok('correctie weg uit het bestand', leesCorrecties()['10'] === undefined)

  // Eigen periode: vorig kalenderjaar
  await main.getByRole('button', { name: 'Terug naar de lijst' }).click()
  await main.getByRole('button', { name: 'Van … tot …' }).click()
  await main.getByLabel('Van', { exact: true }).fill(`${Y - 1}-01-01`)
  await main.getByLabel('Tot en met').fill(`${Y - 1}-12-31`)
  await main.getByRole('button', { name: 'Toepassen' }).click()
  await main.getByText(`1-1-${Y - 1} t/m 31-12-${Y - 1}`).waitFor()
  await main.locator('tr', { has: page.getByRole('button', { name: 'Albeda' }) }).getByText('nieuw').waitFor()
  const rij = (await main.locator('tr', { has: page.getByRole('button', { name: 'Albeda' }) }).innerText()).replace(/\s+/g, ' ')
  ok('eigen periode: Albeda 180 cliënten, vorige periode 0 → nieuw', rij.includes('180') && rij.includes('nieuw'), rij)
  await main.getByRole('button', { name: 'Albeda' }).click()
  await main.getByRole('heading', { name: 'Albeda' }).waitFor()
  ok('eigen periode: indicatie-waarschuwing', (await main.innerText()).includes('alleen een indicatie'))
  await page.screenshot({ path: path.join(shots, 'organisaties-eigen-periode.png') })
} catch (e) {
  fails++
  console.log('Afgebroken:', e.message.split('\n')[0])
  await page.screenshot({ path: path.join(shots, 'organisaties-fout.png') }).catch(() => {})
} finally {
  await app.close()
  fs.rmSync(tmp, { recursive: true, force: true })
}
console.log(fails ? `${fails} fout(en)` : 'Alles in orde')
process.exit(fails ? 1 : 0)
