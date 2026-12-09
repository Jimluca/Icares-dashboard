// Een klein XML-leesprogramma voor de antwoorden van de Highrise-API: elementen, attributen, tekst, CDATA en
// entiteiten. Meer heeft Highrise niet nodig, en zo hoeft er geen extra pakket bij.

export interface XmlNode {
  name: string
  attrs: Record<string, string>
  children: XmlNode[]
  /** Alle tekst direct in dit element (zonder die van de kinderen) */
  text: string
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all
    }
    return ENTITIES[e.toLowerCase()] ?? all
  })
}

function parseAttrs(s: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const m of s.matchAll(/([^\s=/]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[m[1]] = decodeXml(m[3] ?? m[4] ?? '')
  return attrs
}

/** Het einde van een tag: de eerste ">" die niet binnen aanhalingstekens staat. */
function tagEnd(xml: string, from: number): number {
  let quote = ''
  for (let i = from; i < xml.length; i++) {
    const c = xml[i]
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '>') return i
  }
  return -1
}

/**
 * Leest een XML-document en geeft het hoofdelement terug.
 * Vergevingsgezind bij een sluittag die niet klopt (de voorbeelden in de Highrise-documentatie hebben er een paar).
 */
export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#document', attrs: {}, children: [], text: '' }
  const stack: XmlNode[] = [root]
  const top = (): XmlNode => stack[stack.length - 1]
  let i = 0
  while (i < xml.length) {
    const lt = xml.indexOf('<', i)
    if (lt === -1) {
      top().text += decodeXml(xml.slice(i))
      break
    }
    if (lt > i) top().text += decodeXml(xml.slice(i, lt))
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4)
      if (end === -1) throw new Error('Onvolledige XML (commentaar).')
      i = end + 3
      continue
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9)
      if (end === -1) throw new Error('Onvolledige XML (CDATA).')
      top().text += xml.slice(lt + 9, end)
      i = end + 3
      continue
    }
    if (xml.startsWith('<?', lt) || xml.startsWith('<!', lt)) {
      const end = xml.indexOf('>', lt)
      if (end === -1) throw new Error('Onvolledige XML.')
      i = end + 1
      continue
    }
    const gt = tagEnd(xml, lt + 1)
    if (gt === -1) throw new Error('Onvolledige XML (tag).')
    const tag = xml.slice(lt + 1, gt).trim()
    i = gt + 1
    if (tag.startsWith('/')) {
      const name = tag.slice(1).trim()
      const at = stack.map((n) => n.name).lastIndexOf(name)
      if (at > 0) stack.length = at
      continue
    }
    const self = tag.endsWith('/')
    const body = self ? tag.slice(0, -1) : tag
    const name = /^[^\s/>]+/.exec(body)?.[0]
    if (!name) throw new Error('Ongeldige XML (tag zonder naam).')
    const node: XmlNode = { name, attrs: parseAttrs(body.slice(name.length)), children: [], text: '' }
    top().children.push(node)
    if (!self) stack.push(node)
  }
  const doc = root.children[0]
  if (!doc) throw new Error('Leeg XML-antwoord.')
  return doc
}

/** Alle kinderen met deze naam */
export const kids = (n: XmlNode | undefined, name: string): XmlNode[] => n?.children.filter((c) => c.name === name) ?? []
/** Het eerste kind met deze naam */
export const kid = (n: XmlNode | undefined, name: string): XmlNode | undefined => n?.children.find((c) => c.name === name)
/** De tekst van een kind (of van het element zelf), zonder spaties eromheen; leeg bij nil="true" */
export function txt(n: XmlNode | undefined, name?: string): string {
  const x = name === undefined ? n : kid(n, name)
  if (!x || x.attrs.nil === 'true') return ''
  return x.text.trim()
}
