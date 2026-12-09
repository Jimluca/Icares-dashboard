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
// Testinbox (testmodus leest <mails>/inbox.json in plaats van IMAP)
const inboxBestand = path.join(mails, 'inbox.json')
fs.mkdirSync(mails, { recursive: true })
fs.writeFileSync(
  inboxBestand,
  JSON.stringify({
    koppen: [
      { uid: 11, van: 'Jan Jansen', vanAdres: 'jan@klant.test', onderwerp: 'Vraag over de licentie', datum: '2026-12-02T09:15:00.000Z', gelezen: false, bijlagen: true },
      { uid: 10, van: 'Nieuwsbrief', vanAdres: 'nieuws@voorbeeld.test', onderwerp: 'Nieuws in december', datum: '2026-12-01T08:00:00.000Z', gelezen: true, bijlagen: false }
    ],
    inhoud: {
      11: {
        van: 'Jan Jansen',
        vanAdres: 'jan@klant.test',
        aan: ['support@icares.nl'],
        cc: ['piet@klant.test'],
        antwoordAan: [],
        onderwerp: 'Vraag over de licentie',
        datum: '2026-12-02T09:15:00.000Z',
        tekst: 'Hoi,\n\nWanneer gaat de licentie in?\n\nJan',
        bijlagen: [{ deel: '2', naam: 'Contract.pdf', grootte: 17, type: 'application/pdf' }],
        messageId: '<vraag-1@klant.test>',
        references: '<eerder@klant.test>'
      },
      10: {
        van: 'Nieuwsbrief',
        vanAdres: 'nieuws@voorbeeld.test',
        aan: ['support@icares.nl'],
        cc: [],
        antwoordAan: [],
        onderwerp: 'Nieuws in december',
        datum: '2026-12-01T08:00:00.000Z',
        tekst: '',
        html: '<h1>Nieuws</h1><p>Lees <a href="https://example.com/nieuws">meer</a>.</p><img src="https://tracker.example/pixel.gif"><script>document.title="gehackt"</script>',
        bijlagen: []
      }
    },
    bijlagen: { '11/2': Buffer.from('%PDF-1.4 contract').toString('base64') }
  })
)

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
  const l = fs.existsSync(mails) ? fs.readdirSync(mails).filter((f) => f.endsWith('.json') && f !== 'inbox.json').sort() : []
  return l.length ? { ...JSON.parse(fs.readFileSync(path.join(mails, l.at(-1)), 'utf8')), aantal: l.length, eml: fs.readFileSync(path.join(mails, l.at(-1).replace('.json', '.eml')), 'utf8') } : null
}
const wachtOpMail = async (aantal) => {
  for (let i = 0; i < 50 && (laatsteMail()?.aantal ?? 0) < aantal; i++) await page.waitForTimeout(100)
  return laatsteMail()
}

try {
  await page.getByLabel('Wachtwoord', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Inloggen' }).click()
  await page.getByRole('heading', { name: /^Welkom/ }).waitFor()

  // Menu > Mails > Support, dan de knop Nieuwe mail op die pagina
  const naarMail = async (naam = 'Support') => {
    await page.locator('.sidebar .nav-section[aria-label="Mails"] .nav-item', { hasText: naam }).click()
    await main.getByRole('heading', { name: 'Mail', exact: true }).waitFor()
  }
  const nieuweMail = async (naam = 'Support') => {
    await naarMail(naam)
    await main.getByRole('button', { name: 'Nieuwe mail' }).click()
    await venster.getByRole('heading', { name: 'Nieuwe mail' }).waitFor()
  }

  // 1. Nieuwe mail (pagina Mail): alleen support@ uit de kluis
  await nieuweMail()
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
  // facturen@ staat niet in de testkluis: die kan ook zelf gekoppeld worden (support@ wel, dus die niet)
  ok('+ biedt de vijf medewerkeradressen en facturen@', koppelOpties === 'hans@icares.nl|karin@icares.nl|jordy@icares.nl|enzo@icares.nl|jim-luca@icares.com|facturen@icares.nl', koppelOpties)
  await koppelAdres.selectOption('jim-luca@icares.com')
  await paneel.getByLabel('Wachtwoord van deze mailbox').fill('nep-wachtwoord-jim')
  await page.screenshot({ path: path.join(shots, 'mail-koppelen.png') })
  await paneel.getByRole('button', { name: 'Koppelen' }).click()
  await page.getByText('jim-luca@icares.com is gekoppeld').waitFor()
  await van.locator('option', { hasText: 'jim-luca@icares.com' }).waitFor({ state: 'attached' })
  ok('na koppelen: support@ en jim@, jim@ gekozen', (await opties()) === 'support@icares.nl|jim-luca@icares.com' && (await van.locator('option:checked').innerText()) === 'jim-luca@icares.com', await opties())
  const mailJson = fs.readFileSync(path.join(tmp, 'mail.json'), 'utf8')
  ok('mail.json: koppeling bewaard, wachtwoord niet leesbaar', mailJson.includes('"adres": "jim-luca@icares.com"') && !mailJson.includes('nep-wachtwoord-jim'))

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
  ok('losse mail: van jim@, ontvangers, onderwerp en bijlage', m?.van === 'jim-luca@icares.com' && m.ontvangers.join(',') === 'klant@voorbeeld.test,piet@voorbeeld.test,archief@icares.test' && m.onderwerp === 'Kennismaking' && m.bijlagen.join(',') === 'Brochure Icares.pdf', JSON.stringify(m))
  ok('losse mail: tekst met handtekening', !!m && m.eml.includes('Leuk je gesproken te hebben.') && m.eml.includes('Test medewerker'))
  ok('venster is dicht na versturen', !(await venster.isVisible()))

  // 2. De pagina Mail kent jim@ nu ook (zonder te herladen); Nieuwe mail neemt de mailbox van de pagina
  const paginaBox = main.getByLabel('Mailbox', { exact: true })
  await paginaBox.locator('option', { hasText: 'jim-luca@icares.com' }).waitFor({ state: 'attached' })
  ok('pagina Mail: jim@ verschijnt na koppelen', (await paginaBox.locator('option').allInnerTexts()).join('|') === 'support@icares.nl|jim-luca@icares.com')
  await paginaBox.selectOption({ label: 'jim-luca@icares.com' })
  await main.getByRole('button', { name: 'Nieuwe mail' }).click()
  await venster.getByRole('heading', { name: 'Nieuwe mail' }).waitFor()
  await van.locator('option', { hasText: 'jim-luca@icares.com' }).waitFor({ state: 'attached' })
  ok('Nieuwe mail: de mailbox van de pagina staat klaar', (await van.locator('option:checked').innerText()) === 'jim-luca@icares.com')
  await venster.getByRole('button', { name: 'E-mailadres koppelen' }).click()
  ok('+ biedt jim@ niet nog een keer', !(await venster.locator('.mail-paneel select').locator('option').allInnerTexts()).includes('jim-luca@icares.com'))
  await venster.locator('.mail-paneel').getByRole('button', { name: 'Annuleren' }).click()
  await venster.getByRole('button', { name: 'Handtekening voor jim-luca@icares.com instellen' }).click()
  await venster.getByLabel(/Handtekening voor jim-luca@icares.com/).fill('Groet,\nTest medewerker\nIcares B.V.')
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
  ok('licentie: laatst verstuurd vanaf jim@ (annuleren onthoudt geen keuze)', (await van.locator('option:checked').innerText()) === 'jim-luca@icares.com')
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
  ok('licentiemail: van jim@, aan de klant, met het Word-bestand', m?.van === 'jim-luca@icares.com' && m.ontvangers.join(',') === 'factuur@arbotaal.test' && m.bijlagen.length === 1 && /^Licentieovk_IPStandaard_Arbotaal B\.V\._.*\.docx$/.test(m.bijlagen[0]), JSON.stringify(m))
  ok('naar WeFact gingen alleen leesacties', wefact.aanvragen.every((a) => ['debtor:list', 'debtor:show'].includes(`${a.controller}:${a.action}`)))

  // 4. Ontkoppelen: daarna weer alleen support@ (via Jim in het menu Mails)
  await nieuweMail('Jim')
  await van.locator('option', { hasText: 'jim-luca@icares.com' }).waitFor({ state: 'attached' })
  page.once('dialog', (d) => void d.accept())
  await venster.getByRole('button', { name: 'jim-luca@icares.com ontkoppelen' }).click()
  await page.getByText('jim-luca@icares.com is ontkoppeld').waitFor()
  await van.locator('option', { hasText: 'jim-luca@icares.com' }).waitFor({ state: 'detached' })
  ok('na ontkoppelen: alleen support@, en die is gekozen', (await opties()) === 'support@icares.nl' && (await van.locator('option:checked').innerText()) === 'support@icares.nl', await opties())
  ok('mail.json: geen koppeling meer', Object.values(JSON.parse(fs.readFileSync(path.join(tmp, 'mail.json'), 'utf8')).koppelingen).every((l) => l.length === 0))
  await venster.getByRole('button', { name: 'Annuleren' }).click()

  // 5. Pagina Mail: inbox van support@, lezen, bijlage opslaan, beantwoorden, allen beantwoorden, doorsturen, HTML-mail
  const verzoeken = []
  page.on('request', (r) => verzoeken.push(r.url()))
  await page.locator('.sidebar .nav-section[aria-label="Mails"] .nav-item', { hasText: 'Support' }).click()
  await main.getByRole('heading', { name: 'Mail', exact: true }).waitFor()
  const lijst = main.getByRole('region', { name: 'Inbox' })
  const lees = main.getByRole('region', { name: 'Geopende mail' })
  await lijst.getByText('Vraag over de licentie').waitFor()
  ok('inbox: 2 mails, 1 ongelezen (vet)', (await lijst.locator('.mail-item').count()) === 2 && (await lijst.innerText()).includes('1 ongelezen') && (await lijst.locator('.mail-item.ongelezen').count()) === 1)
  await lijst.locator('.mail-item', { hasText: 'Vraag over de licentie' }).click()
  await lees.getByText('Wanneer gaat de licentie in?').waitFor()
  const gelezen = JSON.parse(fs.readFileSync(inboxBestand, 'utf8')).koppen.find((k) => k.uid === 11).gelezen
  ok('mail geopend en als gelezen gemarkeerd', gelezen && (await lijst.innerText()).includes('0 ongelezen'))
  const opgeslagen = path.join(tmp, 'Contract-opgeslagen.pdf')
  await app.evaluate(({ dialog }, p) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: p })
  }, opgeslagen)
  await lees.getByRole('button', { name: /Contract\.pdf/ }).click()
  await page.getByText(/^Opgeslagen: /).waitFor()
  ok('bijlage opgeslagen', fs.existsSync(opgeslagen) && fs.readFileSync(opgeslagen, 'utf8') === '%PDF-1.4 contract')
  await page.screenshot({ path: path.join(shots, 'mail-inbox.png') })

  const veld = (label) => venster.locator('label.field', { has: page.locator(`span:text-is("${label}")`) }).locator('input')
  await lees.getByRole('button', { name: 'Beantwoorden', exact: true }).click()
  await venster.getByRole('heading', { name: 'Mail versturen' }).waitFor()
  await van.locator('option', { hasText: 'support@icares.nl' }).waitFor({ state: 'attached' })
  const citaat = await venster.locator('.mail-citaat pre').innerText()
  ok(
    'beantwoorden: aan Jan, Re:, citaat, vanaf support@',
    (await veld('Aan').inputValue()) === 'jan@klant.test' && (await veld('Onderwerp').inputValue()) === 'Re: Vraag over de licentie' && citaat.includes('> Wanneer gaat de licentie in?') && (await van.locator('option:checked').innerText()) === 'support@icares.nl',
    citaat
  )
  await tekst.fill(`Beste Jan,\n\nPer 1 januari.\n\n${await tekst.inputValue()}`)
  await page.screenshot({ path: path.join(shots, 'mail-antwoord.png') })
  await versturen.click()
  await page.getByText(/Mail verstuurd naar jan@klant\.test/).waitFor()
  m = await wachtOpMail(3)
  ok(
    'antwoord verstuurd: tekst, handtekening, citaat en In-Reply-To/References',
    m?.onderwerp === 'Re: Vraag over de licentie' &&
      m.eml.includes('Per 1 januari.') &&
      m.eml.indexOf('Per 1 januari.') < m.eml.indexOf('> Wanneer gaat de licentie in?') &&
      /^In-Reply-To: <vraag-1@klant\.test>/m.test(m.eml) &&
      /^References: <eerder@klant\.test> <vraag-1@klant\.test>/m.test(m.eml),
    m?.eml.slice(0, 400)
  )

  await lees.getByRole('button', { name: 'Allen beantwoorden' }).click()
  await venster.getByRole('heading', { name: 'Mail versturen' }).waitFor()
  ok('allen beantwoorden: Jan in Aan, Piet in Cc, support@ niet', (await veld('Aan').inputValue()) === 'jan@klant.test' && (await veld('Cc').inputValue()) === 'piet@klant.test')
  await venster.getByRole('button', { name: 'Annuleren' }).click()

  await lees.getByRole('button', { name: 'Doorsturen' }).click()
  await venster.getByRole('heading', { name: 'Mail versturen' }).waitFor()
  await venster.getByText('Contract.pdf').waitFor()
  ok('doorsturen: Fw:, bijlage aangevinkt', (await veld('Onderwerp').inputValue()) === 'Fw: Vraag over de licentie' && (await venster.locator('.mail-bijlagen label', { hasText: 'Contract.pdf' }).locator('input').isChecked()))
  await veld('Aan').fill('collega@icares.test')
  await versturen.click()
  await page.getByText(/Mail verstuurd naar collega@icares\.test/).waitFor()
  m = await wachtOpMail(4)
  ok('doorgestuurd met bijlage en oorspronkelijk bericht', m?.bijlagen.join(',') === 'Contract.pdf' && m.eml.includes('Doorgestuurd bericht'), JSON.stringify(m?.bijlagen))

  await lijst.locator('.mail-item', { hasText: 'Nieuws in december' }).click()
  const frame = lees.locator('iframe.mail-html')
  await frame.waitFor()
  await frame.contentFrame().locator('h1').waitFor()
  ok('HTML-mail in een afgeschermd venster (geen scripts)', (await frame.getAttribute('sandbox')) === 'allow-popups allow-popups-to-escape-sandbox' && (await frame.contentFrame().locator('h1').innerText()) === 'Nieuws' && (await page.title()) !== 'gehackt')
  await page.waitForTimeout(300)
  ok('geen afbeeldingen van internet geladen (volgpixel)', !verzoeken.some((u) => u.includes('tracker.example')), verzoeken.filter((u) => !u.startsWith('http://localhost') && !u.startsWith('file:')).join(', '))
  await page.screenshot({ path: path.join(shots, 'mail-html.png') })

  // 6. Auditlog: wel van/aan/onderwerp en koppelen, niet de tekst of het wachtwoord
  const log = path.join(tmp, 'local', 'IcaresDashboard', 'logs', 'wijzigingen-personen.csv')
  const regels = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : ''
  ok(
    'auditlog: 4× mail verstuurd, gekoppeld en ontkoppeld, zonder tekst of wachtwoord',
    (regels.match(/mail verstuurd/g) ?? []).length === 4 && regels.includes('mailadres gekoppeld') && regels.includes('mailadres ontkoppeld') && !regels.includes('Leuk je gesproken') && !regels.includes('nep-wachtwoord'),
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
