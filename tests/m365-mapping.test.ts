import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Library } from '../src/shared/m365'
import {
  buildQueryString,
  buildSearchRequest,
  cleanSearchText,
  completeFromHit,
  fileKind,
  folderSegments,
  localPathFor,
  parentPathFromWebUrl,
  parseResourceId,
  snippetParts,
  sortForBrowsing,
  teamsChatUrl,
  toColleague,
  toDocItem,
  withPrefix
} from '../src/main/m365/mapping'

const MT: Library = {
  id: 'b!mt',
  name: 'MT',
  siteUrl: 'https://icaresbv.sharepoint.com/sites/MT',
  webUrl: 'https://icaresbv.sharepoint.com/sites/MT/Shared%20Documents',
  localFolder: 'MT - Documents'
}
const COMPANY: Library = { ...MT, id: 'b!co', name: 'Company', siteUrl: 'https://icaresbv.sharepoint.com/sites/Company', localFolder: 'Company - Documenten' }

describe('bestandstype', () => {
  it('herkent Office, pdf en mappen', () => {
    expect(fileKind('Offerte.DOCX', false)).toBe('word')
    expect(fileKind('Planning.xlsx', false)).toBe('excel')
    expect(fileKind('Pitch.pptx', false)).toBe('powerpoint')
    expect(fileKind('Handboek.pdf', false)).toBe('pdf')
    expect(fileKind('Notulen', true)).toBe('folder')
    expect(fileKind('LEESMIJ', false)).toBe('other')
  })
})

describe('paden', () => {
  it('haalt de mappen uit parentReference.path, ook met speciale tekens', () => {
    expect(folderSegments('/drives/b!mt/root:')).toEqual([])
    expect(folderSegments('/drives/b!mt/root:/Notulen/2026%20Q4')).toEqual(['Notulen', '2026 Q4'])
    expect(folderSegments(undefined)).toBeNull()
  })

  it('maakt een leesbare plek en een item voor het scherm', () => {
    const d = toDocItem(
      {
        id: 'i1',
        name: 'Notulen MT.docx',
        webUrl: 'https://x/a',
        lastModifiedDateTime: '2026-11-28T10:00:00Z',
        lastModifiedBy: { user: { displayName: 'Ruud' } },
        parentReference: { driveId: 'b!mt', path: '/drives/b!mt/root:/Notulen' },
        file: {}
      },
      MT
    )
    expect(d).toMatchObject({ driveId: 'b!mt', itemId: 'i1', kind: 'word', isFolder: false, library: 'MT', location: 'MT › Notulen', modifiedBy: 'Ruud' })
  })

  it('vindt het bestand op de pc in de gesynchroniseerde map', () => {
    expect(localPathFor(MT, '/drives/b!mt/root:/Notulen', 'a.docx', 'C:\\Users\\jan')).toBe(path.join('C:\\Users\\jan', 'Icares B.V', 'MT - Documents', 'Notulen', 'a.docx'))
    expect(localPathFor(MT, undefined, 'a.docx', 'C:\\Users\\jan')).toBeNull()
  })

  it('zet mappen voor bestanden en sorteert op naam met cijfers', () => {
    const mk = (name: string, isFolder: boolean) => toDocItem({ id: name, name, ...(isFolder ? { folder: {} } : { file: {} }) }, MT)
    const sorted = sortForBrowsing([mk('b.docx', false), mk('Map 10', true), mk('a.docx', false), mk('Map 2', true)])
    expect(sorted.map((d) => d.name)).toEqual(['Map 2', 'Map 10', 'a.docx', 'b.docx'])
  })
})

describe('zoeken', () => {
  it('maakt van Microsofts samenvatting tekst met het zoekwoord gemarkeerd', () => {
    expect(snippetParts('de <c0>offerte</c0> voor Summa<ddd/>')).toEqual([
      { text: 'de ', hit: false },
      { text: 'offerte', hit: true },
      { text: ' voor Summa…', hit: false }
    ])
    expect(snippetParts('')).toBeUndefined()
  })

  it('beperkt tot de sites en eventueel tot bestandstypen', () => {
    expect(buildQueryString('offerte', [MT, COMPANY], [])).toBe('offerte (path:"https://icaresbv.sharepoint.com/sites/MT" OR path:"https://icaresbv.sharepoint.com/sites/Company")')
    expect(buildQueryString('offerte', [MT], ['pdf'])).toBe('offerte (path:"https://icaresbv.sharepoint.com/sites/MT") (filetype:pdf)')
    expect(buildQueryString('', [MT], [])).toBe('IsDocument:true (path:"https://icaresbv.sharepoint.com/sites/MT")')
  })

  it('laat het laatste woord ook als begin van een woord tellen (zoeken tijdens het typen)', () => {
    expect(withPrefix('offe')).toBe('offe*')
    expect(withPrefix('summa offe')).toBe('summa offe*')
    expect(withPrefix('o')).toBe('o')
    expect(withPrefix('"notulen mt"')).toBe('"notulen mt"')
    expect(withPrefix('offerte OR')).toBe('offerte OR')
    expect(withPrefix('filetype:pdf')).toBe('filetype:pdf')
    expect(withPrefix('')).toBe('')
    expect(buildSearchRequest({ text: 'offe', libraries: [], kinds: [] }, [MT]).requests[0].query.queryString).toMatch(/^offe\* \(path:/)
  })

  it('leidt de map van een zoekresultaat af uit het webadres', () => {
    expect(parentPathFromWebUrl('https://icaresbv.sharepoint.com/sites/MT/Shared Documents/Notulen/2026/Notulen.docx', MT)).toBe('/drives/b!mt/root:/Notulen/2026')
    expect(parentPathFromWebUrl('https://icaresbv.sharepoint.com/sites/MT/Shared%20Documents/Notulen%20MT/x.docx', MT)).toBe('/drives/b!mt/root:/Notulen%20MT')
    expect(parentPathFromWebUrl('https://icaresbv.sharepoint.com/sites/mt/shared documents/Plan.xlsx', MT)).toBe('/drives/b!mt/root:')
    expect(folderSegments(parentPathFromWebUrl('https://icaresbv.sharepoint.com/sites/MT/Shared Documents/Notulen MT/x.docx', MT))).toEqual(['Notulen MT'])
    // Office-links, andere bibliotheken en ontbrekende adressen: niet afleiden
    expect(parentPathFromWebUrl('https://icaresbv.sharepoint.com/sites/MT/_layouts/15/Doc.aspx?sourcedoc=%7B1%7D&file=x.docx', MT)).toBeUndefined()
    expect(parentPathFromWebUrl('https://icaresbv.sharepoint.com/sites/Company/Shared Documents/x.docx', MT)).toBeUndefined()
    expect(parentPathFromWebUrl(undefined, MT)).toBeUndefined()
  })

  it('maakt een zoekresultaat alleen zonder extra aanvraag compleet als dat zeker kan', () => {
    const hit = { id: 'i1', name: 'Notulen.docx', webUrl: 'https://icaresbv.sharepoint.com/sites/MT/Shared Documents/Notulen/Notulen.docx', parentReference: { driveId: 'b!mt' } }
    expect(toDocItem(completeFromHit(hit, MT)!, MT)).toMatchObject({ location: 'MT › Notulen', kind: 'word', isFolder: false })
    expect(completeFromHit({ ...hit, name: 'Notulen' }, MT)).toBeNull() // misschien een map
    expect(completeFromHit({ ...hit, folder: {} }, MT)).toBeNull()
    expect(completeFromHit({ ...hit, webUrl: undefined }, MT)).toBeNull()
  })

  it('haalt haakjes weg zodat de zoekopdracht niet stukgaat', () => {
    expect(cleanSearchText('  offerte (summa)  2026 ')).toBe('offerte summa 2026')
  })

  it('zoekt alleen in de gekozen bibliotheken, en sorteert op wijziging als dat gevraagd wordt', () => {
    const r = buildSearchRequest({ text: 'plan', libraries: ['b!co'], kinds: ['excel'] }, [MT, COMPANY], { newestFirst: true })
    const req = r.requests[0]
    expect(req.entityTypes).toEqual(['driveItem'])
    expect(req.query.queryString).toContain('sites/Company')
    expect(req.query.queryString).not.toContain('sites/MT')
    expect(req.query.queryString).toContain('filetype:xlsx')
    expect(req).toHaveProperty('sortProperties', [{ name: 'lastModifiedDateTime', isDescending: true }])
  })

  it('leest drive- en item-id uit een recent-gebruikt-verwijzing', () => {
    expect(parseResourceId('drives/b!mt/items/01ABC')).toEqual({ driveId: 'b!mt', itemId: '01ABC' })
    expect(parseResourceId('sites/x/lists/y')).toBeNull()
  })
})

describe('wie is wie', () => {
  it('neemt alleen mensen met naam en e-mailadres, met het mobiele nummer eerst', () => {
    expect(toColleague({ id: '1', displayName: 'Sanne', mail: 's@icares.test', jobTitle: 'Adviseur', businessPhones: ['040 123'], mobilePhone: '06 1234' })).toMatchObject({
      name: 'Sanne',
      jobTitle: 'Adviseur',
      department: '',
      phone: '06 1234'
    })
    expect(toColleague({ id: '2', displayName: 'Vergaderruimte', mail: null })).toBeNull()
  })

  it('maakt een Teams-chatlink met het e-mailadres', () => {
    expect(teamsChatUrl('s@icares.test')).toBe('https://teams.microsoft.com/l/chat/0/0?users=s%40icares.test')
  })
})
