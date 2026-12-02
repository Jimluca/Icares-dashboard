import { describe, expect, it } from 'vitest'
import { kiesWefactSleutel, plat, WeFact } from '../src/main/wefact/client'

describe('WeFact-sleutel in de kluis', () => {
  it('vindt de vermelding ook met een andere schrijfwijze, en kiest de API-vermelding', () => {
    expect(kiesWefactSleutel([{ title: 'Wefact api-sleutel', password: ' k1 ' }])).toEqual({ sleutel: 'k1', titel: 'Wefact api-sleutel' })
    expect(kiesWefactSleutel([{ title: 'WeFact (inloggen)', password: 'web' }, { title: 'WeFact API', password: 'api' }])?.sleutel).toBe('api')
    expect(kiesWefactSleutel([{ title: 'WeFact', password: 'x' }])?.titel).toBe('WeFact')
    expect(kiesWefactSleutel([{ title: 'wefact api', password: 'x', groupId: 'g-api' }])?.groepId).toBe('g-api')
  })
  it('geen WeFact-vermelding of zonder wachtwoord: geen sleutel', () => {
    expect(kiesWefactSleutel([{ title: 'Mollie API', password: 'x' }, { title: 'WeFact API', password: '' }])).toBeNull()
  })
})

type Aanvraag = Record<string, string>

/** Nep-fetch: onthoudt de formuliervelden en geeft een vast antwoord. */
function nep(antwoord: unknown, status = 200, headers: Record<string, string> = {}) {
  const aanvragen: Aanvraag[] = []
  const fetchFn = (async (_url: string, init: { body: URLSearchParams }) => {
    aanvragen.push(Object.fromEntries(init.body.entries()))
    return new Response(JSON.stringify(antwoord), { status, headers })
  }) as unknown as typeof fetch
  return { aanvragen, fetchFn }
}

describe('WeFact-koppeling', () => {
  it('zet geneste parameters om zoals WeFact ze verwacht', () => {
    expect(plat({ DebtorCode: 'DB1', InvoiceLines: [{ Description: 'A', Number: 2 }] })).toEqual({
      DebtorCode: 'DB1',
      'InvoiceLines[0][Description]': 'A',
      'InvoiceLines[0][Number]': '2'
    })
  })

  it('zoekt debiteuren met de juiste formuliervelden', async () => {
    const { aanvragen, fetchFn } = nep({
      status: 'success',
      debtors: [{ Identifier: '7', DebtorCode: 'DB10007', CompanyName: 'Arbotaal B.V.', Initials: 'J.', SurName: 'Jansen', EmailAddress: 'info@arbotaal.nl' }]
    })
    const w = new WeFact('geheim', 'https://wefact.test/v2/', fetchFn)
    const r = await w.zoekDebiteuren('arbo')
    expect(aanvragen[0]).toMatchObject({ api_key: 'geheim', controller: 'debtor', action: 'list', searchfor: 'arbo' })
    expect(r).toEqual([{ id: 7, code: 'DB10007', naam: 'Arbotaal B.V.', contactpersoon: 'J. Jansen', email: 'info@arbotaal.nl', adres: '', postcode: '', plaats: '', telefoon: '' }])
  })

  it('haalt de volledige gegevens van één debiteur op', async () => {
    const { aanvragen, fetchFn } = nep({
      status: 'success',
      debtor: { Identifier: '7', DebtorCode: 'DB10007', CompanyName: 'Arbotaal B.V.', Initials: 'J.', SurName: 'Jansen', Address: 'Kerkstraat 1', ZipCode: '5611 AA', City: 'Eindhoven', PhoneNumber: '040-1234567', EmailAddress: 'info@arbotaal.nl', InvoiceEmailAddress: 'factuur@arbotaal.nl' }
    })
    const d = await new WeFact('geheim', 'https://wefact.test/v2/', fetchFn).debiteur(7)
    expect(aanvragen[0]).toMatchObject({ controller: 'debtor', action: 'show', Identifier: '7' })
    expect(d).toMatchObject({ adres: 'Kerkstraat 1', postcode: '5611 AA', plaats: 'Eindhoven', email: 'factuur@arbotaal.nl', telefoon: '040-1234567' })
  })

  it('weigert acties die niet zijn toegestaan', async () => {
    const { aanvragen, fetchFn } = nep({ status: 'success' })
    const w = new WeFact('geheim', 'https://wefact.test/v2/', fetchFn)
    await expect(w.aanroep('invoice', 'sendbyemail', {})).rejects.toThrow(/niet toegestaan/)
    await expect(w.aanroep('debtor', 'delete', {})).rejects.toThrow(/niet toegestaan/)
    expect(aanvragen).toHaveLength(0)
  })

  it('vertaalt fouten naar het Nederlands', async () => {
    await expect(new WeFact('x', 'https://wefact.test/v2/', nep({}, 403).fetchFn).zoekDebiteuren('a')).rejects.toThrow(/whitelist/)
    await expect(new WeFact('x', 'https://wefact.test/v2/', nep({ status: 'error', errors: ['Ongeldige API-sleutel'] }).fetchFn).zoekDebiteuren('a')).rejects.toThrow(/Ongeldige API-sleutel/)
    await expect(
      new WeFact('x', 'https://wefact.test/v2/', nep({ status: 'success', debtors: [] }, 200, { 'API-RateLimit-Remaining-Hour': '5' }).fetchFn).zoekDebiteuren('a')
    ).rejects.toThrow(/uurlimiet/)
  })
})
