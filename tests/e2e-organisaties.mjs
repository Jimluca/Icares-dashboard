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
    org(400, 'Icares Marktscan', 'solo'),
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
  ],
  mensen: [
    { orgId: 10, id: 501, rol: 'organization manager', status: 'active', naam: 'Anna de Vries', email: 'anna@albeda.test', aangemaakt: '2020-01-01', laatstIngelogd: dit, clienten: 3 },
    { orgId: 10, id: 502, rol: 'professional', status: 'active', naam: 'Piet Pro', email: 'piet@albeda.test', aangemaakt: '2021-01-01', laatstIngelogd: null, clienten: 12 },
    { orgId: 10, id: 503, rol: 'professional', status: 'inactive', naam: 'Oud Prof', email: 'oud@albeda.test', aangemaakt: '2019-01-01', laatstIngelogd: null, clienten: 0 }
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
  ok('tabjes met aantallen; Icares-organisaties verborgen (geen tabje Overig)',
    (await tab('Onderwijs').innerText()).includes('(1)') && (await tab('Professional').innerText()).includes('(3)') && (await tab('Overig').count()) === 0,
    `${await tab('Onderwijs').innerText()} / ${await tab('Professional').innerText()} / Overig: ${await tab('Overig').count()}`)
  ok('onderwijs: Albeda (via de klantmap)', JSON.stringify(await namen()) === '["Albeda"]', JSON.stringify(await namen()))
  const albedaRij = main.locator('tr', { has: page.getByRole('button', { name: 'Albeda' }) })
  const albeda = (await albedaRij.innerText()).replace(/\s+/g, ' ')
  ok('Albeda: 230 cliënten, t.o.v. vorig jaar, 200 afgenomen, 30 te veel → € 150,00',
    albeda.includes('230') && albeda.includes(`t.o.v. ${Y - 1}`) && albeda.includes(`licentiejaar ${Y}`) && albeda.includes(' 200 ') && albeda.includes('30 te veel → € 150,00'), albeda)
  await page.screenshot({ path: path.join(shots, 'organisaties-lijst.png') })

  await tab('Professional').click()
  ok('professional: A–Z', JSON.stringify(await namen()) === '["Coach Solo","MEE Noord","Zorg BV"]', JSON.stringify(await namen()))
  const zorg = await main.locator('tr', { has: page.getByRole('button', { name: 'Zorg BV' }) }).innerText()
  ok('Zorg BV: IP Standaard, 50 te veel → € 250,00', zorg.includes('IP Standaard') && zorg.includes('50 te veel → € 250,00'), zorg.replace(/\s+/g, ' '))
  ok('Coach Solo: afgenomen onbekend', (await main.locator('tr', { has: page.getByRole('button', { name: 'Coach Solo' }) }).innerText()).includes('afgenomen onbekend'))
  const mee = (await main.locator('tr', { has: page.getByRole('button', { name: 'MEE Noord' }) }).innerText()).replace(/\s+/g, ' ')
  ok('MEE Noord: mag 100 gebruiken, nog 80 over', mee.includes(' 100 ') && mee.includes('nog 80 over'), mee)
  ok('kolom "Mag gebruiken" en tijdstip van bijwerken', (await main.locator('thead').innerText()).includes('Mag gebruiken') && /Bijgewerkt om \d{2}:\d{2}/.test(await main.innerText()))

  await main.getByLabel('Ook Icares en demo’s').check()
  await tab('Overig').click()
  ok('met vinkje: Icares en Icares Marktscan onder Overig', JSON.stringify(await namen()) === '["Icares","Icares Marktscan"]', JSON.stringify(await namen()))
  await main.getByLabel('Ook Icares en demo’s').uncheck()
  await tab('Professional').click()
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
  ok('tegels: cliënten nu, professionals nu, professionals vorig, cliënten vorig (helemaal rechts)',
    tegels[0].includes(`Nieuwe cliënten in ${Y}`) && tegels[0].includes('230') && tegels[0].includes('+50') && tegels[0].includes(`t.o.v. ${Y - 1}`) &&
      tegels[1].includes('Professionals op') && tegels[1].includes('(vandaag)') && tegels[1].includes('2') &&
      tegels[2].includes(`Professionals op 31-12-${Y - 1}`) &&
      tegels[3].includes(`Nieuwe cliënten in ${Y - 1}`) && tegels[3].includes('180'),
    tegels.join(' | ').replace(/\s+/g, ' '))
  ok('pakket nog niet ingevuld', (await main.locator('.org-feiten').innerText()).includes('nog niet ingevuld'))

  // Mensen: alleen actieve, met vinkje ook de rest
  const mensen = () => main.locator('section[aria-label="Mensen"]')
  const m1 = (await mensen().innerText()).replace(/\s+/g, ' ')
  ok('mensen: actieve organisatiemanager en professional', m1.includes('Organisatiemanagers (1 actief)') && m1.includes('Anna de Vries') && m1.includes('Professionals (1 actief, 1 niet actief)') && m1.includes('Piet Pro') && !m1.includes('Oud Prof'), m1)
  await mensen().getByLabel('Ook niet-actieve').check()
  ok('mensen: met vinkje ook niet-actieve', (await mensen().innerText()).includes('Oud Prof') && (await mensen().innerText()).includes('Non-actief'))
  ok('feiten: licentiejaar en vergeleken met', (await main.locator('.org-feiten').innerText()).includes(`${Y - 1} (1-1-${Y - 1} t/m 31-12-${Y - 1})`))
  const instr = (await main.locator('.org-instrumenten').innerText()).replace(/\s+/g, ' ')
  const iBeroep = instr.indexOf('Beroepentest')
  const iOverig = instr.indexOf('OVERIG') >= 0 ? instr.indexOf('OVERIG') : instr.indexOf('Overig')
  ok('instrumenten: begeleiding eerst, studiekeuzetest en onbekend type onder Overig', iBeroep > 0 && iOverig > iBeroep && instr.indexOf('Studiekeuzetest') > iOverig && instr.indexOf('enneagram_test · onbekend type') > iOverig, instr)
  ok('Beroepentest: 3 gestart dit jaar, 1 vorig jaar', /Beroepentest 3 1 3 1/.test(instr), instr)
  ok('instrumenten: kolommen met jaartallen', instr.includes('Aantal keer gestart') && instr.includes(`${Y} ${Y - 1} ${Y} ${Y - 1}`), instr)
  const extra = (await extraBlok().innerText()).replace(/\s+/g, ' ')
  ok('extra verbruik als berekening: 230 − 200 = 30 te veel → 1 × € 150,00 = € 150,00',
    extra.includes(`Extra verbruik in ${Y}`) && extra.includes('230') && extra.includes('− 200') && extra.includes('30 cliënten te veel') && extra.includes('1 × € 150,00') &&
      extra.includes('Extra te factureren € 150,00'),
    extra)
  await page.screenshot({ path: path.join(shots, 'organisaties-detail.png') })

  // Aanpassen: afgenomen 300
  await main.getByRole('button', { name: 'Aanpassen' }).click()
  const venster = page.getByRole('dialog')
  ok('voorstel in het venster', (await venster.innerText()).includes('Voorstel: IP Onderwijs, 200 cliënten (2 professionals)'), (await venster.innerText()).replace(/\s+/g, ' '))
  await venster.getByLabel('Mag gebruiken (afgenomen aantal cliënten)').fill('300')
  await page.screenshot({ path: path.join(shots, 'organisaties-aanpassen.png') })
  await venster.getByRole('button', { name: 'Opslaan' }).click()
  await extraBlok().getByText(/Geen extra verbruik/).waitFor()
  ok('na aanpassen: geen extra verbruik, nog 70 over', (await extraBlok().innerText()).includes('nog 70 over'), (await extraBlok().innerText()).replace(/\s+/g, ' '))
  const c = leesCorrecties()['10']
  ok('correctie in het gedeelde bestand (product blijft voorstel)', c?.product === undefined && c?.afgenomen === 300 && c?.door === 'Met organisaties', JSON.stringify(c))

  // Terug naar voorstel
  await main.getByRole('button', { name: 'Aanpassen' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Alles terug naar voorstel' }).click()
  await extraBlok().getByText('30 cliënten te veel').waitFor()
  ok('terug naar voorstel: weer € 150,00', (await extraBlok().innerText()).includes('€ 150,00'))
  ok('correctie weg uit het bestand', leesCorrecties()['10'] === undefined)

  // Pakket Basis met alleen OASE-Z: CUBE8 is wel gebruikt, dus een waarschuwing
  await main.getByRole('button', { name: 'Aanpassen' }).click()
  const v2 = page.getByRole('dialog')
  await v2.getByLabel('Pakket').selectOption('basis')
  await v2.getByLabel('OASE-Z', { exact: true }).check()
  await page.screenshot({ path: path.join(shots, 'organisaties-pakket.png') })
  await v2.getByRole('button', { name: 'Opslaan' }).click()
  await main.locator('.org-feiten').getByText('Basis: OASE-Z').waitFor()
  const waarschuwing = (await main.locator('.notice-warn', { hasText: 'niet in het pakket' }).innerText()).replace(/\s+/g, ' ')
  ok('pakket: CUBE8 gebruikt maar niet in het pakket (Beroepentest telt niet)', waarschuwing.includes('CUBE8 (1×)') && !waarschuwing.includes('Beroepentest'), waarschuwing)
  const c2 = leesCorrecties()['10']
  ok('pakket in het gedeelde bestand', c2?.pakket === 'basis' && JSON.stringify(c2?.instrumenten) === '["OASE-Z"]' && c2?.product === undefined, JSON.stringify(c2))
  await page.screenshot({ path: path.join(shots, 'organisaties-detail-pakket.png'), fullPage: true })

  // Eigen periode: vorig kalenderjaar
  await main.getByRole('button', { name: 'Terug naar de lijst' }).click()
  await main.getByRole('button', { name: 'Van … tot …' }).click()
  await main.getByLabel('Van', { exact: true }).fill(`${Y - 1}-01-01`)
  await main.getByLabel('Tot en met').fill(`${Y - 1}-12-31`)
  await main.getByRole('button', { name: 'Toepassen' }).click()
  await main.getByText(`1-1-${Y - 1} t/m 31-12-${Y - 1}`).waitFor()
  await main.locator('tr', { has: page.getByRole('button', { name: 'Albeda' }) }).getByText('nieuw').waitFor()
  const rij = (await main.locator('tr', { has: page.getByRole('button', { name: 'Albeda' }) }).innerText()).replace(/\s+/g, ' ')
  ok(`eigen periode: Albeda 180 cliënten in ${Y - 1}, nieuw t.o.v. ${Y - 2}`, rij.includes('180') && rij.includes(`nieuw t.o.v. ${Y - 2}`), rij)
  await main.getByRole('button', { name: 'Albeda' }).click()
  await main.getByRole('heading', { name: 'Albeda' }).waitFor()
  ok('eigen periode: indicatie-waarschuwing', (await main.innerText()).includes('alleen een indicatie'))
  await page.screenshot({ path: path.join(shots, 'organisaties-eigen-periode.png') })

  // Periode van augustus t/m juli: korte namen, en niets loopt buiten de kaart
  const pastBinnen = () =>
    page.evaluate(() => [...document.querySelectorAll('main .card, main .org-tegel')].every((el) => el.scrollWidth <= el.clientWidth + 1))
  ok('detail: alles past binnen de kaarten', await pastBinnen())
  await main.getByRole('button', { name: 'Terug naar de lijst' }).click()
  await main.getByLabel('Van', { exact: true }).fill(`${Y - 1}-08-01`)
  await main.getByLabel('Tot en met').fill(`${Y}-07-31`)
  await main.getByRole('button', { name: 'Toepassen' }).click()
  await main.getByText(`t.o.v. aug ${Y - 2} – jul ${Y - 1}`).first().waitFor()
  const kop = (await main.locator('thead').innerText()).replace(/\s+/g, ' ')
  ok(`aug–jul: kolomkoppen "aug ${Y - 1} – jul ${Y}"`, kop.includes(`Nieuwe cliënten aug ${Y - 1} – jul ${Y}`) && kop.includes(`aug ${Y - 2} – jul ${Y - 1}`), kop)
  ok('lijst: alles past binnen de kaart', await pastBinnen())
  await page.screenshot({ path: path.join(shots, 'organisaties-aug-jul.png') })
  await main.getByRole('button', { name: 'Albeda' }).click()
  await main.getByRole('heading', { name: 'Albeda' }).waitFor()
  ok('aug–jul detail: volledige datums bovenaan', (await main.locator('.org-feiten').innerText()).includes(`aug ${Y - 1} – jul ${Y} (1-8-${Y - 1} t/m 31-7-${Y})`))
  ok('aug–jul detail: alles past binnen de kaarten', await pastBinnen())
  await page.screenshot({ path: path.join(shots, 'organisaties-aug-jul-detail.png') })

  // Periode per organisatie: in het detailscherm zelf kiezen
  await main.getByRole('button', { name: 'Licentiejaar', exact: true }).click()
  await main.locator('.org-feiten').getByText(`${Y} (1-1-${Y} t/m 31-12-${Y})`).waitFor()
  ok('detail: terug naar het licentiejaar van deze organisatie', (await main.locator('.org-feiten').innerText()).includes('Licentiejaar'))
  await main.getByRole('button', { name: 'Van … tot …' }).click()
  ok('detail: datums staan klaar op het licentiejaar', (await main.getByLabel('Van', { exact: true }).inputValue()) === `${Y}-01-01` && (await main.getByLabel('Tot en met').inputValue()) === `${Y}-12-31`)
  await main.getByLabel('Tot en met').fill(`${Y}-03-31`)
  await main.getByRole('button', { name: 'Toepassen' }).click()
  await main.locator(".org-tegel").getByText(`Nieuwe cliënten in jan – mrt ${Y}`).waitFor()
  const t2 = (await main.locator('.org-tegel').first().innerText()).replace(/\s+/g, ' ')
  ok(`detail: eigen periode jan – mrt ${Y}, t.o.v. okt – dec ${Y - 1}`, t2.includes('230') && t2.includes(`t.o.v. okt – dec ${Y - 1}`), t2)
  await page.screenshot({ path: path.join(shots, 'organisaties-detail-eigen-periode.png') })
  await main.getByRole('button', { name: 'Terug naar de lijst' }).click()
  await main.locator('thead').getByText(`Nieuwe cliënten aug ${Y - 1} – jul ${Y}`).waitFor()
  ok('lijst houdt zijn eigen periode', true)

  // Verplaatsen: Albeda van Onderwijs naar Professional en terug (pakket blijft staan)
  const albedaR = () => main.locator('tr', { has: page.getByRole('button', { name: 'Albeda', exact: true }) })
  await albedaR().getByRole('button', { name: 'Naar Professional' }).click()
  await main.getByText('Geen organisaties in deze groep.').waitFor()
  const c3 = leesCorrecties()['10']
  ok('naar Professional: product IP Standaard, pakket blijft', c3?.product === 'ip-standaard' && c3?.pakket === 'basis', JSON.stringify(c3))
  await tab('Professional').click()
  ok('Albeda staat nu bij Professional', (await namen()).includes('Albeda') && (await albedaR().innerText()).includes('IP Standaard'))
  await albedaR().getByRole('button', { name: 'Naar Onderwijs' }).click()
  await main.getByRole('tab', { name: 'Professional (3)', exact: true }).waitFor()
  const c4 = leesCorrecties()['10']
  ok('terug naar Onderwijs: geen productcorrectie meer, pakket blijft', c4?.product === undefined && c4?.pakket === 'basis', JSON.stringify(c4))
  await tab('Onderwijs').click()
  ok('Albeda weer bij Onderwijs', JSON.stringify(await namen()) === '["Albeda"]')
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
