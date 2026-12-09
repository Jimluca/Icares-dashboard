// Een kleine Highrise-export (contacts.csv + zip) in precies de vorm van de echte, voor tests.
// Met de eigenaardigheden die we in de echte export tegenkwamen: meerdere adressen in één CSV-cel,
// Ruby-YAML met "|6+" en "- |10-", een "- Company:" met eigen ID, een kapot bestand en een deal met hetzelfde nummer als een contact.
//   npx tsx tests/helpers/highrise-export.ts <map>   (schrijft contacts.csv en highrise-export-test.zip)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import PizZip from 'pizzip'

/** Staat aan het eind van een lange e-mail: alleen zichtbaar na "Meer tonen". */
export const LONG_EMAIL_END = 'EINDE-VAN-DE-LANGE-MAIL'
/** Staat alleen in een notitie van Imke (om "zoeken in notities" te testen). */
export const NOTE_WORD = 'arbeidsmarktscan'

const HEAD = [
  'Highrise ID', 'Company or Person', 'Name', 'First name', 'Last name', 'Company', 'Title', 'Background', 'LinkedIn URL', 'Tags', 'Dates',
  'Address - Work Street', 'Address - Work City', 'Address - Work State', 'Address - Work Zip', 'Address - Work Country',
  'Company Address - Work Street', 'Company Address - Work City', 'Company Address - Work State', 'Company Address - Work Zip', 'Company Address - Work Country',
  'Phone number - Work', 'Email address - Work', 'Web address - Work',
  'Company Phone number - Work', 'Company Email address - Work', 'Company Web address - Work',
  'Created at', 'Last Updated', 'Subscribed', 'Added by',
  '1. Gender', '10a.debiteuren nummer', '2. Department', '6. Organisation type', '8. License month', 'KvK'
]

const ROWS: Record<string, string>[] = [
  {
    'Highrise ID': '1001', 'Company or Person': 'Company', Name: 'Summa College', 'First name': 'Summa College', Company: 'Summa College',
    Background: '1-10-2020 Icares Study van Goud naar Brons\n6-6-2016 incompany training', Tags: 'IP, NL, VO',
    'Address - Work Street': 'Sterrenlaan 10, Postbus 6101', 'Address - Work City': 'Eindhoven, Eindhoven', 'Address - Work State': ', ',
    'Address - Work Zip': '5631 KA, 5600 HC', 'Address - Work Country': 'Netherlands, Netherlands',
    'Phone number - Work': '+31 (0) 40 269 40 00', 'Web address - Work': 'http://www.summacollege.example',
    'Created at': '2013-04-10 14:07:33', 'Last Updated': '2020-01-20 09:12:12', Subscribed: 'true', 'Added by': 'Els Mellon',
    '6. Organisation type': 'MBO', '8. License month': 'aug', KvK: '17123456'
  },
  {
    'Highrise ID': '1002', 'Company or Person': 'Person', Name: 'Imke van Gerven', 'First name': 'Imke', 'Last name': 'van Gerven', Company: 'Summa College',
    Title: 'Decaan', Tags: 'IP', 'Email address - Work': 'imke@summacollege.example',
    'Company Address - Work Street': 'Sterrenlaan 10', 'Company Address - Work City': 'Eindhoven', 'Company Address - Work Zip': '5631 KA',
    'Company Address - Work Country': 'Netherlands', 'Company Phone number - Work': '+31 (0) 40 269 40 00',
    'Created at': '2015-04-10 07:14:00', 'Last Updated': '2023-01-02 11:05:00', Subscribed: 'true', 'Added by': 'Karin Verbaandert', '1. Gender': 'F'
  },
  {
    'Highrise ID': '1003', 'Company or Person': 'Person', Name: 'Jan Jansen', 'First name': 'Jan', 'Last name': 'Jansen', Company: 'Bureau Zonder Record',
    Tags: 'IP lead', 'Address - Work City': 'Utrecht', 'Company Phone number - Work': '040-1234567',
    'Created at': '2019-05-01 10:00:00', 'Last Updated': '2019-05-01 10:00:00', Subscribed: 'true', 'Added by': 'Hans Smetsers'
  },
  {
    'Highrise ID': '1004', 'Company or Person': 'Company', Name: 'Één & Ander B.V.', 'First name': 'Één & Ander B.V.', Company: 'Één & Ander B.V.',
    Tags: 'NL', 'Address - Work City': 'Tilburg', 'Created at': '2024-02-02 12:00:00', 'Last Updated': '2024-02-02 12:00:00', Subscribed: 'true',
    'Added by': 'Hans Smetsers', '10a.debiteuren nummer': 'DB10042'
  },
  {
    'Highrise ID': '1005', 'Company or Person': 'Person', Name: 'Sandra Sánchez López', 'First name': 'Sandra', 'Last name': 'Sánchez López',
    'Created at': '2016-01-01 00:00:00', 'Last Updated': '2016-01-01 00:00:00', Subscribed: 'true', 'Added by': 'Els Mellon'
  }
]

const q = (s: string): string => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

const longBody = Array.from({ length: 60 }, (_, i) => `      Regel ${i + 1} van een lange e-mail over de offerte voor Icares Study en de licentie.`).join('\n')

const TXT: Record<string, string> = {
  'contacts/Summa College.txt': `---
- ID: 1001
  Name: Summa College
  Tags:
  - IP
  - NL
  - VO
- Contact:
  -
    - Addresses
    -
      - "Sterrenlaan 10, Eindhoven, , 5631 KA, Netherlands"
      - "Postbus 6101, Eindhoven, , 5600 HC, Netherlands"
  -
    - Phone_numbers
    -
      - +31 (0) 40 269 40 00
- Background: |-
    1-10-2020 Icares Study van Goud naar Brons
    6-6-2016 incompany training
- Note 5001:
  -
    Author: Karin V.
  -
    Written: "June 01, 2015 10:51"
  -
    About: Summa College
  -
    Body: Licentie verlengd tot augustus
- Email 5002:
  -
    Author: Hans S.
  -
    Written: "August 30, 2020 18:02"
  -
    About: Summa College
  -
    Subject: Offerte Icares Study
  -
    Body: |-
      Beste Imke,



${longBody}
      ${LONG_EMAIL_END}
- Task recording 5003:
  -
    Author: Karin V.
  -
    Written: "October 13, 2017 14:17"
  -
    About: Summa College
  -
    Body: "Bellen: demo maken en uitleg geven"
`,
  'contacts/Imke van Gerven.txt': `---
- ID: 1002
  Name: Imke van Gerven
  Tags:
  - IP
- Company:
  ID: 1001
  Name: Summa College
- Contact:
  -
    - Email_addresses
    -
      - imke@summacollege.example
- Note 5004:
  -
    Author: Hans S.
  -
    Written: "January 02, 2023 11:05"
  -
    About: Imke van Gerven
  -
    Body: |6+


      Gebeld over de ${NOTE_WORD}.
        Ze komt erop terug.

- Comment 5005:
  -
    Author: Karin V.
  -
    Written: "January 03, 2023 09:00"
  -
    About: Imke van Gerven
  -
    Body: "Prijzen gestuurd"
`,
  'contacts/Jan Jansen.txt': `---
- ID: 1003
  Name: Jan Jansen
`,
  'contacts/Één & Ander B.V..txt': `---
- ID: 1004
  Name: Één & Ander B.V.
- Note 5007:
  -
    Author: Hans S.
  -
    Written: "February 02, 2024 12:00"
  -
    About: Één & Ander B.V.
  -
    Body: Debiteur aangemaakt in WeFact
`,
  'contacts/Sandra Sánchez López.txt': `---
- ID: 1005
  Name: Sandra Sánchez López
- Contact:
  -
    - Addresses
    -
      - |10-
           Calle Mayor 1
          , Madrid, , 28013, Spain
- Note 5006:
  -
    Author: Els M.
  -
    Written: "March 20, 2015 12:14"
  -
    About: Sandra Sánchez López
  -
    Body: 2015
`,
  'contacts/kapot.txt': `---
- ID: 1009
  Name: [kapot
`,
  'deals/Offerte IPO.txt': `---
- ID: 1001
  Name: Offerte IPO
- Note 5008:
  -
    Author: Karin V.
  -
    Written: "April 24, 2015 12:40"
  -
    About: Offerte IPO
  -
    Body: "Deal {\\"Body\\"=>\\"lost\\"}"
`
}

export function writeHighriseExport(dir: string): { csv: string; zip: string } {
  fs.mkdirSync(dir, { recursive: true })
  const csv = path.join(dir, 'contacts.csv')
  fs.writeFileSync(csv, `\ufeff${[HEAD.map(q).join(','), ...ROWS.map((r) => HEAD.map((h) => q(r[h] ?? '')).join(','))].join('\r\n')}\r\n`, 'utf8')
  const zip = new PizZip()
  zip.folder('contacts')
  zip.folder('deals')
  zip.folder('cases')
  for (const [name, text] of Object.entries(TXT)) zip.file(name, text)
  const zipPath = path.join(dir, 'highrise-export-test.zip')
  fs.writeFileSync(zipPath, zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }))
  return { csv, zip: zipPath }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('Gebruik: highrise-export.ts <map>')
  console.log(JSON.stringify(writeHighriseExport(process.argv[2])))
}
