// Het mailvenster: overal hetzelfde (Nieuwe mail, mailen naar de klant, offerte of licentie mailen).
// Versturen gaat via een Combell-mailbox uit de kluis; het hoofdproces zet een kopie in Verzonden.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { metHandtekening, standaardHandtekening, type MailBijlage, type MailboxenView, type MailStart, type MailUitkomst } from '../../shared/mail'
import { api, unwrap } from './api'
import { Icon, Modal, useAction, useToast } from './ui'

const MailCtx = createContext<(start?: MailStart) => void>(() => {})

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

  useEffect(() => {
    void api.mailboxen().then((r) => {
      if (!r.ok) return setLaadFout(r.error)
      const v = r.value
      setView(v)
      const id = v.mailboxen.some((m) => m.id === v.laatsteVan) ? v.laatsteVan! : (v.mailboxen[0]?.id ?? '')
      setVan(id)
      if (id) zetHandtekening(handtekeningVoor(v, id))
    })
  }, [])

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
    const r = await act(() => unwrap(api.mailVersturen({ van, aan, cc, bcc, onderwerp, tekst, bijlagen: bijlagen.filter((b) => b.aan).map((b) => b.pad) })))
    setBezig(false)
    if (!r) return
    if (r.waarschuwing) return setKlaar(r)
    toast(`Mail verstuurd naar ${r.ontvangers.join(', ')} · kopie staat in Verzonden`)
    onClose()
  }

  const dubbel = (adres: string): boolean => (view?.mailboxen.filter((m) => m.adres === adres).length ?? 0) > 1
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
    <Modal title={start.onderwerp ? 'Mail versturen' : 'Nieuwe mail'} onClose={sluit} wide>
      <div className="mail-venster">
        {laadFout && <div className="notice notice-warn">{laadFout}</div>}
        {view && view.mailboxen.length === 0 && (
          <div className="notice notice-warn">
            <p>Er staat nog geen Combell-mailbox in de kluis waar jij bij kunt.</p>
            <p>
              De super admin voegt die toe bij Wachtwoorden: een vermelding met <strong>Combell</strong> in de titel (bijvoorbeeld "Combell – naam@icares.nl"), het e-mailadres als
              gebruikersnaam en het mailwachtwoord, in een groep waar jij bij kunt. Gedeelde adressen zoals info@ in een groep voor iedereen.
            </p>
          </div>
        )}
        <label className="field">
          <span>Van</span>
          <select value={van} onChange={(e) => kiesVan(e.target.value)} disabled={!view?.mailboxen.length}>
            {!view && <option value="">Mailboxen laden…</option>}
            {view?.mailboxen.map((m) => (
              <option key={m.id} value={m.id}>
                {m.adres}
                {dubbel(m.adres) ? ` (${m.titel})` : ''}
              </option>
            ))}
          </select>
        </label>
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
            <button className="link-btn mail-links" onClick={() => setHandtekening(view?.handtekeningen[box.adres] ?? standaardHandtekening(view?.naam ?? ''))}>
              Handtekening voor {box.adres} instellen
            </button>
          ) : (
            <div className="mail-handtekening">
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
      <div className="row-end mail-knoppen">
        <button className="btn" onClick={sluit} disabled={bezig}>
          Annuleren
        </button>
        <button className="btn btn-primary" disabled={!van || !aan.trim() || !onderwerp.trim() || bezig} onClick={() => void versturen()}>
          <Icon name="mail" /> {bezig ? 'Versturen…' : 'Versturen'}
        </button>
      </div>
    </Modal>
  )
}
