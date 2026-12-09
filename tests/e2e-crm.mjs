// End-to-end: CRM Icares — menu Mails (koppelen per naam) en Quest, verstuurde mails vanzelf bij de juiste organisatie
// (ook een nieuwe organisatie op domein), bestanden (bijlagen van verstuurde mails en uit Highrise), contacten en
// organisaties aanmaken en koppelen, taken zonder organisatie, herhalen, aanpassen en verzetten, tags als stickers.
//   npm run e2e:crm
// Raakt de echte kluis, instellingen, mail, SharePoint en Highrise niet: alles staat in een tijdelijke map, de mail in
// testmodus (ICARES_MAIL_MAP) en Highrise is nagebootst (tests/fake-highrise.mjs).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from 'playwright'
import { startFakeHighrise, TEST_TOKEN } from './fake-highrise.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PASSWORD = 'test-wachtwoord-e2e-123'
const POLL_MS = 3000
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-e2e-'))
const shots = path.join(root, 'test-output')
fs.mkdirSync(shots, { recursive: true })
const tsx = (...args) => execFileSync(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), ...args], { encoding: 'utf8' })

const fake = await startFakeHighrise()
// In Highrise: een e-mail met een bijlage aan Imke (zoals via de dropbox)
fake.addEmail(1002, 'Imke van Gerven', 'Brochure Quest', [{ name: 'brochure.pdf', data: '%PDF-1.4 brochure' }])

// Gebruiker "Jim Tester": staat als Jim in de takenlijst (voor het homescreen); support@ staat in de kluis
process.env.TEST_VAULT_NAAM = 'Jim Tester'
tsx(
  path.join(root, 'tests', 'helpers', 'test-vault.ts'),
  path.join(tmp, 'vault.json'),
  PASSWORD,
  JSON.stringify([
    { title: 'Highrise API', password: TEST_TOKEN },
    { title: 'support@icares.nl webmail', username: 'support@icares.nl', password: 'nep' }
  ])
)
const zoek = path.join(tmp, 'zoek')
tsx(path.join(root, 'tests', 'helpers', 'highrise-export.ts'), path.join(zoek, 'Icares'))
const mailMap = path.join(tmp, 'mail')
fs.mkdirSync(mailMap)
const verzonden = path.join(mailMap, 'verzonden.json')
const openLog = path.join(tmp, 'geopend.log')
const opened = () => (fs.existsSync(openLog) ? fs.readFileSync(openLog, 'utf8') : '')
const now = () => new Date().toISOString()
// Al verstuurd vóór het koppelen: komt niet in CRM Icares
fs.writeFileSync(verzonden, JSON.stringify([{ uid: 1, mailbox: 'jim-luca@icares.com', datum: now(), van: 'jim-luca@icares.com', aan: ['oud@school.example'], cc: [], bcc: [], onderwerp: 'E2E: oude mail', tekst: 'oud', bijlagen: [] }]))
// Inbox van support@ (testmodus): één oude mail; nieuwe komen er tijdens de test bij
const inbox = path.join(mailMap, 'inbox.json')
const meldingen = () => (fs.existsSync(path.join(mailMap, 'meldingen.log')) ? fs.readFileSync(path.join(mailMap, 'meldingen.log'), 'utf8') : '')
const kop = (uid, onderwerp, van) => ({ uid, van, vanAdres: `${van.toLowerCase().replace(/\s+/g, '.')}@klant.example`, onderwerp, datum: now(), gelezen: false, bijlagen: false })
fs.writeFileSync(inbox, JSON.stringify({ koppen: [kop(1, 'Oude vraag', 'Oud Klant')], inhoud: {} }))

const app = await electron.launch({
  args: [path.join(root, 'out', 'main', 'index.js')],
  env: {
    ...process.env,
    ICARES_VAULT: path.join(tmp, 'vault.json'),
    ICARES_SETTINGS: path.join(tmp, 'settings.json'),
    ICARES_USERDATA: path.join(tmp, 'userdata'),
    ICARES_HIGHRISE_DIR: path.join(tmp, 'highrise'),
    ICARES_HIGHRISE_SEARCH: zoek,
    ICARES_HIGHRISE_URL: fake.url,
    ICARES_HIGHRISE_POLL_MS: String(POLL_MS),
    ICARES_MAIL_MAP: mailMap,
    ICARES_OPEN_LOG: openLog,
    ICARES_MAIL_POLL_MS: '2000',
    ICARES_TAAK_POLL_MS: '2000',
    LOCALAPPDATA: path.join(tmp, 'local')
  }
})
const page = await app.firstWindow()
await page.setViewportSize({ width: 1400, height: 950 })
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
const main = page.locator('main')
const side = main.locator('.hr-side')
const hrMain = main.locator('.hr-main')
const list = hrMain.locator('.hr-list')
const contact = hrMain.locator('.hr-page')
const go = (name) => side.locator('.hr-side-item', { hasText: name }).click()
const toast = (text) => page.locator('.toast', { hasText: text }).first().waitFor({ timeout: 20000 })
const dialog = (name) => page.getByRole('dialog', { name })
const mailItems = page.locator('.sidebar .nav-section[aria-label="Mails"] .nav-item')
const mailItem = (naam) => mailItems.filter({ hasText: naam })
const search = async (text) => {
  await go('Contacten')
  await list.getByLabel('Zoek in CRM Icares').fill(text)
  await list.locator(`ul.entry-list[data-text="${text}"]:not(.hr-busy)`).waitFor()
}
const row = (name) => list.locator('.entry-row').filter({ has: page.locator('.entry-title').getByText(name, { exact: true }) })
const openContact = async (name, zoekterm = name) => {
  await search(zoekterm)
  await row(name).click()
  await contact.getByRole('heading', { name, exact: true }).waitFor()
}
const pageText = async () => flat(await contact.innerText())

try {
  await page.getByLabel('Wachtwoord', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Inloggen' }).click()
  await page.getByRole('heading', { name: /^Welkom/ }).waitFor()

  // ---------- Homescreen ----------
  ok('homescreen: welkom met de voornaam', (await page.getByRole('heading', { level: 1 }).innerText()).trim() === 'Welkom, Jim')
  const home = main.locator('.home-grid')
  ok('homescreen: mijn taken, support-mail en to-do', (await home.locator('section.home-card h2').allInnerTexts()).map((t) => t.replace(/\d+/g, '').trim()).join(' | ') === 'Mijn taken | Support-mail | Mijn to-do')
  const homeNav = page.locator('.sidebar nav').getByRole('button', { name: /^Home/ })
  ok('Home bovenaan in het menu, nog zonder getal', (await homeNav.locator('.nav-teller').count()) === 0)

  // Eigen to-do-lijst
  const todo = home.locator('section[aria-label="Mijn to-do"]')
  await todo.getByLabel('Nieuw punt op je to-do-lijst').fill('E2E: printer bijvullen')
  await todo.getByRole('button', { name: 'Toevoegen' }).click()
  await todo.getByText('E2E: printer bijvullen').waitFor()
  await todo.getByLabel('Nieuw punt op je to-do-lijst').fill('E2E: koffie bestellen')
  await todo.getByLabel('Nieuw punt op je to-do-lijst').press('Enter')
  await todo.getByText('E2E: koffie bestellen').waitFor()
  ok('to-do staat bij vandaag', (await todo.locator('.home-dag-naam').innerText()).trim() === 'Vandaag')
  await todo.getByRole('button', { name: 'E2E: printer bijvullen', exact: true }).click()
  ok('klikken = doorstrepen', await until(async () => (await todo.locator('.home-todo.done').innerText()).includes('printer')))
  await todo.getByRole('button', { name: 'E2E: printer bijvullen', exact: true }).click()
  ok('nog eens klikken = terug', await until(async () => (await todo.locator('.home-todo.done').count()) === 0))
  await todo.getByRole('button', { name: 'E2E: printer bijvullen', exact: true }).click()
  await todo.getByRole('button', { name: 'Verwijderen: E2E: koffie bestellen' }).click()
  ok('to-do verwijderen', await until(async () => !(await todo.innerText()).includes('koffie')))
  // Een to-do voor morgen
  await todo.getByRole('button', { name: 'Volgende dag' }).click()
  ok('dag verder: morgen', (await todo.locator('.home-dag-naam').innerText()).trim() === 'Morgen')
  await todo.getByLabel('Nieuw punt op je to-do-lijst').fill('E2E: rapport afmaken')
  await todo.getByLabel('Nieuw punt op je to-do-lijst').press('Enter')
  await todo.getByRole('button', { name: 'E2E: rapport afmaken', exact: true }).waitFor()
  await todo.getByRole('button', { name: 'Vorige dag' }).click()
  const vandaagTekst = await todo.innerText()
  ok('to-do voor morgen niet bij vandaag', vandaagTekst.includes('E2E: printer bijvullen') && !vandaagTekst.includes('E2E: rapport afmaken'))

  // Een collega (Karin) geeft Jim een taak: getal in het menu, en het blijft tot Jim op Klaar klikt
  const teamDirHome = path.join(zoek, 'Highrise - notities en taken')
  fs.mkdirSync(teamDirHome, { recursive: true })
  fs.writeFileSync(
    path.join(teamDirHome, '2026-12-09T08-00-00-000Z_task_karin1.json'),
    JSON.stringify({ v: 1, type: 'task', id: 'e2e-van-karin', at: new Date().toISOString(), by: 'Karin Verbaandert', text: 'E2E: offerte Summa nabellen', assignee: 'Jim', companyId: '1001' })
  )
  const mine = home.locator('section[aria-label="Mijn taken"]')
  ok('taak van een collega: op het homescreen, gemarkeerd', await until(async () => (await mine.locator('.home-new').innerText()).includes('E2E: offerte Summa nabellen'), 45000))
  ok('getal 1 bij Home in het menu', await until(async () => (await homeNav.locator('.nav-teller').innerText()).trim() === '1', 30000))
  ok('melding: nieuwe taak voor jou (van Karin)', await until(() => /Nieuwe taak voor jou \| E2E: offerte Summa nabellen \(van Karin\)/.test(meldingen())), meldingen().trim())
  await page.screenshot({ path: path.join(shots, 'crm-homescreen.png') })
  await page.locator('.sidebar nav').getByRole('button', { name: 'Documenten' }).click()
  await page.locator('.sidebar nav').getByRole('button', { name: /^Home/ }).click()
  ok('getal blijft staan zolang de taak niet klaar is', (await homeNav.locator('.nav-teller').innerText()).trim() === '1')
  await mine.locator('.home-task', { hasText: 'E2E: offerte Summa nabellen' }).getByRole('button', { name: 'Klaar' }).click()
  ok('Klaar: taak weg en getal weg', await until(async () => (await homeNav.locator('.nav-teller').count()) === 0 && !(await mine.innerText()).includes('E2E: offerte Summa nabellen')))

  // Nieuwe mail op support@: wordt een taak die je kunt oppakken
  await page.waitForTimeout(2500) // eerste controle van support@ onthoudt alleen tot waar de inbox al was
  const k1 = kop(1, 'Oude vraag', 'Oud Klant')
  const k2 = kop(2, 'E2E: vraag over Quest', 'Sanne Klant')
  const inhoud = (k) => ({ van: k.van, vanAdres: k.vanAdres, aan: ['support@icares.nl'], cc: [], antwoordAan: [], onderwerp: k.onderwerp, datum: k.datum, tekst: 'Graag hulp.', bijlagen: [], messageId: `<e2e-${k.uid}@klant.example>` })
  fs.writeFileSync(inbox, JSON.stringify({ koppen: [k1, k2], inhoud: { 2: inhoud(k2) } }))
  const sup = home.locator('section[aria-label="Support-mail"]')
  ok('nieuwe support-mail wordt een taak', await until(async () => (await sup.innerText()).includes('E2E: vraag over Quest'), 30000))
  ok('oude support-mail niet', !(await sup.innerText()).includes('Oude vraag'))
  ok('nog niet verdeeld', (await sup.getByLabel('Voor wie: E2E: vraag over Quest').inputValue()) === '')
  await sup.getByRole('button', { name: 'Ik pak hem op' }).click()
  ok('opgepakt: staat bij mijn taken, en telt mee bij Home tot Klaar', await until(async () => (await mine.innerText()).includes('Support-mail: E2E: vraag over Quest') && (await homeNav.locator('.nav-teller').innerText()).trim() === '1'))
  await sup.locator('.home-task', { hasText: 'E2E: vraag over Quest' }).getByRole('button', { name: 'Klaar' }).click()
  ok('support-taak klaar (en het getal weg)', await until(async () => !(await sup.innerText()).includes('E2E: vraag over Quest') && (await homeNav.locator('.nav-teller').count()) === 0))
  // Een tweede support-mail: vanuit de mail zelf toewijzen aan Karin
  const k3 = kop(3, 'E2E: factuur klopt niet', 'Bert Klant')
  fs.writeFileSync(inbox, JSON.stringify({ koppen: [k1, k2, k3], inhoud: { 2: inhoud(k2), 3: inhoud(k3) } }))
  await mailItem('Support').click()
  const lijst = main.getByRole('region', { name: 'Inbox' })
  await lijst.getByText('E2E: factuur klopt niet').click()
  const lees = main.getByRole('region', { name: 'Geopende mail' })
  await lees.getByRole('heading', { name: 'E2E: factuur klopt niet' }).waitFor()
  await lees.getByLabel('Toewijzen aan').selectOption('Karin')
  await toast('Taak voor Karin; staat op Home.')
  ok('Toewijzen aan vanuit de mail', true)
  ok('stand in de inbox: Taak: Karin', await until(async () => (await lijst.locator('.mail-item', { hasText: 'E2E: factuur klopt niet' }).innerText()).includes('Taak: Karin')))
  ok('stand in de inbox: de vorige mail is klaar', await until(async () => (await lijst.locator('.mail-item', { hasText: 'E2E: vraag over Quest' }).innerText()).includes('Klaar')))
  await page.screenshot({ path: path.join(shots, 'crm-mail-toewijzen.png') })
  await homeNav.click()
  ok('op Home: support-taak voor Karin', await until(async () => (await sup.getByLabel('Voor wie: E2E: factuur klopt niet').inputValue()) === 'Karin'))
  await page.waitForTimeout(4500) // de melder ziet mail 3 ook: geen tweede taak
  ok('één taak per mail (ook na meer controles en via de mail zelf)', fs.readdirSync(teamDirHome).filter((n) => n.startsWith('task_sup-')).length === 2, fs.readdirSync(teamDirHome).filter((n) => n.startsWith('task_sup-')).join(', '))

  // ---------- Menu ----------
  const namen = (await mailItems.allTextContents()).map((t) => t.replace(/[+\d\s]+$/, '').trim())
  ok('menu Mails: Jim, Hans, Karin, Jordy, Enzo, Support, Facturen', namen.join(', ') === 'Jim, Hans, Karin, Jordy, Enzo, Support, Facturen', namen.join(', '))
  ok('Support staat in de kluis: al gekoppeld (geen +)', (await mailItem('Support').locator('.nav-plus').count()) === 0)
  ok('nog niet gekoppeld: met een +', await until(async () => (await mailItem('Jim').locator('.nav-plus').count()) === 1))
  ok('kopje Quest met de importtool', (await page.locator('.sidebar .nav-section[aria-label="Quest"]').getByRole('button', { name: 'Importtool' }).count()) === 1)
  ok('CRM Icares in het menu (niet meer Highrise)', (await page.locator('.sidebar nav').getByRole('button', { name: 'CRM Icares' }).count()) === 1 && (await page.locator('.sidebar nav').getByRole('button', { name: 'Highrise' }).count()) === 0)
  await page.locator('.sidebar .nav-section[aria-label="Quest"]').getByRole('button', { name: 'Importtool' }).click()
  await page.getByRole('heading', { name: 'Quest – importtool' }).waitFor()
  ok('pagina Quest', true)

  // ---------- Mail koppelen via de naam ----------
  await mailItem('Jim').click()
  await page.getByText('Mail van Jim koppelen').waitFor()
  await page.getByLabel('Wachtwoord van jim-luca@icares.com').fill('test-wachtwoord')
  await page.getByRole('button', { name: 'Koppelen' }).click()
  await toast('jim-luca@icares.com is gekoppeld')
  ok('Jim gekoppeld: geen + meer', await until(async () => (await mailItem('Jim').locator('.nav-plus').count()) === 0))
  ok('Hans nog niet', (await mailItem('Hans').locator('.nav-plus').count()) === 1)
  await mailItem('Facturen').click()
  await page.getByText('Mail van Facturen koppelen').waitFor()
  ok('Facturen: koppelen of via de kluis', (await main.innerText()).includes('super admin'))
  await page.screenshot({ path: path.join(shots, 'crm-mail-koppelen.png') })

  // Eerste ronde onthoudt alleen tot waar Verzonden gevuld is
  const mailJson = path.join(tmp, 'mail.json')
  const beginstand = () => Object.values(JSON.parse(fs.readFileSync(mailJson, 'utf8')).verzonden ?? {}).some((v) => !!v['jim-luca@icares.com'])
  ok('Verzonden: beginstand onthouden', await until(() => fs.existsSync(mailJson) && beginstand(), POLL_MS * 6))

  // Nu verstuurd: aan Imke (bekend) en aan info@ van een onbekende school, met een bijlage
  fs.writeFileSync(
    verzonden,
    JSON.stringify([
      { uid: 1, mailbox: 'jim-luca@icares.com', datum: now(), van: 'jim-luca@icares.com', aan: ['oud@school.example'], cc: [], bcc: [], onderwerp: 'E2E: oude mail', tekst: 'oud', bijlagen: [] },
      { uid: 2, mailbox: 'jim-luca@icares.com', datum: now(), van: 'jim-luca@icares.com', aan: ['imke@summacollege.example'], cc: [], bcc: [], onderwerp: 'E2E: verslag gesprek', tekst: 'Beste Imke,\n\nHierbij het verslag.', bijlagen: [] },
      {
        uid: 3,
        mailbox: 'jim-luca@icares.com',
        datum: now(),
        van: 'jim-luca@icares.com',
        aan: ['info@nieuweschool.example'],
        cc: ['karin@icares.nl'],
        bcc: [],
        onderwerp: 'E2E: offerte Quest',
        tekst: 'Zie de offerte in de bijlage.',
        bijlagen: [{ naam: 'offerte.pdf', base64: Buffer.from('%PDF-1.4 offerte').toString('base64') }]
      }
    ])
  )

  await page.locator('.sidebar nav').getByRole('button', { name: 'CRM Icares' }).click()
  await side.waitFor({ timeout: 30000 })
  const feed = async () => flat(await hrMain.locator('.hr-feed').innerText())
  const gearchiveerd = await until(async () => (await feed()).includes('E2E: verslag gesprek') && (await feed()).includes('E2E: offerte Quest'), POLL_MS * 8)
  if (!gearchiveerd) {
    // Waarom niet? De status bij Over deze gegevens laat per mailbox de fout zien
    await side.getByRole('button', { name: 'Over deze gegevens' }).click()
    console.log('     status:', flat(await hrMain.locator('.hr-overview').innerText()).match(/VERSTUURDE MAILS.*?(HERKOMST|$)/i)?.[0])
    await go('Laatste activiteit')
  }
  ok('verstuurde mails vanzelf in Laatste activiteit', gearchiveerd)
  ok('de mail van vóór het koppelen niet', !(await feed()).includes('E2E: oude mail'))

  await openContact('Summa College', 'Summa')
  ok('mail aan Imke staat bij haar organisatie (Summa College)', (await pageText()).includes('E2E: verslag gesprek'))

  // Onbekend adres: nieuwe organisatie op domein, persoon "Info"
  await openContact('nieuweschool.example')
  ok('nieuwe organisatie met de naam van het domein', true)
  ok('mail met bijlage bij de nieuwe organisatie', (await pageText()).includes('E2E: offerte Quest') && (await pageText()).includes('offerte.pdf'))
  await contact.getByRole('tab', { name: '1 persoon' }).click()
  ok('persoon "Info" bij die organisatie', (await contact.locator('.hr-people').innerText()).includes('Info'))
  await contact.getByRole('tab', { name: 'Activiteit' }).click()
  await contact.locator('.hr-file', { hasText: 'offerte.pdf' }).first().click()
  ok('bijlage openen (uit de SharePoint-map)', await until(() => /CRM Icares - bestanden[\\/].+offerte\.pdf/.test(opened())), opened().trim())
  ok('bijlage staat in de SharePoint-map', fs.readdirSync(path.join(zoek, 'CRM Icares - bestanden'), { recursive: true }).some((f) => String(f).endsWith('offerte.pdf')))
  await contact.getByRole('tab', { name: 'Bestanden' }).click()
  ok('tabblad Bestanden: de bijlage', await until(async () => (await contact.locator('.hr-file-list').innerText()).includes('offerte.pdf')))
  await page.screenshot({ path: path.join(shots, 'crm-mail-organisatie.png') })

  // ---------- Bestanden uit Highrise ----------
  await openContact('Imke van Gerven', 'Imke')
  await contact.getByRole('tab', { name: 'Bestanden' }).click()
  ok('bestanden uit Highrise (via de API)', await until(async () => (await contact.locator('.hr-file-list').innerText()).includes('brochure.pdf')))
  await contact.locator('.hr-file-list .hr-file', { hasText: 'brochure.pdf' }).click()
  ok('bestand uit Highrise downloaden en openen', await until(() => opened().includes('brochure.pdf')))
  const gedownload = opened()
    .trim()
    .split('\n')
    .find((l) => l.includes('brochure.pdf'))
  ok('gedownload met de inhoud uit Highrise', !!gedownload && fs.readFileSync(gedownload, 'utf8') === '%PDF-1.4 brochure')

  // ---------- Contacten en organisaties ----------
  await go('Contacten')
  await list.getByRole('button', { name: '+ Organisatie' }).click()
  const nieuweOrg = dialog('Nieuwe organisatie')
  await nieuweOrg.getByLabel('Naam van de organisatie').fill('E2E Academie')
  await nieuweOrg.getByLabel('Website').fill('e2e-academie.example')
  await nieuweOrg.getByLabel("Tags (met komma's)").fill('VO, Test')
  await nieuweOrg.getByRole('button', { name: 'Organisatie toevoegen' }).click()
  await contact.getByRole('heading', { name: 'E2E Academie', exact: true }).waitFor()
  ok('nieuwe organisatie: pagina opent', (await pageText()).includes('e2e-academie.example'))
  await contact.getByRole('button', { name: '+ Persoon' }).click()
  const nieuwePersoon = dialog('Nieuwe persoon bij E2E Academie')
  await nieuwePersoon.getByLabel('Naam (voor- en achternaam)').fill('Eva Test')
  await nieuwePersoon.getByLabel('Functie').fill('Mentor')
  await nieuwePersoon.getByLabel('E-mail').fill('eva@e2e-academie.example')
  await nieuwePersoon.getByLabel('Telefoon').fill('040-1234567')
  await nieuwePersoon.getByRole('button', { name: 'Persoon toevoegen' }).click()
  ok('persoon bij de organisatie', await until(async () => (await contact.locator('.hr-people').innerText()).includes('Eva Test')))

  await search('E2E Academie')
  const stickers = (await row('E2E Academie').locator('.hr-row-tags .hr-tag').allInnerTexts()).join(',')
  ok('tags als stickers in de lijst', stickers === 'VO,Test', stickers)
  await search('Summa')
  ok('ook bij contacten uit Highrise', (await row('Summa College').locator('.hr-row-tags .hr-tag').allInnerTexts()).join(',') === 'IP,NL,VO')
  await page.screenshot({ path: path.join(shots, 'crm-stickers.png') })

  // Een persoon uit Highrise koppelen aan een organisatie
  await openContact('Jan Jansen', 'Jan Jansen')
  await contact.getByRole('button', { name: /koppelen aan een organisatie/ }).click()
  const jan = dialog('Jan Jansen aanpassen')
  await jan.getByLabel('Organisatie').fill('E2E Aca')
  await jan.getByRole('option', { name: /E2E Academie/ }).click()
  await jan.getByRole('button', { name: 'Opslaan' }).click()
  ok('persoon uit Highrise gekoppeld', await until(async () => (await contact.locator('.hr-head-sub').innerText()).includes('E2E Academie')))

  // Nieuwe persoon met meteen een nieuwe organisatie
  await go('Contacten')
  await list.getByRole('button', { name: '+ Persoon' }).click()
  const nora = dialog('Nieuwe persoon')
  await nora.getByLabel('Naam (voor- en achternaam)').fill('Nora Nieuw')
  await nora.getByLabel('Organisatie').fill('Stichting E2E')
  await nora.getByRole('option', { name: /Nieuwe organisatie "Stichting E2E"/ }).click()
  await nora.getByRole('button', { name: 'Persoon toevoegen' }).click()
  await contact.getByRole('heading', { name: 'Nora Nieuw', exact: true }).waitFor()
  ok('nieuwe persoon met een nieuwe organisatie', (await contact.locator('.hr-head-sub').innerText()).includes('Stichting E2E'))
  const teamDir = path.join(zoek, 'Highrise - notities en taken')
  ok('gedeeld via de SharePoint-map', fs.readdirSync(teamDir).filter((n) => n.startsWith('20') && n.includes('_contact')).length >= 4)

  // ---------- Taken ----------
  await go('Taken')
  const form = hrMain.locator('.hr-task-form')
  await form.getByLabel('Nieuwe taak').fill('E2E: facturen controleren')
  await form.getByLabel('Voor wie').selectOption('Jim')
  await form.getByLabel('Herhalen').selectOption({ label: 'Laatste werkdag van de maand' })
  ok('herhalen: eerste datum vanzelf ingevuld', (await form.getByLabel('Uiterlijk op').inputValue()) !== '')
  await form.getByRole('button', { name: 'Taak toevoegen' }).click()
  await toast('Taak voor jezelf toegevoegd.')
  ok('eigen taak uit het CRM: melding', await until(() => meldingen().includes('Nieuwe taak voor jou | E2E: facturen controleren')), meldingen().trim().split('\n').pop())
  const taak = (tekst) => hrMain.locator('.hr-task', { hasText: tekst })
  ok('eigen taak (zonder organisatie), herhalend', flat(await taak('E2E: facturen controleren').innerText()).includes('eigen taak') && flat(await taak('E2E: facturen controleren').innerText()).includes('Laatste werkdag van de maand'))
  const eerste = flat(await taak('E2E: facturen controleren').innerText()).match(/volgende keer (\d+ \w+ \d{4})/)?.[1]
  const afgerondKnop = hrMain.locator('.hr-task-filters').getByRole('button', { name: /^Afgerond/ })
  const afgerond = async () => Number((await afgerondKnop.innerText()).match(/\d+/)?.[0] ?? 0)
  const afgerondVoor = await afgerond()
  // Herhalend: het vinkje blijft leeg, de taak schuift door (dus klikken, niet check())
  await hrMain.getByLabel('Afgerond: E2E: facturen controleren').click()
  await toast('Afgevinkt. Komt terug op')
  ok('afgevinkt: blijft open met de volgende datum', await until(async () => {
    const t = flat(await taak('E2E: facturen controleren').innerText())
    return !!eerste && !t.includes(eerste) && /volgende keer/.test(t)
  }), flat(await taak('E2E: facturen controleren').innerText()))
  ok('de afgevinkte keer staat bij Afgerond', await until(async () => (await afgerond()) === afgerondVoor + 1), `${afgerondVoor} -> ${await afgerond()}`)

  // Aanpassen: omschrijving en datum (vandaag), dan verzetten naar morgen
  await hrMain.getByRole('button', { name: 'Taak aanpassen: E2E: facturen controleren' }).click()
  const edit = hrMain.locator('.hr-task-edit')
  await edit.getByLabel('Omschrijving').fill('E2E: facturen en IPI controleren')
  const d = new Date()
  const vandaag = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  await edit.getByLabel('Datum').fill(vandaag)
  await edit.getByRole('button', { name: 'Opslaan' }).click()
  await toast('Taak aangepast.')
  ok('omschrijving aangepast', (await taak('E2E: facturen en IPI controleren').count()) === 1)
  await taak('E2E: facturen en IPI controleren').getByRole('button', { name: 'Morgen' }).click()
  await toast('Verzet naar morgen.')
  ok('verzet naar morgen (knop weg)', await until(async () => (await taak('E2E: facturen en IPI controleren').getByRole('button', { name: 'Morgen' }).count()) === 0))
  await page.screenshot({ path: path.join(shots, 'crm-taken.png') })
} catch (e) {
  fails++
  console.log(`FOUT ${e instanceof Error ? e.stack : e}`)
  await page.screenshot({ path: path.join(shots, 'crm-fout.png') }).catch(() => {})
} finally {
  await app.close().catch(() => {})
  await fake.close()
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log(fails ? `${fails} fout(en)` : 'Alles in orde')
process.exit(fails ? 1 : 0)
