// End-to-end: Highrise live bijwerken via de Highrise-API, met een nagebootste Highrise op deze pc (tests/fake-highrise.mjs).
// Controleert: eerste ronde na het inloggen, nieuwe persoon en notities, iets dat verandert terwijl een pagina open staat,
// verwijderen, "Over deze gegevens" met "Nu bijwerken", een geweigerde sleutel, vergrendelen (dan niet meer vragen)
// en opnieuw opstarten (wat binnen was, staat versleuteld op de pc).
//   npm run e2e:highrise-live
// Raakt de echte kluis, instellingen, Highrise-gegevens en Highrise zelf niet: alles staat in een tijdelijke map.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { _electron as electron } from 'playwright'
import { startFakeHighrise, TEST_TOKEN } from './fake-highrise.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PASSWORD = 'test-wachtwoord-e2e-123'
const POLL_MS = 4000
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'highrise-live-e2e-'))
const shots = path.join(root, 'test-output')
fs.mkdirSync(shots, { recursive: true })
const tsx = (...args) => execFileSync(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), ...args], { encoding: 'utf8' })

const fake = await startFakeHighrise()
// Wat er na de export in Highrise gebeurde
fake.addNote(1001, 'Summa College', 'Live: gebeld over de verlenging voor 2027')
fake.addPerson({ id: 2001, first: 'Live', last: 'Persoon', title: 'Mentor', companyId: 1001, companyName: 'Summa College', email: 'live@summa.example' })

tsx(path.join(root, 'tests', 'helpers', 'test-vault.ts'), path.join(tmp, 'vault.json'), PASSWORD, JSON.stringify([{ title: 'Highrise API', password: TEST_TOKEN }]))
const zoek = path.join(tmp, 'zoek')
tsx(path.join(root, 'tests', 'helpers', 'highrise-export.ts'), path.join(zoek, 'Icares'))
const dataDir = path.join(tmp, 'highrise')

const launch = () =>
  electron.launch({
    args: [path.join(root, 'out', 'main', 'index.js')],
    env: {
      ...process.env,
      ICARES_VAULT: path.join(tmp, 'vault.json'),
      ICARES_SETTINGS: path.join(tmp, 'settings.json'),
      ICARES_USERDATA: path.join(tmp, 'userdata'),
      ICARES_HIGHRISE_DIR: dataDir,
      ICARES_HIGHRISE_SEARCH: zoek,
      ICARES_HIGHRISE_URL: fake.url,
      ICARES_HIGHRISE_POLL_MS: String(POLL_MS),
      LOCALAPPDATA: path.join(tmp, 'local')
    }
  })

let app = await launch()
let page = await app.firstWindow()
await page.setViewportSize({ width: 1400, height: 900 })
let fails = 0
const ok = (n, c, x = '') => {
  if (!c) fails++
  console.log(`${c ? 'OK  ' : 'FOUT'} ${n}${x ? ` (${x})` : ''}`)
}
const flat = (s) => s.replace(/\s+/g, ' ')
const until = async (fn, ms = 30000) => {
  const end = Date.now() + ms
  for (;;) {
    try {
      if (await fn()) return true
    } catch {
      // nog niet zover
    }
    if (Date.now() > end) return false
    await page.waitForTimeout(400)
  }
}
const main = () => page.locator('main')
const side = () => main().locator('.hr-side')
const hrMain = () => main().locator('.hr-main')
const list = () => hrMain().locator('.hr-list')
const contact = () => hrMain().locator('.hr-page')
const nav = (name) => page.locator('.sidebar nav').getByRole('button', { name }).click()
const go = (name) => side().locator('.hr-side-item', { hasText: name }).click()
const liveLine = async () => (await side().locator('.hr-live').innerText()).trim()
const feedText = async () => flat(await hrMain().locator('.hr-feed').innerText())
const pageText = async () => flat(await contact().innerText())
const toast = (text) => page.locator('.toast', { hasText: text }).first().waitFor({ timeout: 20000 })
const login = async () => {
  await page.getByLabel('Wachtwoord', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Inloggen' }).click()
  await page.getByRole('heading', { name: /^Welkom/ }).waitFor()
}
const open = async (name) => {
  await go('Contacten')
  await list().getByLabel('Zoek in CRM Icares').fill(name)
  const row = list()
    .locator('.entry-row')
    .filter({ has: page.locator('.entry-title').getByText(name, { exact: true }) })
  await row.click({ timeout: 10000 })
  await contact().getByRole('heading', { name, exact: true }).waitFor()
}

try {
  await login()
  await nav('CRM Icares')
  await side().waitFor({ timeout: 30000 })

  // ---------- Eerste ronde, kort na het inloggen ----------
  ok('nieuwe notitie uit Highrise in Laatste activiteit', await until(async () => (await feedText()).includes('Live: gebeld over de verlenging voor 2027')))
  ok('met de auteur uit Highrise', (await feedText()).includes('Jim Luca Widdershoven'))
  ok('notities uit de export staan er nog', (await feedText()).includes('Licentie verlengd tot augustus'))
  ok('menu: wanneer bijgewerkt', await until(async () => /^Bijgewerkt \d{2}:\d{2}$/.test(await liveLine())), await liveLine())
  await page.screenshot({ path: path.join(shots, 'highrise-live-activiteit.png') })

  await open('Live Persoon')
  const persoon = await pageText()
  ok('nieuwe persoon uit Highrise: functie, organisatie en e-mail', persoon.includes('Mentor') && persoon.includes('Summa College') && persoon.includes('live@summa.example'), persoon.slice(0, 200))

  await open('Summa College')
  const summa = await pageText()
  ok('organisatie: notitie uit de export én uit Highrise', summa.includes('Licentie verlengd tot augustus') && summa.includes('Live: gebeld over de verlenging'))
  ok('organisatie: de nieuwe persoon hoort erbij', summa.includes('2 personen'), summa.match(/\d+ person\w*/)?.[0])

  // ---------- Live: in Highrise verandert iets terwijl de pagina open staat ----------
  fake.addNote(1001, 'Summa College', 'Tweede live notitie, terwijl de pagina open stond', 2)
  fake.remove('Note', 5001)
  ok('nieuwe notitie verschijnt vanzelf op de open pagina', await until(async () => (await pageText()).includes('Tweede live notitie'), POLL_MS * 4))
  ok('in Highrise verwijderde notitie verdwijnt vanzelf', await until(async () => !(await pageText()).includes('Licentie verlengd tot augustus'), POLL_MS * 4))
  await page.screenshot({ path: path.join(shots, 'highrise-live-organisatie.png') })

  // ---------- Over deze gegevens ----------
  await side().getByRole('button', { name: 'Over deze gegevens' }).click()
  await hrMain().locator('.hr-overview').waitFor()
  const over = flat(await hrMain().locator('.hr-overview').innerText())
  ok('uitleg: elke 5 minuten, welk account', over.includes('Live bijwerken') && over.includes('Elke 5 minuten') && over.includes('127.0.0.1'), over.slice(0, 300))
  ok('sinds de export: 1 contact, 2 notities, 1 verwijderd', over.includes('1 contact nieuw of gewijzigd') && over.includes('2 notities en e-mails') && over.includes('1 verwijderd'), over.match(/Sinds de export[^(]*/)?.[0])
  await page.screenshot({ path: path.join(shots, 'highrise-live-over.png') })
  await hrMain().getByRole('button', { name: 'Nu bijwerken' }).click()
  await toast('Highrise is bijgewerkt.')
  ok('Nu bijwerken', true)

  // ---------- Geweigerde sleutel ----------
  fake.setReject(true)
  await hrMain().getByRole('button', { name: 'Nu bijwerken' }).click()
  await toast('weigert de API-sleutel')
  ok('geweigerde sleutel: duidelijke melding', true)
  ok('menu: bijwerken lukt niet', await until(async () => (await liveLine()) === 'Bijwerken lukt niet'), await liveLine())
  ok('melding staat ook bij Over deze gegevens', (await hrMain().locator('.hr-overview').innerText()).includes('weigert de API-sleutel'))
  fake.setReject(false)
  await hrMain().getByRole('button', { name: 'Nu bijwerken' }).click()
  await toast('Highrise is bijgewerkt.')
  ok('daarna weer goed', await until(async () => /^Bijgewerkt/.test(await liveLine())), await liveLine())

  // ---------- Wat er naar Highrise ging ----------
  ok('token nooit in een adres', fake.requests.every((r) => !r.query.includes(TEST_TOKEN)))
  ok('elke aanvraag met de token als Basic-login', fake.requests.every((r) => r.auth), String(fake.requests.filter((r) => !r.auth).length))
  ok('herkenbaar als het dashboard', fake.requests.every((r) => r.agent === 'Icares Dashboard'))
  ok('alleen lezen (GET) op bekende adressen', fake.requests.every((r) => /^\/(users|people|companies|deals|recordings|deletions|notes\/\d+|emails\/\d+|people\/\d+|companies\/\d+)\.xml$/.test(r.path)), [...new Set(fake.requests.map((r) => r.path))].join(' '))
  const rec = fake.requests.filter((r) => r.path === '/recordings.xml').length
  ok('vraagt alleen wat er sinds de vorige keer veranderd is', fake.requests.filter((r) => r.path === '/recordings.xml').every((r) => /since=\d{14}/.test(r.query)), String(rec))

  // ---------- Vergrendeld: niet meer bijwerken ----------
  await page.getByRole('button', { name: 'Vergrendelen' }).click()
  await page.getByLabel('Wachtwoord', { exact: true }).waitFor()
  const before = fake.requests.length
  await page.waitForTimeout(POLL_MS * 2 + 1000)
  ok('vergrendeld: Highrise wordt niet meer gevraagd', fake.requests.length === before, `${fake.requests.length - before} aanvragen`)

  // ---------- Opnieuw opstarten terwijl Highrise niet bereikbaar is ----------
  await app.close()
  const live = fs.readFileSync(path.join(dataDir, 'live.bin'))
  let leesbaar = live.includes(Buffer.from('Tweede live notitie'))
  try {
    leesbaar ||= zlib.gunzipSync(live).includes(Buffer.from('Tweede live notitie'))
  } catch {
    // niet ingepakt-zonder-sleutel: goed
  }
  ok('wat binnenkwam staat versleuteld op de pc', !leesbaar)
  fake.setReject(true)
  app = await launch()
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1400, height: 900 })
  await login()
  await nav('CRM Icares')
  await side().waitFor({ timeout: 30000 })
  ok('na opnieuw opstarten: notities uit Highrise nog zichtbaar', await until(async () => (await feedText()).includes('Tweede live notitie')))
  ok('en de verwijderde blijft weg', !(await feedText()).includes('Licentie verlengd tot augustus'))
  ok('menu: Highrise niet bereikbaar', await until(async () => (await liveLine()) === 'Bijwerken lukt niet'), await liveLine())
} catch (e) {
  fails++
  console.log(`FOUT ${e instanceof Error ? e.stack : e}`)
  await page.screenshot({ path: path.join(shots, 'highrise-live-fout.png') }).catch(() => {})
} finally {
  await app.close().catch(() => {})
  await fake.close()
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log(fails ? `${fails} fout(en)` : 'Alles in orde')
process.exit(fails ? 1 : 0)
