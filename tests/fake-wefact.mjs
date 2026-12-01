// Nagebootste WeFact-API voor de end-to-end-test van Offertes & licenties. Draait alleen op 127.0.0.1.
// Onthoudt alle aanvragen (zonder de API-sleutel), zodat de test kan controleren wat er naar WeFact ging.
import http from 'node:http'

export const TEST_SLEUTEL = 'test-wefact-sleutel'

const DEBITEUREN = [
  { Identifier: '7', DebtorCode: 'DB10007', CompanyName: 'Arbotaal B.V.', Initials: 'J.', SurName: 'Jansen', Address: 'Kerkstraat 1', ZipCode: '5611 AA', City: 'Eindhoven', PhoneNumber: '040-1234567', EmailAddress: 'info@arbotaal.test', InvoiceEmailAddress: 'factuur@arbotaal.test' },
  { Identifier: '8', DebtorCode: 'DB10008', CompanyName: 'Re-integratiePunt', Initials: 'P.', SurName: 'de Vries', Address: 'Markt 2', ZipCode: '1234 AB', City: 'Tilburg', EmailAddress: 'info@rip.test' }
]

// Productlijst zoals in WeFact, met de verwisselde Light-codes
const PRODUCTEN = [
  { ProductCode: 'IPSt-BP', ProductName: 'Icares Professional Basispakket', PriceExcl: '2150', TaxPercentage: '21' },
  { ProductCode: 'IP-XI', ProductName: 'Extra Instrument', PriceExcl: '165', TaxPercentage: '21' },
  { ProductCode: 'IP-XS', ProductName: 'Extra Skills Match', PriceExcl: '450', TaxPercentage: '21' },
  { ProductCode: 'IP-XP', ProductName: 'Extra Professional account', PriceExcl: '250', TaxPercentage: '21' },
  { ProductCode: 'IPL-BP27', ProductName: 'Icares Professional Light Basispakket', PriceExcl: '2200', TaxPercentage: '21' },
  { ProductCode: 'IPL-CP27', ProductName: 'Icares Professional Light Compleet Pakket', PriceExcl: '3600', TaxPercentage: '21' },
  { ProductCode: 'IPL-XP', ProductName: 'Extra Professional Light account', PriceExcl: '30', TaxPercentage: '21' }
]

export async function startFakeWefact() {
  const aanvragen = []
  let volgnummer = 1
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => {
      const p = Object.fromEntries(new URLSearchParams(body))
      const { api_key, ...zonderSleutel } = p
      aanvragen.push(zonderSleutel)
      const stuur = (o, status = 200) => {
        res.writeHead(status, { 'content-type': 'application/json', 'API-RateLimit-Remaining-Hour': '900' })
        res.end(JSON.stringify(o))
      }
      if (api_key !== TEST_SLEUTEL) return stuur({ status: 'error', errors: ['Ongeldige API-sleutel'] })
      const actie = `${p.controller}:${p.action}`
      if (actie === 'debtor:list') {
        const q = (p.searchfor ?? '').toLowerCase()
        return stuur({ status: 'success', debtors: DEBITEUREN.filter((d) => `${d.CompanyName} ${d.DebtorCode}`.toLowerCase().includes(q)).map(({ Address, ZipCode, City, PhoneNumber, InvoiceEmailAddress, ...kort }) => kort) })
      }
      if (actie === 'debtor:show') return stuur({ status: 'success', debtor: DEBITEUREN.find((d) => d.Identifier === p.Identifier) })
      if (actie === 'product:list') return stuur({ status: 'success', totalresults: PRODUCTEN.length, products: PRODUCTEN })
      if (actie === 'invoice:add') return stuur({ status: 'success', invoice: { Identifier: String(volgnummer), InvoiceCode: `[concept]${volgnummer++}`, DebtorCode: p.DebtorCode, Status: '0' } })
      return stuur({ status: 'error', errors: [`Onbekende actie ${actie}`] })
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return {
    url: `http://127.0.0.1:${server.address().port}/v2/`,
    aanvragen,
    close: () => new Promise((r) => server.close(r))
  }
}
