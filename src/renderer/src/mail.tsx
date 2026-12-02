// Het mailvenster: overal hetzelfde (Nieuwe mail, mailen naar de klant, offerte of licentie mailen).
// Versturen gaat via een Combell-mailbox (support@ uit de kluis of een zelf gekoppeld adres); het hoofdproces zet een kopie in Verzonden.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { metHandtekening, standaardHandtekening, type MailBijlage, type MailboxenView, type MailStart, type MailUitkomst } from '../../shared/mail'
import { api, unwrap } from './api'
import { Icon, Modal, useAction, useToast } from './ui'

const MailCtx = createContext<(start?: MailStart) => void>(() => {})

/** Gebeurtenis op window als er een adres gekoppeld of ontkoppeld is (de pagina Mail ververst dan zijn mailboxen). */
export const MAILBOXEN_GEWIJZIGD = 'icares:mailboxen'

/** Opent het mailvenster, eventueel al ingevuld. */
export const useMail = (): ((start?: MailStart) => void) => useContext(MailCtx)

export function MailProvider({ children }: { children: ReactNode }) {
  const [start, setStart] = useState<MailStart | null>(null)
  const [sleutel, setSleutel] = useState(0)
  const open = useCallback((s: MailStart = {}) => {
    setStart(s)
    setSleutel((k) => k + 1)
  }, [])
  return (
    <MailCtx.Provider value={open}>
      {children}
      {start && <MailVenster key={sleutel} start={start} onClose={() => setStart(null)} />}
    </MailCtx.Provider>
  )
}

const kb = (n: number): string => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} kB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

function MailVenster({ start, onClose }: { start: MailStart; onClose: () => void }) {
  const [view, setView] = useState<MailboxenView | null>(null)
  const [laadFout, setLaadFout] = useState('')
  const [van, setVan] = useState('')
  const [aan, setAan] = useState(start.aan ?? '')
  const [cc, setCc] = useState(start.cc ?? '')
  const [bcc, setBcc] = useState('')
  const [toonCc, setToonCc] = useState(!!start.cc)
  const [onderwerp, setOnderwerp] = useState(start.onderwerp ?? '')
  const [tekst, setTekst] = useState(start.tekst ?? '')
  const [bijlagen, setBijlagen] = useState<MailBijlage[]>(start.bijlagen ?? [])
  const [handtekening, setHandtekening] = useState<string | null>(null)
  const [bezig, setBezig] = useState(false)
  const [klaar, setKlaar] = useState<MailUitkomst | null>(null)
  const [gewijzigd, setGewijzigd] = useState(false)
  /** Het paneel "eigen e-mailadres koppelen" (de +) */
  const [koppel, setKoppel] = useState<{ adres: string; wachtwoord: string } | null>(null)
  const [koppelBezig, setKoppelBezig] = useState(false)
  /** Bij beantwoorden/doorsturen: het oorspronkelijke bericht (komt onder tekst en handtekening) */
  const [metCitaat, setMetCitaat] = useState(true)
  const vorige = useRef<string | undefined>(undefined)
  const act = useAction()
  const toast = useToast()

  const box = view?.mailboxen.find((m) => m.id === van)
  const handtekeningVoor = (v: MailboxenView, id: string): string => {
    const m = v.mailboxen.find((x) => x.id === id)
    return m ? (v.handtekeningen[m.adres] ?? standaardHandtekening(v.naam)) : ''
  }
  /** Zet de handtekening van mailbox `id` onder de tekst (en haalt de vorige weg). */
  const zetHandtekening = (h: string): void => {
    const oud = vorige.current
    setTekst((t) => metHandtekening(t, h, oud))
    vorige.current = h
  }

  /** Mailboxen (opnieuw) ophalen en `kies` selecteren, anders de laatst gebruikte, anders de eerste. */
  const laad = async (kies?: string): Promise<void> => {
    const r = await api.mailboxen()
    if (!r.ok) return setLaadFout(r.error)
    const v = r.value
    setView(v)
    const id = [kies, v.laatsteVan].find((x) => x && v.mailboxen.some((m) => m.id === x)) ?? v.mailboxen[0]?.id ?? ''
    setVan(id)
    zetHandtekening(id ? handtekeningVoor(v, id) : '')
  }

  useEffect(() => {
    void laad(start.van)
  }, [])

  const koppelen = async (): Promise<void> => {
    if (!koppel?.adres || !koppel.wachtwoord) return
    setKoppelBezig(true)
    const m = await act(() => unwrap(api.mailKoppelen(koppel.adres, koppel.wachtwoord)), `${koppel.adres} is gekoppeld`)
    setKoppelBezig(false)
    if (!m) return
    setKoppel(null)
    await laad(m.id)
    window.dispatchEvent(new Event(MAILBOXEN_GEWIJZIGD))
  }

  const ontkoppelen = async (): Promise<void> => {
    if (box?.soort !== 'eigen') return
    if (!window.confirm(`${box.adres} ontkoppelen? Het bewaarde wachtwoord wordt van deze pc verwijderd.`)) return
    const ok = await act(() => unwrap(api.mailOntkoppelen(box.adres)).then(() => true), `${box.adres} is ontkoppeld`)
    if (!ok) return
    await laad()
    window.dispatchEvent(new Event(MAILBOXEN_GEWIJZIGD))
  }

  const kiesVan = (id: string): void => {
    setVan(id)
    if (view) zetHandtekening(handtekeningVoor(view, id))
    setHandtekening(null)
  }

  const sluit = (): void => {
    if (bezig) return
    if (gewijzigd && !klaar && !window.confirm('Deze mail is nog niet verstuurd. Venster toch sluiten?')) return
    onClose()
  }

  const bijlageToevoegen = async (): Promise<void> => {
    const nieuw = await act(() => unwrap(api.mailBijlageKiezen()))
    if (!nieuw?.length) return
    setBijlagen((b) => [...b, ...nieuw.filter((n) => !b.some((x) => x.pad.toLowerCase() === n.pad.toLowerCase()))])
    setGewijzigd(true)
  }

  const handtekeningOpslaan = async (): Promise<void> => {
    if (!box || !view || handtekening === null) return
    const ok = await act(() => unwrap(api.mailHandtekening(box.adres, handtekening)).then(() => true), 'Handtekening opgeslagen')
    if (!ok) return
    const nieuw = handtekening.trim() ? handtekening.replace(/\s+$/, '') : ''
    const handtekeningen = { ...view.handtekeningen }
    if (nieuw) handtekeningen[box.adres] = nieuw
    else delete handtekeningen[box.adres]
    setView({ ...view, handtekeningen })
    zetHandtekening(nieuw || standaardHandtekening(view.naam))
    setHandtekening(null)
  }

  const versturen = async (): Promise<void> => {
    setBezig(true)
    const volledig = start.citaat && metCitaat ? `${tekst.replace(/\s+$/, '')}\n\n${start.citaat}` : tekst
    const r = await act(() =>
      unwrap(api.mailVersturen({ van, aan, cc, bcc, onderwerp, tekst: volledig, bijlagen: bijlagen.filter((b) => b.aan).map((b) => b.pad), antwoordOp: start.antwoordOp }))
    )
    setBezig(false)
    if (!r) return
    if (r.waarschuwing) return setKlaar(r)
    toast(`Mail verstuurd naar ${r.ontvangers.join(', ')} · kopie staat in Verzonden`)
    onClose()
  }

  const wijzig = (zet: (v: string) => void) => (e: { target: { value: string } }) => {
    zet(e.target.value)
    setGewijzigd(true)
  }

  if (klaar) {
    return (
      <Modal title="Mail verstuurd" onClose={onClose}>
        <div className="notice notice-warn">
          <p>Verstuurd naar {klaar.ontvangers.join(', ')}.</p>
          <p>{klaar.waarschuwing}</p>
        </div>
        <div className="row-end">
          <button className="btn btn-primary" onClick={onClose} autoFocus>
            Sluiten
          </button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      title={start.onderwerp ? 'Mail versturen' : 'Nieuwe mail'}
      onClose={sluit}
      wide
      // In de titelbalk: zo hoog mogelijk en altijd te zien, ook bij een lange mail
      acties={
        <>
          <button className="btn btn-sm" onClick={sluit} disabled={bezig}>
            Annuleren
          </button>
          <button className="btn btn-sm btn-primary" disabled={!van || !aan.trim() || !onderwerp.trim() || bezig} onClick={() => void versturen()}>
            <Icon name="mail" /> {bezig ? 'Versturen…' : 'Versturen'}
          </button>
        </>
      }
    >
      <div className="mail-venster">
        {laadFout && <div className="notice notice-warn">{laadFout}</div>}
        {view && view.mailboxen.length === 0 && !koppel && <div className="notice notice-warn">Er staat nog geen mailbox klaar. Koppel je eigen e-mailadres met de + naast Van.</div>}
        {view && view.opnieuwKoppelen.length > 0 && (
          <div className="notice notice-warn">
            Het bewaarde wachtwoord van {view.opnieuwKoppelen.join(', ')} kan niet meer geopend worden (bijvoorbeeld na een nieuw dashboardwachtwoord). Koppel het adres opnieuw met
            de +.
          </div>
        )}
        <div className="field">
          <span>Van</span>
          <div className="input-with-btns">
            <select aria-label="Van" value={van} onChange={(e) => kiesVan(e.target.value)} disabled={!view?.mailboxen.length}>
              {!view && <option value="">Mailboxen laden…</option>}
              {view && view.mailboxen.length === 0 && <option value="">Nog geen mailbox</option>}
              {view?.mailboxen.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.adres}
                </option>
              ))}
            </select>
            <button
              className="btn"
              title="Je eigen e-mailadres koppelen"
              aria-label="E-mailadres koppelen"
              disabled={!view?.koppelbaar.length || !!koppel}
              onClick={() => setKoppel({ adres: view?.koppelbaar[0] ?? '', wachtwoord: '' })}
            >
              <Icon name="plus" />
            </button>
          </div>
        </div>
        {koppel && view && (
          <div className="mail-paneel">
            <strong>Eigen e-mailadres koppelen</strong>
            <div className="grid-form">
              <label className="field">
                <span>E-mailadres</span>
                <select value={koppel.adres} onChange={(e) => setKoppel({ ...koppel, adres: e.target.value })}>
                  {view.koppelbaar.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Wachtwoord van deze mailbox</span>
                <input
                  type="password"
                  autoComplete="off"
                  autoFocus
                  value={koppel.wachtwoord}
                  onChange={(e) => setKoppel({ ...koppel, wachtwoord: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void koppelen()
                  }}
                />
              </label>
            </div>
            <p className="muted small">
              Het dashboard test eerst of inloggen bij Combell lukt. Het wachtwoord wordt op deze pc versleuteld bewaard met jouw kluissleutel: alleen jij kunt het gebruiken.
            </p>
            <div className="row-end">
              <button className="btn btn-sm" onClick={() => setKoppel(null)} disabled={koppelBezig}>
                Annuleren
              </button>
              <button className="btn btn-sm btn-primary" disabled={!koppel.wachtwoord || koppelBezig} onClick={() => void koppelen()}>
                {koppelBezig ? 'Inloggen testen…' : 'Koppelen'}
              </button>
            </div>
          </div>
        )}
        <label className="field">
          <span>Aan</span>
          <input value={aan} onChange={wijzig(setAan)} placeholder="naam@organisatie.nl; tweede@organisatie.nl" autoFocus={!start.aan} />
        </label>
        {toonCc ? (
          <div className="grid-form">
            <label className="field">
              <span>Cc</span>
              <input value={cc} onChange={wijzig(setCc)} />
            </label>
            <label className="field">
              <span>Bcc</span>
              <input value={bcc} onChange={wijzig(setBcc)} />
            </label>
          </div>
        ) : (
          <button className="link-btn mail-links" onClick={() => setToonCc(true)}>
            Cc / Bcc toevoegen
          </button>
        )}
        <label className="field">
          <span>Onderwerp</span>
          <input value={onderwerp} onChange={wijzig(setOnderwerp)} />
        </label>
        <label className="field">
          <span>Tekst</span>
          <textarea rows={13} value={tekst} onChange={wijzig(setTekst)} autoFocus={!!start.aan} />
        </label>
        {box &&
          (handtekening === null ? (
            <div className="mail-links-rij">
              <button className="link-btn" onClick={() => setHandtekening(view?.handtekeningen[box.adres] ?? standaardHandtekening(view?.naam ?? ''))}>
                Handtekening voor {box.adres} instellen
              </button>
              {box.soort === 'eigen' && (
                <button className="link-btn" onClick={() => void ontkoppelen()}>
                  {box.adres} ontkoppelen
                </button>
              )}
            </div>
          ) : (
            <div className="mail-paneel">
              <label className="field">
                <span>Handtekening voor {box.adres} (bewaard op deze pc)</span>
                <textarea rows={5} value={handtekening} onChange={(e) => setHandtekening(e.target.value)} />
              </label>
              <div className="row-end">
                <button className="btn btn-sm" onClick={() => setHandtekening(null)}>
                  Annuleren
                </button>
                <button className="btn btn-sm btn-primary" onClick={() => void handtekeningOpslaan()}>
                  Handtekening opslaan
                </button>
              </div>
            </div>
          ))}
        {start.citaat && (
          <div className="mail-citaat">
            <label className="check">
              <input type="checkbox" checked={metCitaat} onChange={(e) => setMetCitaat(e.target.checked)} /> Oorspronkelijk bericht meesturen
            </label>
            {metCitaat && <pre>{start.citaat}</pre>}
          </div>
        )}
        <div className="field">
          <span>Bijlagen</span>
          <div className="mail-bijlagen">
            {bijlagen.length === 0 && <p className="muted small">Geen bijlagen.</p>}
            {bijlagen.map((b, i) => (
              <label key={b.pad} className="check" title={b.pad}>
                <input
                  type="checkbox"
                  checked={b.aan}
                  onChange={(e) => {
                    setBijlagen(bijlagen.map((x, j) => (j === i ? { ...x, aan: e.target.checked } : x)))
                    setGewijzigd(true)
                  }}
                />
                <Icon name="doc" /> {b.naam}
                {b.grootte !== undefined && <span className="muted small"> · {kb(b.grootte)}</span>}
              </label>
            ))}
            <button className="btn btn-sm mail-links" onClick={() => void bijlageToevoegen()}>
              <Icon name="plus" /> Bestand toevoegen…
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
