// End-to-end: Documenten en Wie is wie, tegen een nagebootste Microsoft Graph.
//   npm run e2e:documenten
// Raakt de echte kluis, instellingen, Microsoft-koppeling en SharePoint niet: alles staat in een tijdelijke map.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from 'playwright'
import { startFakeGraph } from './fake-graph.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PASSWORD = 'test-wachtwoord-e2e-123'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'documenten-'))
const shots = path.join(root, 'test-output')
fs.mkdirSync(shots, { recursive: true })

// Testkluis en instellingen met (nep-)ID's uit Entra
execFileSync(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(root, 'tests', 'helpers', 'test-vault.ts'), path.join(tmp, 'vault.json'), PASSWORD], { stdio: 'inherit' })
fs.writeFileSync(
  path.join(tmp, 'settings.json'),
  JSON.stringify({ m365: { clientId: 'aaaaaaaa-1111-2222-3333-444444444444', tenantId: 'bbbbbbbb-1111-2222-3333-444444444444', libraries: [], pinned: {} } })
)
// Een gesynchroniseerde MT-map met één bestand; Company staat niet op deze "pc".
const sync = path.join(tmp, 'Icares B.V')
fs.mkdirSync(path.join(sync, 'MT - Documents', 'Notulen'), { recursive: true })
fs.writeFileSync(path.join(sync, 'MT - Documents', 'Notulen', 'Notulen MT 28-11.docx'), 'test')
const openLog = path.join(tmp, 'geopend.log')
const opened = () => (fs.existsSync(openLog) ? fs.readFileSync(openLog, 'utf8').trim().split('\n') : [])

const graph = await startFakeGraph()
const app = await electron.launch({
  args: [path.join(root, 'out', 'main', 'index.js')],
  env: {
    ...process.env,
    ICARES_VAULT: path.join(tmp, 'vault.json'),
    ICARES_SETTINGS: path.join(tmp, 'settings.json'),
    ICARES_USERDATA: path.join(tmp, 'userdata'),
    ICARES_GRAPH_URL: graph.url,
    ICARES_M365_CACHE: path.join(tmp, 'm365-cache.bin'),
    ICARES_PHOTO_CACHE: path.join(tmp, 'fotos'),
    ICARES_SYNC_ROOT: sync,
    ICARES_OPEN_LOG: openLog
  }
})
const page = await app.firstWindow()
await page.setViewportSize({ width: 1280, height: 820 })
let fails = 0
const ok = (n, c, x = '') => {
  if (!c) fails++
  console.log(`${c ? 'OK  ' : 'FOUT'} ${n}${x ? ` (${x})` : ''}`)
}
const main = page.locator('main')

try {
  await page.getByLabel('Wachtwoord', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Inloggen' }).click()
  await page.getByRole('heading', { name: /^Welkom/ }).waitFor()
  ok('na inloggen opent het homescreen', true)
  await page.locator('.sidebar nav').getByRole('button', { name: 'Documenten' }).click()
  await page.getByRole('heading', { name: 'Documenten' }).waitFor()

  // Koppelen
  await main.getByRole('button', { name: 'Koppelen met Microsoft 365' }).click()
  await main.locator('.lib-tile:not(.fav-tile)').first().waitFor({ timeout: 15000 })
  const tiles = await main.locator('.lib-tile:not(.fav-tile) .lib-name').allInnerTexts()
  ok('mappen Company en MT zichtbaar', tiles.includes('Company') && tiles.includes('MT'), tiles.join(', '))
  ok('Personeel verborgen (geen toegang)', !tiles.includes('Personeel'))
  ok('zijbalk toont het gekoppelde account', (await page.locator('.m365-foot').innerText()).includes('medewerker@icares.test'))

  // Recent en pas gewijzigd
  await main.getByText('Planning Q1.xlsx').first().waitFor({ timeout: 10000 })
  const recentText = await main.locator('section', { hasText: 'Mijn recente bestanden' }).innerText()
  ok('recent: alleen bestanden uit de mappen', recentText.includes('Planning Q1.xlsx') && recentText.includes('Offerte Summa College.docx'))
  const changedText = await main.locator('section', { hasText: 'Pas gewijzigd in de mappen' }).innerText()
  ok('pas gewijzigd: nieuwste eerst', changedText.indexOf('Notulen MT 28-11.docx') < changedText.indexOf('Offerte Summa College.docx'), changedText.replace(/\n/g, ' | '))
  await page.screenshot({ path: path.join(shots, 'documenten-start.png') })

  ok('tegel Favorieten staat vooraan', (await main.locator('.lib-tile').first().innerText()).includes('Favorieten'))

  // Zoeken tijdens het typen: "offe" vindt al "Offerte", zonder extra /$batch-aanvraag
  const batchesBefore = graph.requests.filter((r) => r.includes('$batch')).length
  await main.getByLabel('Zoek in documenten').fill('offe')
  await main.locator('mark', { hasText: 'Offerte' }).first().waitFor({ timeout: 10000 })
  const result = main.locator('.doc-row', { hasText: 'Offerte Summa College.docx' })
  ok('zoeken: begin van een woord vindt het al', (await result.count()) === 1)
  ok('zoeken: plek uit het webadres', (await result.innerText()).includes('Company › Offertes'), await result.innerText())
  ok('zoeken: geen extra /$batch nodig', graph.requests.filter((r) => r.includes('$batch')).length === batchesBefore)

  // Zoeken in de tekst van documenten
  await main.getByLabel('Zoek in documenten').fill('schooljaar')
  await main.locator('mark', { hasText: 'schooljaar' }).first().waitFor({ timeout: 10000 })
  const inText = main.locator('.doc-row', { hasText: 'Offerte Summa College.docx' })
  ok('zoeken in de tekst: gevonden en zo gelabeld', (await inText.innerText()).includes('in de tekst'), (await inText.innerText()).replace(/\n/g, ' | '))
  await page.screenshot({ path: path.join(shots, 'documenten-zoeken.png') })

  // Een resultaat zonder webadres wordt alsnog compleet via /$batch
  await main.getByLabel('Zoek in documenten').fill('notulen')
  await main.locator('.doc-row', { hasText: 'Notulen MT 28-11.docx' }).waitFor({ timeout: 10000 })
  ok('zoeken: plek via /$batch als het webadres ontbreekt', (await main.locator('.doc-row', { hasText: 'Notulen MT 28-11.docx' }).innerText()).includes('MT › Notulen'))

  // Terug naar "offerte" om te openen
  await main.getByLabel('Zoek in documenten').fill('offerte')
  await main.locator('.doc-row', { hasText: 'Offerte Summa College.docx' }).waitFor({ timeout: 10000 })

  // Openen: Company staat niet op deze pc → browser
  await result.locator('.doc-main').click()
  await page.waitForTimeout(500)
  ok('niet gesynchroniseerd: opent in de browser', opened().some((l) => l.startsWith('browser ') && l.includes('Offerte%20Summa')), opened().join(' | '))

  // Typefilter
  await main.getByLabel('Zoek in documenten').fill('prijs')
  await main.getByRole('button', { name: 'PDF', exact: true }).click()
  await main.locator('.doc-row', { hasText: 'Prijslijst 2026.pdf' }).waitFor({ timeout: 10000 })
  ok('filter PDF', (await main.locator('.doc-row').count()) === 1)
  await main.getByRole('button', { name: 'PDF', exact: true }).click()
  await main.getByLabel('Zoekopdracht wissen').click()

  // Bladeren in MT en lokaal openen
  await main.locator('.lib-tile', { hasText: 'MT' }).click()
  await main.locator('.doc-row', { hasText: 'Notulen' }).first().waitFor()
  const first = await main.locator('.doc-name').first().innerText()
  ok('bladeren: mappen eerst', first === 'Notulen', first)
  await main.locator('.doc-row', { hasText: 'Notulen' }).first().locator('.doc-main').click()
  await main.locator('.doc-row', { hasText: 'Notulen MT 28-11.docx' }).waitFor()
  ok('kruimelpad', (await main.locator('.crumbs').innerText()).replace(/\s+/g, ' ').includes('Documenten › MT › Notulen'))
  await main.locator('.doc-row', { hasText: 'Notulen MT 28-11.docx' }).locator('.doc-main').click()
  await page.waitForTimeout(500)
  ok('gesynchroniseerd: opent lokaal in Word', opened().some((l) => l.startsWith('lokaal ') && l.endsWith(path.join('MT - Documents', 'Notulen', 'Notulen MT 28-11.docx'))), opened().join(' | '))

  // Vorige: één stap terug, ook met Alt+←
  await main.getByRole('button', { name: 'Vorige' }).click()
  await main.locator('.doc-row', { hasText: 'Planning Q1.xlsx' }).waitFor()
  ok('Vorige: terug van Notulen naar MT', (await main.locator('.crumbs').innerText()).replace(/\s+/g, ' ').trim() === 'Documenten › MT', await main.locator('.crumbs').innerText())
  await main.locator('.doc-row', { hasText: 'Notulen' }).first().locator('.doc-main').click()
  await main.locator('.doc-row', { hasText: 'Notulen MT 28-11.docx' }).waitFor()
  await page.keyboard.press('Alt+ArrowLeft')
  await main.locator('.doc-row', { hasText: 'Planning Q1.xlsx' }).waitFor()
  ok('Alt+← gaat ook terug', (await main.locator('.crumbs').innerText()).replace(/\s+/g, ' ').trim() === 'Documenten › MT')
  await main.locator('.doc-row', { hasText: 'Notulen' }).first().locator('.doc-main').click()
  await main.locator('.doc-row', { hasText: 'Notulen MT 28-11.docx' }).waitFor()
  await page.screenshot({ path: path.join(shots, 'documenten-vorige.png') })

  // Favorieten
  await main.locator('.doc-row', { hasText: 'Notulen MT 28-11.docx' }).getByRole('button', { name: /aan favorieten toevoegen/ }).click()
  await main.locator('.doc-row', { hasText: 'Notulen MT 28-11.docx' }).getByRole('button', { name: /uit favorieten halen/ }).waitFor()
  await main.getByRole('button', { name: 'Documenten' }).click()
  const favTile = main.locator('.fav-tile')
  await favTile.waitFor()
  ok('tegel Favorieten telt 1 document', (await favTile.innerText()).includes('1 document'), (await favTile.innerText()).replace(/\n/g, ' | '))
  await page.screenshot({ path: path.join(shots, 'documenten-favorieten-tegel.png') })
  await favTile.click()
  await main.locator('.crumbs', { hasText: 'Favorieten' }).waitFor()
  ok('map Favorieten toont het document', (await main.locator('.doc-list').innerText()).includes('Notulen MT 28-11.docx'))
  await page.screenshot({ path: path.join(shots, 'documenten-favorieten.png') })
  await main.locator('.doc-row', { hasText: 'Notulen MT 28-11.docx' }).locator('.doc-main').click()
  await page.waitForTimeout(500)
  ok('openen vanuit Favorieten', opened().filter((l) => l.endsWith('Notulen MT 28-11.docx')).length === 2, opened().join(' | '))
  await main.locator('.doc-row', { hasText: 'Notulen MT 28-11.docx' }).getByRole('button', { name: /uit favorieten halen/ }).click()
  await main.getByText('Nog geen favorieten').waitFor()
  ok('uit favorieten halen', true)
  // De terugknop van de muis: van Favorieten terug naar het overzicht
  await page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 3 })))
  await main.locator('.fav-tile').waitFor()
  ok('terugknop van de muis gaat terug', !(await main.getByRole('button', { name: 'Vorige' }).count()))
  ok('tegel Favorieten weer leeg', (await main.locator('.fav-tile').innerText()).includes('Nog leeg'))

  // Wie is wie
  await page.locator('nav').getByRole('button', { name: 'Wie is wie' }).click()
  await main.locator('.person-card').first().waitFor({ timeout: 10000 })
  ok('wie is wie: alleen echte collega\'s', (await main.locator('.person-card').count()) === 2)
  await page.screenshot({ path: path.join(shots, 'wie-is-wie.png') })
  await main.getByLabel('Zoek een collega').fill('adviseur')
  ok('zoeken op functie', (await main.locator('.person-card').count()) === 1 && (await main.locator('.person-card').innerText()).includes('Sanne'))
  await main.getByRole('button', { name: 'Mail Sanne de Vries' }).click()
  await main.getByRole('button', { name: 'Chat in Teams met Sanne de Vries' }).click()
  await page.waitForTimeout(500)
  ok('mailen en chatten', opened().includes('mail mailto:sanne@icares.test') && opened().some((l) => l.startsWith('chat https://teams.microsoft.com/l/chat/0/0?users=sanne%40icares.test')), opened().slice(-2).join(' | '))

  // Deze pc
  await page.locator('nav').getByRole('button', { name: 'Deze pc' }).click()
  await main.getByRole('heading', { name: 'Microsoft 365' }).waitFor()
  ok('Deze pc toont de koppeling', (await main.innerText()).includes('Gekoppeld als medewerker@icares.test'))
  await main.getByRole('heading', { name: 'Microsoft 365' }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: path.join(shots, 'deze-pc-microsoft365.png') })

  // Ontkoppelen → koppelknop terug
  await main.getByRole('button', { name: 'Ontkoppelen' }).click()
  await page.locator('nav').getByRole('button', { name: 'Documenten' }).click()
  await main.getByRole('button', { name: 'Koppelen met Microsoft 365' }).waitFor()
  ok('na ontkoppelen weer de koppelknop', true)

  ok('elke aanvraag naar Graph had het token', !graph.requests.some((r) => r.includes('undefined')))
} catch (e) {
  fails++
  console.log('Afgebroken:', e.message.split('\n')[0])
  await page.screenshot({ path: path.join(shots, 'documenten-fout.png') }).catch(() => {})
} finally {
  await app.close()
  await graph.close()
  fs.rmSync(tmp, { recursive: true, force: true })
}
console.log(fails ? `${fails} fout(en)` : 'Alles in orde')
process.exit(fails ? 1 : 0)
