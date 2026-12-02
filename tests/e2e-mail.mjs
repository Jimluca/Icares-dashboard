// End-to-end: mailen via een Combell-mailbox uit de kluis (Nieuwe mail, offerte/licentie mailen naar de klant).
//   npm run e2e:mail
// Raakt de echte kluis, instellingen, SharePoint, WeFact en mailserver niet: alles staat in een tijdelijke map en in de
// testmodus komen mails als .eml/.json in een map in plaats van verstuurd te worden.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import PizZip from 'pizzip'
import { _electron as electron } from 'playwright'
import { startFakeWefact, TEST_SLEUTEL } from './fake-wefact.mjs'

const root = path.resolve(import.meta.dirname, '..')
const PASSWORD = 'test-wachtwoord-e2e-123'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-'))
const shots = path.join(root, 'test-output')
fs.mkdirSync(shots, { recursive: true })

// Testkluis: WeFact-sleutel voor de nep-WeFact, support@ en nog een mailbox die NIET in de lijst mag (geen echte wachtwoorden)
execFileSync(
  process.execPath,
  [
    path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
    path.join(root, 'tests', 'helpers', 'test-vault.ts'),
    path.join(tmp, 'vault.json'),
    PASSWORD,
    JSON.stringify([
      { title: 'WeFact API', password: TEST_SLEUTEL },
      { title: 'Combell Control Panel support@icares.nl', username: 'support@icares.nl', password: 'nep-beheer' },
      { title: 'support@icares.nl webmail', username: 'support@icares.nl', password: 'nep-1' },
      { title: 'Combell – info@icares.test', username: 'info@icares.test', password: 'nep-2', urls: ['https://webmail.mailprotect.be'] }
    ])
  ],
  { stdio: 'inherit' }
)
const sales = path.join(tmp, 'sales')
fs.mkdirSync(path.join(sales, '02 Prijslijsten'), { recursive: true })
fs.mkdirSync(path.join(sales, '01 Klanten', 'Icares Professional', '01 Marktgerichte versie'), { recursive: true })
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ salesRoot: sales }))
const sjablonen = path.join(sales, '04 Offertes en contracten', 'Dashboard-sjablonen')
fs.mkdirSync(sjablonen, { recursive: true })
const docx = (alineas) => {
  const zip = new PizZip()
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${alineas.map((t) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`)
  return zip.generate({ type: 'nodebuffer' })
}
fs.writeFileSync(path.join(sjablonen, 'licentie-ip-standaard.docx'), docx(['Licentie voor «Klant», t.a.v. «Aan»', 'Totaal € «Totaal»']))
fs.writeFileSync(path.join(sjablonen, 'algemeen-offerte.docx'), docx(['Offerte «Product» voor «Klant»', 'Totaal incl. BTW € «Totaal_incl»']))
const mails = path.join(tmp, 'mails')
const losBestand = path.join(tmp, 'Brochure Icares.pdf')
fs.writeFileSync(losBestand, '%PDF-1.4 brochure')

const wefact = await startFakeWefact()
const app = await electron.launch({
  args: [path.join(root, 'out', 'main', 'index.js')],
  env: {
    ...process.env,
    ICARES_VAULT: path.join(tmp, 'vault.json'),
    ICARES_SETTINGS: path.join(tmp, 'settings.json'),
    ICARES_USERDATA: path.join(tmp, 'userdata'),
    ICARES_WEFACT_URL: wefact.url,
    ICARES_GEEN_PDF: '1',
    ICARES_MAIL_MAP: mails,
    // Auditlog in de testmap, niet in het echte logboek van deze pc
    LOCALAPPDATA: path.join(tmp, 'local')
  }
})
// De bestandskiezer van Windows vervangen: kies altijd het losse testbestand
await app.evaluate(({ dialog }, bestand) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [bestand] })
}, losBestand)
const page = await app.firstWindow()
await page.setViewportSize({ width: 1280, height: 900 })
let fails = 0
const ok = (n, c, x = '') => {
  if (!c) fails++
  console.log(`${c ? 'OK  ' : 'FOUT'} ${n}${x ? ` (${x})` : ''}`)
}
const main = page.locator('main')
const venster = page.getByRole('dialog')
const kies = (label, waarde) => main.locator('label.field').filter({ has: page.locator(`span:text-is("${label}")`) }).locator('select').selectOption(waarde)
/** De laatst geschreven testmail (.json). */
const laatsteMail = () => {
  const l = fs.existsSync(mails) ? fs.readdirSync(mails).filter((f) => f.endsWith('.json')).sort() : []
  return l.length ? { ...JSON.parse(fs.readFileSync(path.join(mails, l.at(-1)), 'utf8')), aantal: l.length, eml: fs.readFileSync(path.join(mails, l.at(-1).replace('.json', '.eml')), 'utf8') } : null
}
const wachtOpMail = async (aantal) => {
  for (let i = 0; i < 50 && (laatsteMail()?.aantal ?? 0) < aantal; i++) await page.waitForTimeout(100)
  return laatsteMail()
}

try {
  await page.getByLabel('Wachtwoord', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Inloggen' }).click()
  await page.getByRole('heading', { name: 'Documenten' }).waitFor()

  // 1. Nieuwe mail vanuit het menu: alleen support@ uit de kluis
  await page.locator('nav').getByRole('button', { name: 'Nieuwe mail' }).click()
  await venster.getByRole('heading', { name: 'Nieuwe mail' }).waitFor()
  const van = venster.getByLabel('Van', { exact: true })
  const opties = async () => (await van.locator('option').allInnerTexts()).join('|')
  await van.locator('option', { hasText: 'support@icares.nl' }).waitFor({ state: 'attached' })
  ok('Van: alleen support@ (andere mailboxen in de kluis niet)', (await opties()) === 'support@icares.nl', await opties())
  const tekst = venster.locator('label.field', { has: page.locator('span:text-is("Tekst")') }).locator('textarea')
  ok('standaardhandtekening staat in de tekst', (await tekst.inputValue()).trim() === 'Met vriendelijke groet,\n\nTest medewerker', JSON.stringify(await tekst.inputValue()))
  const versturen = venster.getByRole('button', { name: 'Versturen' })
  ok('versturen kan pas met Aan en Onderwerp', await versturen.isDisabled())

  // Eigen adres koppelen met de +
  await venster.getByRole('button', { name: 'E-mailadres koppelen' }).click()
  const paneel = venster.locator('.mail-paneel')
  const koppelAdres = paneel.locator('select')
  const koppelOpties = (await koppelAdres.locator('option').allInnerTexts()).join('|')
  ok('+ biedt de vijf medewerkeradressen', koppelOpties === 'hans@icares.nl|karin@icares.nl|jordy@icares.nl|enzo@icares.nl|jim@icares.nl', koppelOpties)
  await koppelAdres.selectOption('jim@icares.nl')
  await paneel.getByLabel('Wachtwoord van deze mailbox').fill('nep-wachtwoord-jim')
  await page.screenshot({ path: path.join(shots, 'mail-koppelen.png') })
  await paneel.getByRole('button', { name: 'Koppelen' }).click()
  await page.getByText('jim@icares.nl is gekoppeld').waitFor()
  await van.locator('option', { hasText: 'jim@icares.nl' }).waitFor({ state: 'attached' })
  ok('na koppelen: support@ en jim@, jim@ gekozen', (await opties()) === 'support@icares.nl|jim@icares.nl' && (await van.locator('option:checked').innerText()) === 'jim@icares.nl', await opties())
  const mailJson = fs.readFileSync(path.join(tmp, 'mail.json'), 'utf8')
  ok('mail.json: koppeling bewaard, wachtwoord niet leesbaar', mailJson.includes('"adres": "jim@icares.nl"') && !mailJson.includes('nep-wachtwoord-jim'))

  await venster.getByLabel('Aan').fill('klant@voorbeeld.test; Piet <piet@voorbeeld.test>')
  await venster.getByRole('button', { name: 'Cc / Bcc toevoegen' }).click()
  await venster.getByLabel('Bcc').fill('archief@icares.test')
  await venster.getByLabel('Onderwerp').fill('Kennismaking')
  await tekst.fill(`Beste Jan,\n\nLeuk je gesproken te hebben.\n\n${await tekst.inputValue()}`)
  await venster.getByRole('button', { name: 'Bestand toevoegen…' }).click()
  await venster.getByText('Brochure Icares.pdf').waitFor()
  // Versturen staat bovenaan en blijft zichtbaar als je naar beneden scrolt
  await venster.locator('.modal-body').evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await page.waitForTimeout(100)
  const knop = await versturen.boundingBox()
  const kop = await venster.locator('.modal-head').boundingBox()
  ok('Versturen in de titelbalk, ook na scrollen zichtbaar', !!knop && !!kop && knop.y >= kop.y && knop.y + knop.height <= kop.y + kop.height, JSON.stringify({ knop, kop }))
  await page.screenshot({ path: path.join(shots, 'mail-nieuw.png') })

  // Sluiten zonder versturen vraagt eerst om bevestiging (weigeren: venster blijft)
  page.once('dialog', (d) => void d.dismiss())
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  ok('Escape met een half geschreven mail: eerst bevestigen', await venster.isVisible())

  await versturen.click()
  await page.getByText(/Mail verstuurd naar klant@voorbeeld\.test, piet@voorbeeld\.test, archief@icares\.test · kopie staat in Verzonden/).waitFor()
  let m = await wachtOpMail(1)
  ok('losse mail: van jim@, ontvangers, onderwerp en bijlage', m?.van === 'jim@icares.nl' && m.ontvangers.join(',') === 'klant@voorbeeld.test,piet@voorbeeld.test,archief@icares.test' && m.onderwerp === 'Kennismaking' && m.bijlagen.join(',') === 'Brochure Icares.pdf', JSON.stringify(m))
  ok('losse mail: tekst met handtekening', !!m && m.eml.includes('Leuk je gesproken te hebben.') && m.eml.includes('Test medewerker'))
  ok('venster is dicht na versturen', !(await venster.isVisible()))

  // 2. Handtekening instellen; daarna onthouden (laatste mailbox = jim@)
  await page.locator('nav').getByRole('button', { name: 'Nieuwe mail' }).click()
  await van.locator('option', { hasText: 'jim@icares.nl' }).waitFor({ state: 'attached' })
  ok('laatst gekozen mailbox staat weer klaar', (await van.locator('option:checked').innerText()) === 'jim@icares.nl')
  await venster.getByRole('button', { name: 'E-mailadres koppelen' }).click()
  ok('+ biedt jim@ niet nog een keer', !(await venster.locator('.mail-paneel select').locator('option').allInnerTexts()).includes('jim@icares.nl'))
  await venster.locator('.mail-paneel').getByRole('button', { name: 'Annuleren' }).click()
  await venster.getByRole('button', { name: 'Handtekening voor jim@icares.nl instellen' }).click()
  await venster.getByLabel(/Handtekening voor jim@icares\.nl/).fill('Groet,\nTest medewerker\nIcares B.V.')
  await venster.getByRole('button', { name: 'Handtekening opslaan' }).click()
  await page.waitForFunction(() => (document.querySelector('[role=dialog] textarea')?.value ?? '').includes('Icares B.V.'))
  ok('nieuwe handtekening in de tekst', (await tekst.inputValue()) === 'Groet,\nTest medewerker\nIcares B.V.', JSON.stringify(await tekst.inputValue()))
  await van.selectOption({ label: 'support@icares.nl' })
  ok('andere mailbox: andere handtekening', (await tekst.inputValue()) === 'Met vriendelijke groet,\n\nTest medewerker', JSON.stringify(await tekst.inputValue()))
  await venster.getByRole('button', { name: 'Annuleren' }).click()
  ok('annuleren zonder wijzigingen: venster meteen dicht', !(await venster.isVisible()))

  // 3. Offertes & licenties: licentie maken en mailen naar de klant
  await page.locator('nav').getByRole('button', { name: 'Offertes & licenties' }).click()
  await main.getByRole('heading', { name: 'Offertes & licenties' }).waitFor()
  await kies('Jaar', '2026')
  await kies('Product', 'ip-standaard')
  await main.getByLabel('Zoek de klant in WeFact').fill('arbo')
  await main.getByRole('button', { name: 'Zoeken' }).click()
  await main.locator('.debiteur', { hasText: 'Arbotaal B.V.' }).click()
  await main.getByText('WeFact DB10007').waitFor()
  await main.getByLabel('Tweede t.a.v. (optioneel)').fill('P. Pieters')

  // Knopje Mailen bij het e-mailadres van de klant
  await main.getByRole('button', { name: 'Mailen', exact: true }).click()
  await venster.getByRole('heading', { name: 'Nieuwe mail' }).waitFor()
  ok('Mailen bij de klant: Aan is ingevuld', (await venster.getByLabel('Aan').inputValue()) === 'factuur@arbotaal.test')
  await venster.getByRole('button', { name: 'Annuleren' }).click()

  await main.getByRole('button', { name: 'Licentie maken' }).click()
  await main.getByText(/Licentie opgeslagen/).waitFor()
  await main.getByRole('button', { name: 'Mailen naar klant' }).click()
  await venster.getByRole('heading', { name: 'Mail versturen' }).waitFor()
  await page.waitForFunction(() => (document.querySelector('[role=dialog] textarea')?.value ?? '').includes('Icares B.V.'))
  ok('licentie: laatst verstuurd vanaf jim@ (annuleren onthoudt geen keuze)', (await van.locator('option:checked').innerText()) === 'jim@icares.nl')
  ok('licentie: Aan = factuuradres', (await venster.getByLabel('Aan').inputValue()) === 'factuur@arbotaal.test')
  ok('licentie: onderwerp', (await venster.getByLabel('Onderwerp').inputValue()) === 'Licentie Icares Professional Standaard – Arbotaal B.V.')
  const lic = await tekst.inputValue()
  ok('licentie: aanhef met beide t.a.v., tekst en handtekening', lic.startsWith('Beste J. Jansen en P. Pieters,\n\nHierbij ontvangt u de licentie voor Icares Professional Standaard, met ingang van') && lic.endsWith('Groet,\nTest medewerker\nIcares B.V.'), JSON.stringify(lic))
  const wordBijlage = venster.locator('.mail-bijlagen label', { hasText: /^.*Licentieovk_IPStandaard_Arbotaal B\.V\._.*\.docx/ })
  ok('licentie: Word aangevinkt (geen PDF in de testmodus)', await wordBijlage.locator('input').isChecked())
  await page.screenshot({ path: path.join(shots, 'mail-licentie.png') })
  await venster.getByRole('button', { name: 'Versturen' }).click()
  await page.getByText(/Mail verstuurd naar factuur@arbotaal\.test/).waitFor()
  m = await wachtOpMail(2)
  ok('licentiemail: van jim@, aan de klant, met het Word-bestand', m?.van === 'jim@icares.nl' && m.ontvangers.join(',') === 'factuur@arbotaal.test' && m.bijlagen.length === 1 && /^Licentieovk_IPStandaard_Arbotaal B\.V\._.*\.docx$/.test(m.bijlagen[0]), JSON.stringify(m))
  ok('naar WeFact gingen alleen leesacties', wefact.aanvragen.every((a) => ['debtor:list', 'debtor:show'].includes(`${a.controller}:${a.action}`)))

  // 4. Ontkoppelen: daarna weer alleen support@
  await page.locator('nav').getByRole('button', { name: 'Nieuwe mail' }).click()
  await van.locator('option', { hasText: 'jim@icares.nl' }).waitFor({ state: 'attached' })
  page.once('dialog', (d) => void d.accept())
  await venster.getByRole('button', { name: 'jim@icares.nl ontkoppelen' }).click()
  await page.getByText('jim@icares.nl is ontkoppeld').waitFor()
  await van.locator('option', { hasText: 'jim@icares.nl' }).waitFor({ state: 'detached' })
  ok('na ontkoppelen: alleen support@, en die is gekozen', (await opties()) === 'support@icares.nl' && (await van.locator('option:checked').innerText()) === 'support@icares.nl', await opties())
  ok('mail.json: geen koppeling meer', Object.values(JSON.parse(fs.readFileSync(path.join(tmp, 'mail.json'), 'utf8')).koppelingen).every((l) => l.length === 0))
  await venster.getByRole('button', { name: 'Annuleren' }).click()

  // 5. Auditlog: wel van/aan/onderwerp en koppelen, niet de tekst of het wachtwoord
  const log = path.join(tmp, 'local', 'IcaresDashboard', 'logs', 'wijzigingen-personen.csv')
  const regels = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : ''
  ok(
    'auditlog: 2× mail verstuurd, gekoppeld en ontkoppeld, zonder tekst of wachtwoord',
    (regels.match(/mail verstuurd/g) ?? []).length === 2 && regels.includes('mailadres gekoppeld') && regels.includes('mailadres ontkoppeld') && !regels.includes('Leuk je gesproken') && !regels.includes('nep-wachtwoord'),
    regels ? '' : 'geen logbestand in de testmap'
  )
} catch (e) {
  fails++
  console.log('Afgebroken:', e.message.split('\n')[0])
  await page.screenshot({ path: path.join(shots, 'mail-fout.png') }).catch(() => {})
} finally {
  await app.close()
  await wefact.close()
  fs.rmSync(tmp, { recursive: true, force: true })
}
console.log(fails ? `${fails} fout(en)` : 'Alles in orde')
process.exit(fails ? 1 : 0)
