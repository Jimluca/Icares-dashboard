// End-to-end: Highrise (export zelf uit de SharePoint-map halen en klaarzetten; menu links met Laatste activiteit, Contacten,
// Taken en Mailbox; Recent bekeken; organisatie- en persoonspagina; notities en taken toevoegen, wijzigen en verwijderen;
// nieuwe export oppikken, map even weg, export verplaatst).
//   npm run e2e:highrise
// Raakt de echte kluis, instellingen en Highrise-gegevens van deze pc niet: alles staat in een tijdelijke map,
// en er wordt alleen gezocht in een tijdelijke zoekmap (ICARES_HIGHRISE_SEARCH) in plaats van de SharePoint-map.
// De mailbox opent Outlook op het web met een nep-adres; of dat laadt, maakt voor de test niet uit.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from 'playwright'

const root = path.resolve(import.meta.dirname, '..')
const PASSWORD = 'test-wachtwoord-e2e-123'
const ME = 'Test medewerker'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'highrise-e2e-'))
const shots = path.join(root, 'test-output')
fs.mkdirSync(shots, { recursive: true })
const tsx = (...args) => execFileSync(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), ...args], { encoding: 'utf8' })
const writeExport = (dir) => JSON.parse(tsx(path.join(root, 'tests', 'helpers', 'highrise-export.ts'), dir))

tsx(path.join(root, 'tests', 'helpers', 'test-vault.ts'), path.join(tmp, 'vault.json'), PASSWORD)
const dataDir = path.join(tmp, 'highrise')
const local = path.join(tmp, 'local')
// Hier zoekt het dashboard naar de export (in het echt: de SharePoint-map 01 Marketing - Sales - Klanten)
const zoek = path.join(tmp, 'zoek')
fs.mkdirSync(zoek)
const teamDir = path.join(zoek, 'Highrise - notities en taken')
const teamFiles = () => (fs.existsSync(teamDir) ? fs.readdirSync(teamDir).filter((n) => n.endsWith('.json')) : [])
// Beginlijst voor "Recent bekeken" (zoals die voor Jim klaargezet is)
fs.writeFileSync(path.join(tmp, 'highrise-recent.json'), JSON.stringify({ start: ['1004', '1003'], users: {} }))

const app = await electron.launch({
  args: [path.join(root, 'out', 'main', 'index.js')],
  env: {
    ...process.env,
    ICARES_VAULT: path.join(tmp, 'vault.json'),
    ICARES_SETTINGS: path.join(tmp, 'settings.json'),
    ICARES_USERDATA: path.join(tmp, 'userdata'),
    ICARES_HIGHRISE_DIR: dataDir,
    ICARES_HIGHRISE_SEARCH: zoek,
    LOCALAPPDATA: local
  }
})

const page = await app.firstWindow()
await page.setViewportSize({ width: 1400, height: 900 })
let fails = 0
const ok = (n, c, x = '') => {
  if (!c) fails++
  console.log(`${c ? 'OK  ' : 'FOUT'} ${n}${x ? ` (${x})` : ''}`)
}
const flat = (s) => s.replace(/\s+/g, ' ')
/** Herhalen tot het lukt (of de tijd om is) */
const until = async (fn, ms = 30000) => {
  const end = Date.now() + ms
  for (;;) {
    try {
      if (await fn()) return true
    } catch {
      // nog niet zover
    }
    if (Date.now() > end) return false
    await page.waitForTimeout(500)
  }
}
const main = page.locator('main')
const side = main.locator('.hr-side')
const hrMain = main.locator('.hr-main')
const list = hrMain.locator('.hr-list')
const contact = hrMain.locator('.hr-page')
const nav = (name) => page.locator('.sidebar nav').getByRole('button', { name }).click()
/** Een keuze in het Highrise-menu links */
const go = (name) => side.locator('.hr-side-item', { hasText: name }).click()
/** Zoeken in Contacten en wachten tot het aantal resultaten klopt (de lijst ververst kort na het typen). */
const search = async (text, count) => {
  await list.getByLabel('Zoek in Highrise').fill(text)
  await list.locator(`ul.entry-list[data-text="${text}"]:not(.hr-busy)`).waitFor()
  if (count !== undefined) await list.locator('.hr-count', { hasText: new RegExp(`^${count} gevonden$`) }).waitFor()
}
const rows = async () => (await list.locator('.entry-row .entry-title').allInnerTexts()).map((t) => t.trim())
const row = (name) => list.locator('.entry-row').filter({ has: page.locator('.entry-title').getByText(name, { exact: true }) })
const recent = async () => (await side.locator('.hr-recent .entry-title').allInnerTexts()).map((t) => t.trim())
const recentRow = (name, extra = '') =>
  side.locator(`.hr-recent-row${extra}`).filter({ has: page.locator('.entry-title').getByText(name, { exact: true }) })
const heading = (name) => contact.getByRole('heading', { name, exact: true }).waitFor()
const login = async () => {
  await page.getByLabel('Wachtwoord', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Inloggen' }).click()
  await page.getByRole('heading', { name: 'Documenten' }).waitFor()
}
/** "Over deze gegevens" (onderaan het menu) */
const overview = async () => {
  await side.getByRole('button', { name: 'Over deze gegevens' }).click({ timeout: 5000 })
  await hrMain.locator('.hr-overview').waitFor({ timeout: 5000 })
  return flat(await hrMain.locator('.hr-overview').innerText())
}
const confirm = async (title, button) => {
  const d = page.getByRole('dialog', { name: title })
  await d.getByRole('button', { name: button }).click()
  await d.waitFor({ state: 'detached' })
}
const toast = (text) => page.locator('.toast', { hasText: text }).first().waitFor()

try {
  await login()

  // ---------- De export vinden en klaarzetten ----------
  await nav('Highrise')
  await main.getByText('De Highrise-export is niet gevonden.').waitFor()
  ok('uitleg waar de export moet staan', (await main.innerText()).includes('01 Marketing - Sales - Klanten') && (await main.innerText()).includes('contacts.csv'))
  await main.getByText('Waar is gezocht?').click()
  ok('laat zien waar gezocht is', (await main.locator('.hr-searched').innerText()).includes(zoek))
  await page.screenshot({ path: path.join(shots, 'highrise-niet-gevonden.png') })

  // Een kapotte export: gevonden, maar niet klaar te zetten
  fs.mkdirSync(path.join(zoek, 'Kapot'))
  fs.writeFileSync(path.join(zoek, 'Kapot', 'contacts.csv'), '\ufeffHighrise ID,Company or Person,Name\r\n')
  await main.getByRole('button', { name: 'Opnieuw zoeken' }).click()
  await main.getByText('De Highrise-export is gevonden, maar kon niet klaargezet worden.').waitFor()
  ok('kapotte export: duidelijke melding', (await main.innerText()).includes('In contacts.csv staan geen contacten.'))
  fs.rmSync(path.join(zoek, 'Kapot'), { recursive: true })

  // De export in een submap van de zoekmap: wordt zelf gevonden en klaargezet, zonder importeren
  const eerste = writeExport(path.join(zoek, 'Icares'))
  await main.getByRole('button', { name: 'Opnieuw zoeken' }).click()
  await side.waitFor({ timeout: 30000 })
  ok('export gevonden en klaargezet, zonder iets te kiezen', true)

  // ---------- Menu links ----------
  const menu = (await side.locator('.hr-side-item').allInnerTexts()).map((t) => t.trim())
  ok('menu: Laatste activiteit, Contacten, Taken, Mailbox', menu.join(' | ') === 'Laatste activiteit | Contacten | Taken | Mailbox', menu.join(' | '))
  await hrMain.getByRole('heading', { name: 'Laatste activiteit' }).waitFor()
  await hrMain.locator('.hr-feed .hr-item').first().waitFor()
  const feed0 = await hrMain.locator('.hr-feed .hr-item').count()
  ok('opent met Laatste activiteit, zonder taken', feed0 > 3 && (await hrMain.locator('.hr-feed .hr-kind-task').count()) === 0, String(feed0))
  ok('Recent bekeken: de beginlijst', (await recent()).join(' | ') === 'Één & Ander B.V. | Jan Jansen', (await recent()).join(' | '))
  await page.screenshot({ path: path.join(shots, 'highrise-laatste-activiteit.png') })

  let over = await overview()
  ok('overzicht: 6 notities, 1 e-mail, 1 taak', over.includes('6 notities') && over.includes('1 e-mail ') && over.includes('1 taak'), over.slice(0, 200))
  ok('overzicht: kapot bestand gemeld', over.includes('1 bestand uit de zip kon niet gelezen worden'))
  ok('overzicht: waar de export staat', over.includes(eerste.csv) && over.includes(eerste.zip))
  ok('overzicht: waar nieuwe notities en taken staan', over.includes('Highrise - notities en taken'))
  ok(
    'opgeslagen gegevens zijn versleuteld',
    fs.readdirSync(dataDir).every((f) => !fs.readFileSync(path.join(dataDir, f)).includes(Buffer.from('Summa'))),
    fs.readdirSync(dataDir).join(', ')
  )

  // ---------- Contacten ----------
  await go('Contacten')
  const chips = flat(await list.locator('.chips').innerText())
  ok('filters met aantallen', /Organisaties ?2/.test(chips) && /Personen ?3/.test(chips) && /Deals ?1/.test(chips), chips)
  await search('summa', 2)
  ok('zoeken: organisatie eerst, dan de persoon', (await rows()).join(' | ') === 'Summa College | Imke van Gerven', (await rows()).join(' | '))
  await page.screenshot({ path: path.join(shots, 'highrise-contacten.png') })
  await row('Summa College').click()
  await heading('Summa College')

  // ---------- Organisatie ----------
  const aside = contact.locator('.hr-page-side')
  const org = await aside.innerText()
  ok('rechts: adressen apart', org.includes('Sterrenlaan 10, 5631 KA Eindhoven, Netherlands') && org.includes('Postbus 6101, 5600 HC Eindhoven, Netherlands'))
  ok('rechts: eigen velden', org.includes('KvK') && org.includes('17123456'))
  ok('tags', (await contact.locator('.hr-tags').innerText()).includes('VO'))
  ok('tabbladen: Activiteit en 1 persoon', (await contact.getByRole('tab').allInnerTexts()).map((t) => t.trim()).join(' | ') === 'Activiteit | 1 persoon')
  ok(
    'tijdlijn met de notities van de persoon',
    (await contact.locator('.hr-item').count()) === 5 && (await contact.locator('.hr-item').first().innerText()).includes('over Imke van Gerven')
  )
  await recentRow('Summa College', '.on').waitFor()
  ok('Recent bekeken: Summa College bovenaan', (await recent()).join(' | ') === 'Summa College | Één & Ander B.V. | Jan Jansen', (await recent()).join(' | '))
  await page.screenshot({ path: path.join(shots, 'highrise-organisatie.png') })

  // Lange e-mail: eerst ingekort, de rest op verzoek
  const mail = contact.locator('.hr-item', { hasText: 'Offerte Icares Study' })
  ok('lange e-mail eerst ingekort', !(await mail.innerText()).includes('EINDE-VAN-DE-LANGE-MAIL'))
  await mail.getByRole('button', { name: 'Meer tonen' }).click()
  await mail.getByText('EINDE-VAN-DE-LANGE-MAIL').waitFor()
  ok('hele e-mail na "Meer tonen"', true)

  // Filteren in de tijdlijn
  await contact.locator('.hr-timeline-filter').getByRole('button', { name: /^E-mails/ }).click()
  ok('filter: alleen e-mails', (await contact.locator('.hr-item').count()) === 1)
  await contact.locator('.hr-timeline-filter').getByRole('button', { name: /^Alles/ }).click()
  await contact.getByLabel('Ook van de personen').uncheck()
  ok('zonder de personen: 3 items', (await contact.locator('.hr-item').count()) === 3)
  await contact.getByLabel('Ook van de personen').check()

  // Personen bij de organisatie, dan naar de persoon en terug
  await contact.getByRole('tab', { name: '1 persoon' }).click()
  ok('tabblad personen', (await contact.locator('.hr-people').innerText()).includes('Decaan'))
  await contact.locator('.hr-people .entry-row', { hasText: 'Imke van Gerven' }).click()
  await heading('Imke van Gerven')
  const person = await contact.innerText()
  ok('persoon: functie bij organisatie', person.includes('Decaan bij Summa College'))
  ok('persoon: notitie met "|6+" goed gelezen', person.includes('Gebeld over de arbeidsmarktscan.'))
  await recentRow('Imke van Gerven', '.on').waitFor()
  ok('Recent bekeken: Imke bovenaan, dan Summa', (await recent()).slice(0, 2).join(' | ') === 'Imke van Gerven | Summa College', (await recent()).join(' | '))
  await page.screenshot({ path: path.join(shots, 'highrise-persoon.png') })
  await contact.getByRole('button', { name: 'Vorige' }).click()
  await heading('Summa College')
  ok('Vorige: terug naar de organisatie', true)
  await contact.locator('.hr-item').first().getByRole('button', { name: 'Imke van Gerven' }).click()
  await heading('Imke van Gerven')
  await page.keyboard.press('Alt+ArrowLeft')
  await heading('Summa College')
  ok('Alt+←: terug', true)

  // ---------- Notities ----------
  await contact.getByLabel('Nieuwe notitie').fill('E2E: offerte besproken met de directie.\n\nVolgende week terugbellen.')
  await contact.getByRole('button', { name: 'Notitie toevoegen' }).click()
  await toast('Notitie toegevoegd.')
  await contact.locator('.hr-item').first().getByText('E2E: offerte besproken met de directie.').waitFor()
  const first = contact.locator('.hr-item').first()
  ok('notitie bovenaan, met naam en als eigen notitie', flat(await first.innerText()).includes(ME) && (await first.getAttribute('class')).includes('hr-item-team'), flat(await first.innerText()))
  ok('tijdlijn: nu 6 items', (await contact.locator('.hr-item').count()) === 6)
  ok('notitie als bestand in de gedeelde map', teamFiles().length === 1, teamFiles().join(', '))
  ok('notitie-bestand bevat de tekst', fs.readFileSync(path.join(teamDir, teamFiles()[0]), 'utf8').includes('offerte besproken'))
  // Bij de persoon, met Ctrl+Enter
  await contact.locator('.hr-item').nth(1).getByRole('button', { name: 'Imke van Gerven' }).click()
  await heading('Imke van Gerven')
  await contact.getByLabel('Nieuwe notitie').fill('E2E: Imke stuurt de planning.')
  await contact.getByLabel('Nieuwe notitie').press('Control+Enter')
  await contact.locator('.hr-item').first().getByText('E2E: Imke stuurt de planning.').waitFor()
  ok('notitie bij de persoon (Ctrl+Enter)', true)
  await page.screenshot({ path: path.join(shots, 'highrise-notitie.png') })
  await contact.locator('.hr-head-sub').getByRole('button', { name: 'Summa College' }).click()
  await heading('Summa College')
  ok('notitie van de persoon ook bij de organisatie', flat(await contact.locator('.hr-item').first().innerText()).includes('over Imke van Gerven'))

  // Laatste activiteit: de nieuwe notities bovenaan; eigen notitie verwijderen
  await go('Laatste activiteit')
  const feed = hrMain.locator('.hr-feed .hr-item')
  await feed.first().getByText('E2E: Imke stuurt de planning.').waitFor()
  ok('Laatste activiteit: nieuwste notitie bovenaan', (await feed.count()) === feed0 + 2, String(await feed.count()))
  await feed.first().getByRole('button', { name: 'Verwijderen' }).click()
  await confirm('Notitie verwijderen', 'Verwijderen')
  await feed.first().getByText('E2E: offerte besproken met de directie.').waitFor()
  ok('eigen notitie verwijderd', (await feed.count()) === feed0 + 1)
  ok('alleen eigen notities zijn te verwijderen', (await feed.getByRole('button', { name: 'Verwijderen' }).count()) === 1)

  // Een collega op een andere pc maakt een notitie (een nieuw bestand in de gedeelde map)
  const at = new Date().toISOString()
  fs.writeFileSync(
    path.join(teamDir, `${at.replace(/[:.]/g, '-')}_note_collega.json`),
    JSON.stringify({ v: 1, type: 'note', id: 'collega-1', at, by: 'Hans Smetsers', contactId: '1004', body: 'E2E: notitie van Hans.' })
  )
  await page.waitForTimeout(2200) // de gedeelde map wordt hooguit eens per twee seconden opnieuw gelezen
  await recentRow('Één & Ander B.V.').click()
  await heading('Één & Ander B.V.')
  const hans = contact.locator('.hr-item', { hasText: 'E2E: notitie van Hans.' })
  await hans.waitFor()
  ok('notitie van een collega zichtbaar, zonder Verwijderen', (await hans.innerText()).includes('Hans Smetsers') && (await hans.getByRole('button', { name: 'Verwijderen' }).count()) === 0)

  // ---------- Taken ----------
  await go('Taken')
  await hrMain.getByRole('heading', { name: 'Taken' }).waitFor()
  ok('nog geen taken', (await hrMain.innerText()).includes('Geen open taken'))
  const form = hrMain.locator('.hr-task-form')
  await form.getByLabel('Nieuwe taak').fill('E2E: offerte nabellen')
  await form.getByLabel('Voor wie').selectOption('Karin')
  await form.getByRole('button', { name: 'Taak toevoegen' }).click()
  ok('zonder organisatie: melding', (await form.locator('.notice').innerText()).includes('Kies de organisatie'))
  const staff = await form.getByLabel('Voor wie').locator('option:not([disabled])').allInnerTexts()
  ok('kiezen uit Jim, Hans, Karin, Jordy en Enzo', staff.join(',') === 'Jim,Hans,Karin,Jordy,Enzo', staff.join(','))
  await form.getByLabel('Organisatie').fill('summa')
  await form.getByRole('option', { name: /Summa College/ }).click()
  await form.locator('.hr-picked', { hasText: 'Summa College' }).waitFor()
  await form.getByLabel('Uiterlijk op').fill('2020-01-15')
  await form.getByRole('button', { name: 'Taak toevoegen' }).click()
  await toast('Taak voor Karin toegevoegd.')
  const task = hrMain.locator('.hr-task', { hasText: 'E2E: offerte nabellen' })
  await task.waitFor()
  ok('taak met organisatie en datum', flat(await task.innerText()).includes('Summa College') && (await task.locator('.hr-late').innerText()).startsWith('te laat'))
  ok('toegewezen aan Karin', (await task.getByLabel(/Toegewezen aan/).inputValue()) === 'Karin')
  await side.locator('.hr-side-item', { hasText: '1 te laat' }).waitFor()
  ok('menu: "1 te laat" bij Taken', true)
  await page.screenshot({ path: path.join(shots, 'highrise-taken.png') })

  // Taak vanaf de organisatiepagina
  await task.getByRole('button', { name: 'Summa College' }).click()
  await heading('Summa College')
  const box = contact.locator('.hr-box-tasks')
  ok('taak ook bij de organisatie', (await box.innerText()).includes('E2E: offerte nabellen'))
  await box.getByRole('button', { name: '+ Taak toevoegen over deze organisatie' }).click()
  ok('organisatie staat al vast', (await box.locator('.hr-task-about').innerText()).includes('Summa College'))
  await box.getByLabel('Nieuwe taak').fill('E2E: lesmateriaal sturen')
  await box.getByLabel('Voor wie').selectOption('Enzo')
  await box.getByRole('button', { name: 'Taak toevoegen' }).click()
  await box.locator('.hr-task', { hasText: 'E2E: lesmateriaal sturen' }).waitFor()
  ok('twee open taken bij de organisatie', (await box.locator('.hr-task').count()) === 2)
  await page.screenshot({ path: path.join(shots, 'highrise-organisatie-taken.png') })
  await box.getByLabel('Afgerond: E2E: lesmateriaal sturen').click() // (het vinkje verspringt pas als het bewaard is)
  await box.getByRole('button', { name: '1 afgerond' }).waitFor()
  ok('afvinken: naar afgerond', (await box.locator('.hr-task').count()) === 1)

  // In Taken: toewijzen aan iemand anders, filteren, afgerond, verwijderen
  await go('Taken')
  await hrMain.locator('.hr-task', { hasText: 'E2E: offerte nabellen' }).getByLabel(/Toegewezen aan/).selectOption('Jordy')
  await until(async () => (await hrMain.locator('.hr-task', { hasText: 'E2E: offerte nabellen' }).getByLabel(/Toegewezen aan/).inputValue()) === 'Jordy', 5000)
  await page.waitForTimeout(300)
  await hrMain.getByLabel('Taken van').selectOption('Karin')
  ok('Karin heeft geen taken meer', (await hrMain.innerText()).includes('Geen open taken voor Karin'))
  await hrMain.getByLabel('Taken van').selectOption('Jordy')
  ok('Jordy wel', (await hrMain.locator('.hr-task').allInnerTexts()).some((t) => t.includes('E2E: offerte nabellen')))
  await hrMain.getByLabel('Taken van').selectOption('')
  await hrMain.locator('.hr-task-filters').getByRole('button', { name: /^Afgerond/ }).click()
  ok('afgerond, met door wie', flat(await hrMain.locator('.hr-task').first().innerText()).includes(`afgerond door ${ME}`))
  await hrMain.locator('.hr-task-filters').getByRole('button', { name: /^Open/ }).click()
  await hrMain.getByRole('button', { name: 'Taak verwijderen: E2E: offerte nabellen' }).click()
  await confirm('Taak verwijderen', 'Verwijderen')
  await hrMain.getByText('Geen open taken.').waitFor()
  ok('taak verwijderd', (await side.locator('.hr-side-item', { hasText: 'te laat' }).count()) === 0)
  // 2 notities + 1 verwijderd + collega + 2 taken + afgevinkt + toegewezen + verwijderd
  ok('elke wijziging een eigen bestand', teamFiles().length === 9, teamFiles().join(', '))

  // ---------- Mailbox ----------
  await go('Mailbox')
  const mbox = hrMain.locator('.hr-mailbox')
  await mbox.getByRole('heading', { name: 'Mailbox koppelen' }).waitFor()
  ok('uitleg over inloggen bij Microsoft en de bcc-regel', flat(await mbox.innerText()).includes('Het dashboard ziet en bewaart je wachtwoord niet'))
  await mbox.getByLabel('E-mailadres van de mailbox').fill('geen-adres')
  await mbox.getByRole('button', { name: 'Koppelen' }).click()
  ok('ongeldig adres: melding', (await mbox.locator('.notice').innerText()).includes('geldig e-mailadres'))
  await mbox.getByLabel('E-mailadres van de mailbox').fill('E2E-test@example.com')
  await mbox.getByRole('button', { name: 'Koppelen' }).click()
  await mbox.getByRole('tab', { name: 'e2e-test@example.com' }).waitFor()
  const wv = mbox.locator('webview[partition="persist:mailbox-e2e-test-example-com"]')
  await wv.waitFor({ state: 'attached' })
  ok('mailbox in het dashboard (geen apart venster)', (await wv.getAttribute('src')).startsWith('https://outlook.office.com/mail/') && app.windows().length === 1)
  const guests = () =>
    app.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .filter((w) => w.getType() === 'webview')
        .map((w) => {
          const p = w.getLastWebPreferences() ?? {}
          return { node: !!p.nodeIntegration, sandbox: !!p.sandbox, preload: !!p.preload, iso: !!p.contextIsolation }
        })
    )
  await until(async () => (await guests()).length === 1, 10000)
  const g = await guests()
  ok('mailbox zonder toegang tot het dashboard', g.length === 1 && g.every((x) => !x.node && x.sandbox && !x.preload && x.iso), JSON.stringify(g))
  // Een webview met een andere sessie of een andere site wordt geweigerd
  await page.evaluate(() => {
    const w = document.createElement('webview')
    w.setAttribute('partition', 'persist:iets-anders')
    w.setAttribute('src', 'https://example.com/')
    w.id = 'e2e-vreemd'
    document.body.appendChild(w)
  })
  await page.waitForTimeout(1500)
  ok('vreemde webview geweigerd', (await guests()).length === 1, String((await guests()).length))
  await page.evaluate(() => document.getElementById('e2e-vreemd')?.remove())
  await page.screenshot({ path: path.join(shots, 'highrise-mailbox.png') })
  // Naar Contacten en terug: de mailbox blijft geladen
  await go('Contacten')
  ok('mailbox verborgen bij een ander onderdeel', (await mbox.getAttribute('class')).includes('is-hidden'))
  await go('Mailbox')
  ok('mailbox blijft geladen', (await mbox.locator('webview').count()) === 1)
  await mbox.getByRole('button', { name: 'Ontkoppelen' }).click()
  await confirm('Mailbox ontkoppelen', 'Ontkoppelen')
  await mbox.getByRole('heading', { name: 'Mailbox koppelen' }).waitFor()
  ok('ontkoppeld', (await mbox.locator('webview').count()) === 0 && !(await mbox.innerText()).includes('e2e-test@example.com'))

  // ---------- Altijd open ----------
  // Na vergrendelen en opnieuw inloggen staat alles er meteen, zonder opnieuw klaar te zetten
  const indexTime = fs.statSync(path.join(dataDir, 'index.bin')).mtimeMs
  await page.getByRole('button', { name: 'Vergrendelen' }).click()
  await login()
  await nav('Highrise')
  await side.waitFor()
  ok('na opnieuw inloggen meteen open', !(await main.innerText()).includes('wordt klaargezet'))
  ok('niet opnieuw klaargezet', fs.statSync(path.join(dataDir, 'index.bin')).mtimeMs === indexTime)
  ok('Recent bekeken onthouden', (await recent())[0] === 'Summa College', (await recent()).join(' | '))

  // Een nieuwe export in de map wordt vanzelf opgepikt
  const nieuw = writeExport(path.join(zoek, 'Nieuw'))
  await page.waitForTimeout(5500) // het menu kijkt hooguit eens per vijf seconden
  await nav('Documenten')
  await nav('Highrise')
  const klaar = await until(async () => (await overview()).includes(nieuw.csv))
  ok('nieuwe export vanzelf klaargezet', klaar && !fs.existsSync(`${dataDir}.oud`) && !fs.existsSync(`${dataDir}.nieuw`))
  await recentRow('Summa College').click()
  await heading('Summa College')
  ok(
    'notities en taken blijven na een nieuwe export',
    (await contact.locator('.hr-item').count()) === 6 && (await contact.locator('.hr-box-tasks').innerText()).includes('1 afgerond')
  )

  // De map is even niet bereikbaar (niet gesynchroniseerd, offline): Highrise blijft gewoon open, met de notities
  fs.renameSync(zoek, `${zoek}-weg`)
  await page.waitForTimeout(5500) // het menu kijkt hooguit eens per vijf seconden
  await nav('Documenten')
  await nav('Highrise')
  await side.waitFor()
  over = await overview()
  ok('map even weg: blijft open', over.includes(nieuw.csv) && !(await main.innerText()).includes('niet gevonden'))
  await recentRow('Summa College').click()
  await heading('Summa College')
  ok('map even weg: notities nog zichtbaar', (await contact.locator('.hr-item', { hasText: 'E2E: offerte besproken' }).count()) === 1)
  await contact.getByLabel('Nieuwe notitie').fill('E2E: dit kan nu niet bewaard worden')
  await contact.getByRole('button', { name: 'Notitie toevoegen' }).click()
  await contact.locator('.hr-composer .notice').waitFor()
  ok('map even weg: nieuwe notitie geeft een duidelijke melding', (await contact.locator('.hr-composer .notice').innerText()).includes('Synchroniseer'))
  ok('map even weg: geen lokale nepmap aangemaakt', !fs.existsSync(zoek))
  fs.renameSync(`${zoek}-weg`, zoek)

  // Dezelfde export op een andere plek (zoals van het bureaublad naar SharePoint): niet opnieuw klaarzetten, wel de plek bijwerken
  const voor = fs.statSync(path.join(dataDir, 'index.bin')).mtimeMs
  fs.cpSync(path.join(zoek, 'Nieuw'), path.join(zoek, 'Verplaatst'), { recursive: true, preserveTimestamps: true })
  fs.rmSync(path.join(zoek, 'Nieuw'), { recursive: true })
  await page.waitForTimeout(5500)
  await nav('Documenten')
  await nav('Highrise')
  over = await overview()
  ok('verplaatste export: nieuwe plek', over.includes(path.join(zoek, 'Verplaatst', 'contacts.csv')), over.slice(0, 300))
  ok('verplaatste export: niet opnieuw klaargezet', fs.statSync(path.join(dataDir, 'index.bin')).mtimeMs === voor)

  const log = fs.readFileSync(path.join(local, 'IcaresDashboard', 'logs', 'wijzigingen-personen.csv'), 'utf8')
  ok('klaarzetten in het logboek', (log.match(/Highrise-export klaargezet/g) ?? []).length === 2, log.split('\n').filter((l) => l.includes('Highrise')).join(' / '))
} catch (e) {
  fails++
  console.log('Afgebroken:', e.message.split('\n')[0])
  await page.screenshot({ path: path.join(shots, 'highrise-fout.png') }).catch(() => {})
} finally {
  await app.close()
  fs.rmSync(tmp, { recursive: true, force: true })
}
console.log(fails ? `${fails} fout(en)` : 'Alles in orde')
process.exit(fails ? 1 : 0)
