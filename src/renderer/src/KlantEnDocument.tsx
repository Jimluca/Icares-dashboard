import { useEffect, useState } from 'react'
import { geenSjabloonReden, type DocumentResultaat, type Klantgegevens, type Soort } from '../../shared/prijzen/document'
import type { Keuze, Uitkomst } from '../../shared/prijzen/types'
import type { Debiteur } from '../../shared/wefact'
import { adressen, documentMail, naamVan, type MailBijlage } from '../../shared/mail'
import { api, unwrap } from './api'
import { useMail } from './mail'
import { Icon, useAction } from './ui'

const iso = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Standaard ingangsdatum: Quest 1 augustus van het jaar, een later prijsjaar 1 januari, anders vandaag. */
function standaardIngang(k: Keuze): string {
  if (k.product === 'quest') return `${k.jaar}-08-01`
  return k.jaar > new Date().getFullYear() ? `${k.jaar}-01-01` : iso(new Date())
}

const LEGE_KLANT: Klantgegevens = { naam: '', aan: '', aan2: '', adres: '', postcode: '', plaats: '', telefoon: '', email: '' }

/** Minstens één geldig e-mailadres. */
const heeftAdres = (s: string): boolean => {
  try {
    return adressen(s).length > 0
  } catch {
    return false
  }
}

/** Een gemaakt document, met de gegevens van dat moment (voor het mailen). */
type Gemaakt = DocumentResultaat & { soort: Soort; keuze: Keuze; klant: Klantgegevens; datums: { datum: string; ingangsdatum: string; geldigTot?: string } }

/** Klant kiezen (uit WeFact of zelf invullen) en een offerte of licentie maken. */
export function KlantEnDocument({ keuze, uitkomst }: { keuze: Keuze; uitkomst: Uitkomst }) {
  const [klant, setKlant] = useState<Klantgegevens>(LEGE_KLANT)
  const [zoek, setZoek] = useState('')
  const [hits, setHits] = useState<Debiteur[] | null>(null)
  const [zoekFout, setZoekFout] = useState('')
  const [datum, setDatum] = useState(iso(new Date()))
  const [ingang, setIngang] = useState(standaardIngang(keuze))
  const [geldigTot, setGeldigTot] = useState('')
  const [bezig, setBezig] = useState<Soort | null>(null)
  const [klaar, setKlaar] = useState<Gemaakt | null>(null)
  const act = useAction()
  const mail = useMail()

  const { product, jaar } = keuze
  useEffect(() => setIngang(standaardIngang({ product, jaar })), [product, jaar])

  const zoeken = async (): Promise<void> => {
    setZoekFout('')
    setHits(null)
    const r = await api.wefactDebiteuren(zoek)
    if (r.ok) setHits(r.value)
    else setZoekFout(r.error)
  }
  const kies = async (d: Debiteur): Promise<void> => {
    const x = (await act(() => unwrap(api.wefactDebiteur(d.id)))) ?? d
    setKlant({ naam: x.naam, aan: x.contactpersoon, aan2: klant.aan2, adres: x.adres, postcode: x.postcode, plaats: x.plaats, telefoon: x.telefoon, email: x.email, debiteurCode: x.code })
    setHits(null)
  }
  const veld = (k: Exclude<keyof Klantgegevens, 'debiteurCode'>, label: string) => (
    <label className="field">
      <span>{label}</span>
      <input value={klant[k] ?? ''} onChange={(e) => setKlant({ ...klant, [k]: e.target.value })} />
    </label>
  )

  const reden = (soort: Soort): string | null => uitkomst.fout ?? geenSjabloonReden(keuze, soort) ?? (klant.naam.trim() ? null : 'Vul eerst de organisatienaam van de klant in.')

  const maak = async (soort: Soort): Promise<void> => {
    setBezig(soort)
    setKlaar(null)
    const datums = { datum, ingangsdatum: ingang, geldigTot: geldigTot || undefined }
    const r = await act(() => unwrap(api.documentMaken({ soort, keuze, klant, ...datums })))
    setBezig(null)
    if (r) setKlaar({ ...r, soort, keuze, klant, datums })
  }
  const open = (pad: string, hoe: 'bestand' | 'map'): void => void act(() => unwrap(api.documentOpenen(pad, hoe)))

  /** Mail met het document als bijlage: de PDF, of het Word-bestand als er geen PDF is. */
  const mailDocument = (g: Gemaakt): void => {
    const bijlagen: MailBijlage[] = [
      ...(g.pdf ? [{ pad: g.pdf, naam: naamVan(g.pdf), aan: true }] : []),
      { pad: g.docx, naam: naamVan(g.docx), aan: !g.pdf }
    ]
    mail({ aan: g.klant.email.trim(), ...documentMail(g.soort, g.keuze, g.klant, g.datums), bijlagen })
  }

  return (
    <section className="card stack offerte-klant">
      <h2>Klant en document</h2>
      <div className="input-with-btns">
        <input
          placeholder="Zoek de klant in WeFact (naam of debiteurnummer)"
          aria-label="Zoek de klant in WeFact"
          value={zoek}
          onChange={(e) => setZoek(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && zoek.trim().length >= 2) void zoeken()
          }}
        />
        <button className="btn" disabled={zoek.trim().length < 2} onClick={() => void zoeken()}>
          <Icon name="search" /> Zoeken
        </button>
      </div>
      {zoekFout && <div className="notice notice-warn">{zoekFout} Je kunt de klant ook hieronder zelf invullen.</div>}
      {hits && (
        <div className="debiteur-lijst">
          {hits.length === 0 && <p className="muted small">Geen debiteuren gevonden. Vul de klant hieronder zelf in.</p>}
          {hits.map((d) => (
            <button key={d.id} className="debiteur" onClick={() => void kies(d)}>
              <strong>{d.naam}</strong>
              <span className="muted small">
                {d.code}
                {d.contactpersoon ? ` · ${d.contactpersoon}` : ''}
                {d.plaats ? ` · ${d.plaats}` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
      {klant.debiteurCode && (
        <p className="small">
          <span className="pill pill-ok">WeFact {klant.debiteurCode}</span>{' '}
          <button className="link-btn" onClick={() => setKlant(LEGE_KLANT)}>
            Andere klant
          </button>
        </p>
      )}
      <div className="grid-form">
        {veld('naam', 'Organisatie')}
        {veld('aan', 'Ter attentie van')}
        {veld('aan2', 'Tweede t.a.v. (optioneel)')}
        {veld('adres', 'Adres')}
        <div className="grid-form">
          {veld('postcode', 'Postcode')}
          {veld('plaats', 'Plaats')}
        </div>
        {veld('telefoon', 'Telefoon')}
        <div className="field">
          <span>E-mail (factuur)</span>
          <div className="input-with-btns">
            <input aria-label="E-mail (factuur)" value={klant.email} onChange={(e) => setKlant({ ...klant, email: e.target.value })} />
            <button className="btn btn-sm" disabled={!heeftAdres(klant.email)} title="Een mail aan de klant opstellen" onClick={() => mail({ aan: klant.email.trim() })}>
              <Icon name="mail" /> Mailen
            </button>
          </div>
        </div>
      </div>
      <div className="grid-form offerte-datums">
        <label className="field">
          <span>Datum</span>
          <input type="date" value={datum} onChange={(e) => setDatum(e.target.value)} />
        </label>
        <label className="field">
          <span>Ingangsdatum licentie</span>
          <input type="date" value={ingang} onChange={(e) => setIngang(e.target.value)} />
        </label>
        <label className="field">
          <span>Offerte geldig tot (leeg = 1 maand)</span>
          <input type="date" value={geldigTot} onChange={(e) => setGeldigTot(e.target.value)} />
        </label>
      </div>
      <div className="row-end">
        {(['offerte', 'licentie'] as Soort[]).map((soort) => (
          <button
            key={soort}
            className={`btn ${soort === 'licentie' ? 'btn-primary' : ''}`}
            disabled={!!reden(soort) || !!bezig}
            title={reden(soort) ?? undefined}
            onClick={() => void maak(soort)}
          >
            {bezig === soort ? 'Bezig… (Word maakt de PDF)' : soort === 'offerte' ? 'Offerte maken' : 'Licentie maken'}
          </button>
        ))}
      </div>
      {klaar && (
        <div className={`notice ${klaar.waarschuwing ? 'notice-warn' : 'notice-ok'}`}>
          <p>
            {klaar.soort === 'offerte' ? 'Offerte' : 'Licentie'} opgeslagen{klaar.klantmapNieuw ? ' in een nieuwe klantmap' : ''}: <span className="mono small">{klaar.docx}</span>
          </p>
          {klaar.waarschuwing && <p>{klaar.waarschuwing}</p>}
          <div className="input-with-btns">
            <button
              className="btn btn-sm btn-primary"
              title={heeftAdres(klaar.klant.email) ? undefined : 'Er is nog geen e-mailadres van de klant; dat kun je in het mailvenster invullen.'}
              onClick={() => mailDocument(klaar)}
            >
              <Icon name="mail" /> Mailen naar klant
            </button>
            {klaar.pdf && (
              <button className="btn btn-sm" onClick={() => open(klaar.pdf!, 'bestand')}>
                PDF openen
              </button>
            )}
            <button className="btn btn-sm" onClick={() => open(klaar.docx, 'bestand')}>
              Word openen
            </button>
            <button className="btn btn-sm" onClick={() => open(klaar.docx, 'map')}>
              <Icon name="folder" /> Map openen
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
