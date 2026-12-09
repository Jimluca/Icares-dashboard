// Pagina Mail: de inbox van support@ of je eigen gekoppelde adres, een geopende mail, en beantwoorden/doorsturen
// via het gewone mailvenster.
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  antwoordStart,
  datumTijd,
  type AntwoordSoort,
  type InboxView,
  type MailboxenView,
  type MailInhoud,
  type MailInhoudBijlage,
  type MailKop,
  type MailVerzoek,
  MAIL_MENU,
  GEDEELDE_ADRESSEN
} from '../../shared/mail'
import { api, unwrap } from './api'
import { HR_STAFF, type HrMailTaak } from '../../shared/highrise'
import { HOME_GEWIJZIGD } from './Home'
import { MAILBOXEN_GEWIJZIGD, useMail } from './mail'
import { Empty, Icon, useAction, useToast } from './ui'

/** Zo vaak de inbox opnieuw ophalen (nieuwe mail komt er ook meteen bij via de melding) */
const VERVERS_MS = 30 * 1000

/** In de lijst: vandaag de tijd, anders de datum. */
function datumLijst(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const nu = new Date()
  if (d.toDateString() === nu.toDateString()) return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', ...(d.getFullYear() !== nu.getFullYear() ? { year: 'numeric' } : {}) })
}

const kb = (n: number): string => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} kB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

/**
 * HTML-mail veilig tonen: geen scripts (sandbox), niets van internet laden (geen volgpixels), links openen in de browser.
 * Het iframe krijgt daarnaast het beleid van het dashboard zelf mee.
 */
function veiligeHtml(html: string): string {
  return (
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">` +
    `<base target="_blank">` +
    `<style>body{font-family:'Segoe UI',Arial,sans-serif;font-size:14px;color:#0d0e24;margin:16px;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style>` +
    html
  )
}

/**
 * Het kopje Mails in het menu: per naam de mailbox (Jim, Hans, Karin, Jordy, Enzo, Support, Facturen), met het aantal
 * ongelezen mails. Een naam met + is nog niet gekoppeld: klikken opent het koppelen. Een klik op een Windows-melding
 * komt hier ook binnen (`openen` met de mailbox en de mail).
 */
export function MailMenu({ actief, openen }: { actief?: string; openen: (v: MailVerzoek) => void }) {
  const toast = useToast()
  const [ongelezen, setOngelezen] = useState<Record<string, number>>({})
  const [gekoppeld, setGekoppeld] = useState<Set<string> | null>(null)
  const laad = useCallback(() => void api.mailboxen().then((r) => r.ok && setGekoppeld(new Set(r.value.mailboxen.map((m) => m.adres)))), [])
  useEffect(() => {
    laad()
    window.addEventListener(MAILBOXEN_GEWIJZIGD, laad)
    return () => window.removeEventListener(MAILBOXEN_GEWIJZIGD, laad)
  }, [laad])
  useEffect(
    () =>
      api.onMailStatus((s) => {
        setOngelezen((o) => ({ ...o, [s.adres]: s.ongelezen }))
        if (!s.nieuw.length || !s.melden) return
        const l = s.nieuw[s.nieuw.length - 1]
        toast(s.nieuw.length === 1 ? `Nieuwe mail op ${s.adres}: ${l.van || l.vanAdres} – ${l.onderwerp}` : `${s.nieuw.length} nieuwe mails op ${s.adres}`)
      }),
    [toast]
  )
  useEffect(() => api.onMailOpenen((o) => openen({ mailboxId: o.mailboxId, uid: o.uid, nr: Date.now() })), [openen])
  return (
    <div className="nav-section" aria-label="Mails">
      <div className="nav-head">Mails</div>
      {MAIL_MENU.map((m) => {
        const los = gekoppeld !== null && !gekoppeld.has(m.adres)
        const n = ongelezen[m.adres] ?? 0
        return (
          <button
            key={m.adres}
            className={`nav-item nav-sub ${actief === m.adres ? 'active' : ''}`}
            onClick={() => openen({ adres: m.adres, nr: Date.now() })}
            title={los ? `${m.adres} koppelen` : m.adres}
          >
            <Icon name="mail" />
            {m.naam}
            {n > 0 ? (
              <span className="nav-teller" title={`${n} ongelezen`}>
                {n}
              </span>
            ) : (
              los && (
                <span className="nav-plus" aria-label="nog niet gekoppeld">
                  +
                </span>
              )
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Een mailbox uit het menu koppelen: het wachtwoord van die mailbox, alleen voor jou en versleuteld bewaard. */
function KoppelKaart({ adres, onGekoppeld }: { adres: string; onGekoppeld: (id: string) => void }) {
  const act = useAction()
  const [wachtwoord, setWachtwoord] = useState('')
  const [bezig, setBezig] = useState(false)
  const naam = MAIL_MENU.find((m) => m.adres === adres)?.naam ?? adres
  const gedeeld = GEDEELDE_ADRESSEN.includes(adres)
  const koppel = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setBezig(true)
    const m = await act(() => unwrap(api.mailKoppelen(adres, wachtwoord)), `${adres} is gekoppeld`)
    setBezig(false)
    if (!m) return
    setWachtwoord('')
    window.dispatchEvent(new Event(MAILBOXEN_GEWIJZIGD))
    onGekoppeld(m.id)
  }
  return (
    <form className="card stack mail-koppel" onSubmit={(e) => void koppel(e)}>
      <p className="lead">Mail van {naam} koppelen</p>
      <p>
        Vul het wachtwoord van <strong>{adres}</strong> in (het wachtwoord van de mailbox bij Combell). Het dashboard controleert eerst of inloggen lukt en
        bewaart het daarna versleuteld, alleen voor jou en alleen op deze pc.
      </p>
      {gedeeld && (
        <p className="muted small">
          Voor iedereen tegelijk kan de super admin {adres} ook in de kluis zetten (gebruikersnaam = het adres); dan hoeft niemand hem zelf te koppelen.
        </p>
      )}
      <label className="field">
        <span>Wachtwoord van {adres}</span>
        <input type="password" value={wachtwoord} onChange={(e) => setWachtwoord(e.target.value)} autoFocus autoComplete="off" />
      </label>
      <div>
        <button className="btn btn-primary" disabled={bezig || !wachtwoord}>
          {bezig ? 'Inloggen controleren…' : 'Koppelen'}
        </button>
      </div>
    </form>
  )
}

export function MailPagina({ verzoek }: { verzoek?: MailVerzoek }) {
  const mail = useMail()
  const act = useAction()
  const toast = useToast()
  const [meldingen, setMeldingen] = useState<boolean | null>(null)
  /** Na een klik op een melding: deze mail openen zodra de inbox geladen is */
  const teOpenen = useRef<number | null>(null)
  const huidigeBox = useRef('')
  const [boxen, setBoxen] = useState<MailboxenView | null>(null)
  const [boxId, setBoxId] = useState('')
  const [inbox, setInbox] = useState<InboxView | null>(null)
  const [fout, setFout] = useState('')
  const [laden, setLaden] = useState(false)
  const [open, setOpen] = useState<MailInhoud | null>(null)
  const [openUid, setOpenUid] = useState<number | null>(null)
  const [leesBezig, setLeesBezig] = useState(false)
  /** Uit het menu gekozen maar nog niet gekoppeld: eerst koppelen */
  const [koppelAdres, setKoppelAdres] = useState('')
  /** Bij support@ en facturen@: per mail de taak (voor wie, klaar) */
  const [taken, setTaken] = useState<Record<number, HrMailTaak>>({})

  /** Mailboxen (opnieuw) ophalen; de gekozen mailbox blijft staan zolang hij er nog is. */
  const laadBoxen = useCallback(async (): Promise<void> => {
    const r = await api.mailboxen()
    if (!r.ok) return setFout(r.error)
    const v = r.value
    setBoxen(v)
    setBoxId((huidig) =>
      v.mailboxen.some((m) => m.id === huidig) ? huidig : v.mailboxen.some((m) => m.id === v.laatsteVan) ? v.laatsteVan! : (v.mailboxen[0]?.id ?? '')
    )
  }, [])

  useEffect(() => {
    void laadBoxen()
    // Het mailvenster meldt het als er een adres gekoppeld of ontkoppeld is
    const opnieuw = (): void => void laadBoxen()
    window.addEventListener(MAILBOXEN_GEWIJZIGD, opnieuw)
    return () => window.removeEventListener(MAILBOXEN_GEWIJZIGD, opnieuw)
  }, [laadBoxen])

  const verversen = useCallback(async (id: string, stil = false): Promise<void> => {
    if (!id) return
    if (!stil) setLaden(true)
    const r = await api.mailInbox(id, 0)
    if (!stil) setLaden(false)
    if (!r.ok) return setFout(r.error)
    setFout('')
    // Al geladen oudere mails (via "Meer laden") blijven staan
    setInbox((oud) => {
      const nieuw = r.value.koppen
      const grens = nieuw.length ? Math.min(...nieuw.map((n) => n.uid)) : Infinity
      const ouder = (oud?.koppen ?? []).filter((k) => k.uid < grens)
      return { ...r.value, koppen: [...nieuw, ...ouder] }
    })
  }, [])

  useEffect(() => {
    huidigeBox.current = boxId
    setOpen(null)
    setOpenUid(null)
    setInbox(null)
    setFout('')
    if (!boxId) return
    void verversen(boxId)
    const t = setInterval(() => void verversen(boxId, true), VERVERS_MS)
    return () => clearInterval(t)
  }, [boxId, verversen])

  // Nieuwe mail binnen (melding van het hoofdproces): de lijst meteen bijwerken
  useEffect(() => api.onMailStatus((s) => void (s.nieuw.length && s.mailboxId === huidigeBox.current && verversen(s.mailboxId, true))), [verversen])

  useEffect(() => {
    void api.mailMeldingen().then((r) => r.ok && setMeldingen(r.value))
  }, [])

  // Geopend via een melding: naar die mailbox, en de mail openen zodra hij in de lijst staat
  useEffect(() => {
    if (!verzoek || !boxen) return
    teOpenen.current = verzoek.uid ?? null
    // Uit het menu Mails: de mailbox met dat adres, of koppelen als die er nog niet is
    const id = verzoek.mailboxId ?? boxen.mailboxen.find((m) => m.adres === verzoek.adres)?.id
    if (!id) {
      setKoppelAdres(verzoek.adres ?? '')
      return
    }
    setKoppelAdres('')
    if (id === huidigeBox.current) void verversen(id, true)
    else setBoxId(id)
  }, [verzoek?.nr, !!boxen])

  useEffect(() => {
    const uid = teOpenen.current
    const k = uid !== null ? inbox?.koppen.find((x) => x.uid === uid) : undefined
    if (!k) return
    teOpenen.current = null
    void openen(k)
  }, [inbox])

  const zetMeldingen = async (aan: boolean): Promise<void> => {
    const r = await act(() => unwrap(api.mailMeldingen(aan)))
    if (r !== undefined) setMeldingen(r)
  }

  const meerLaden = async (): Promise<void> => {
    if (!inbox) return
    const r = await act(() => unwrap(api.mailInbox(boxId, inbox.koppen.length)))
    if (r) setInbox({ ...r, koppen: [...inbox.koppen, ...r.koppen.filter((k) => !inbox.koppen.some((x) => x.uid === k.uid))] })
  }

  const openen = async (k: MailKop): Promise<void> => {
    setOpenUid(k.uid)
    setOpen(null)
    setLeesBezig(true)
    const m = await act(() => unwrap(api.mailLezen(boxId, k.uid)))
    setLeesBezig(false)
    if (!m) return
    setOpen(m)
    if (!k.gelezen) setInbox((i) => (i ? { ...i, ongelezen: Math.max(0, i.ongelezen - 1), koppen: i.koppen.map((x) => (x.uid === k.uid ? { ...x, gelezen: true } : x)) } : i))
  }

  const reageren = async (soort: AntwoordSoort): Promise<void> => {
    const box = boxen?.mailboxen.find((m) => m.id === boxId)
    if (!open || !box) return
    const start = antwoordStart(open, soort, box.adres, boxId)
    if (soort === 'doorsturen' && open.bijlagen.length) {
      const bijlagen = await act(() => unwrap(api.mailBijlagenDoorsturen(boxId, open.uid)))
      if (!bijlagen) return
      start.bijlagen = bijlagen
    }
    mail(start)
  }

  const opslaan = async (b: MailInhoudBijlage): Promise<void> => {
    if (!open) return
    const p = await act(() => unwrap(api.mailBijlageOpslaan(boxId, open.uid, b.deel)))
    if (p) toast(`Opgeslagen: ${p}`)
  }

  const box = boxen?.mailboxen.find((m) => m.id === boxId)
  const gedeeld = box?.soort === 'gedeeld'

  // Hoe ver elke mail is (taak voor wie, klaar): bij het laden en als er op Home iets verandert
  const laadTaken = useCallback(() => {
    if (!gedeeld || !inbox?.koppen.length) return setTaken({})
    void api.mailTaken(boxId, inbox.koppen.map((k) => ({ uid: k.uid, datum: k.datum, onderwerp: k.onderwerp }))).then((r) => r.ok && setTaken(r.value))
  }, [gedeeld, inbox, boxId])
  useEffect(() => {
    laadTaken()
    window.addEventListener(HOME_GEWIJZIGD, laadTaken)
    const off = api.onHome(laadTaken)
    return () => {
      window.removeEventListener(HOME_GEWIJZIGD, laadTaken)
      off()
    }
  }, [laadTaken])

  const toewijzen = async (assignee: string): Promise<void> => {
    if (!open) return
    const kop = { uid: open.uid, van: open.van, vanAdres: open.vanAdres, onderwerp: open.onderwerp, datum: open.datum }
    const t = await act(() => unwrap(api.mailTaak(boxId, kop, assignee)), assignee ? `Taak voor ${assignee}; staat op Home.` : 'Taak staat op Home, nog voor niemand.')
    if (!t) return
    setTaken((x) => ({ ...x, [open.uid]: { id: t.id, assignee: t.assignee, done: !!t.doneAt } }))
    window.dispatchEvent(new Event(HOME_GEWIJZIGD))
  }
  const openTaak = open ? taken[open.uid] : undefined

  return (
    <div className="page mail-pagina">
      <header className="pane-head">
        <h1>Mail</h1>
        <div className="input-with-btns">
          {meldingen !== null && boxen?.mailboxen.some((m) => m.soort === 'gedeeld') && (
            <label className="check small mail-meldingen" title="Een melding als er nieuwe mail op support@ binnenkomt (zolang het dashboard ontgrendeld is)">
              <input type="checkbox" checked={meldingen} onChange={(e) => void zetMeldingen(e.target.checked)} /> Melding bij nieuwe mail op support@
            </label>
          )}
          {boxen && boxen.mailboxen.length > 0 && (
            <select aria-label="Mailbox" value={boxId} onChange={(e) => setBoxId(e.target.value)}>
              {boxen.mailboxen.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.adres}
                </option>
              ))}
            </select>
          )}
          <button className="btn" onClick={() => void verversen(boxId)} disabled={!boxId || laden}>
            {laden ? 'Laden…' : 'Vernieuwen'}
          </button>
          <button className="btn btn-primary" onClick={() => mail({ van: boxId || undefined })}>
            <Icon name="mail" /> Nieuwe mail
          </button>
        </div>
      </header>

      {koppelAdres && (
        <KoppelKaart
          adres={koppelAdres}
          onGekoppeld={(id) => {
            setKoppelAdres('')
            void laadBoxen().then(() => setBoxId(id))
          }}
        />
      )}
      {!koppelAdres && boxen && boxen.mailboxen.length === 0 && (
        <div className="notice notice-warn">Er staat nog geen mailbox klaar. Klik op Nieuwe mail en koppel je eigen e-mailadres met de + naast Van; daarna staat je inbox hier.</div>
      )}
      {fout && <div className="notice notice-warn">{fout}</div>}

      {boxId && !koppelAdres && (
        <div className="mail-kolommen">
          <section className="mail-lijst" aria-label="Inbox">
            <div className="mail-lijst-kop muted small">
              Inbox{box ? ` van ${box.adres}` : ''}
              {inbox ? ` · ${inbox.ongelezen} ongelezen` : ''}
            </div>
            {!inbox && !fout && <p className="muted small mail-leeg">Inbox laden…</p>}
            {inbox && inbox.koppen.length === 0 && <p className="muted small mail-leeg">De inbox is leeg.</p>}
            {inbox?.koppen.map((k) => (
              <button key={k.uid} className={`mail-item ${k.gelezen ? '' : 'ongelezen'} ${openUid === k.uid ? 'actief' : ''}`} onClick={() => void openen(k)}>
                <span className="mail-item-rij">
                  <span className="mail-van">{k.van || k.vanAdres}</span>
                  <span className="muted small">{datumLijst(k.datum)}</span>
                </span>
                <span className="mail-onderwerp">
                  {k.bijlagen && <Icon name="doc" />}
                  {k.onderwerp}
                </span>
                {taken[k.uid] && (
                  <span className={`mail-taak ${taken[k.uid].done ? 'klaar' : ''}`}>
                    {taken[k.uid].done ? 'Klaar' : taken[k.uid].assignee ? `Taak: ${taken[k.uid].assignee}` : 'Taak: nog niemand'}
                  </span>
                )}
              </button>
            ))}
            {inbox && inbox.koppen.length < inbox.totaal && (
              <button className="btn btn-sm mail-meer" onClick={() => void meerLaden()}>
                Meer laden
              </button>
            )}
          </section>

          <section className="mail-lees" aria-label="Geopende mail">
            {!open ? (
              <Empty>{leesBezig ? 'Mail openen…' : 'Kies een mail uit de lijst.'}</Empty>
            ) : (
              <>
                <div className="mail-lees-kop">
                  <h2>{open.onderwerp || '(geen onderwerp)'}</h2>
                  <div className="small">
                    <strong>{open.van || open.vanAdres}</strong>
                    {open.van && open.van !== open.vanAdres ? <span className="muted"> &lt;{open.vanAdres}&gt;</span> : null}
                    <span className="muted"> · {datumTijd(open.datum)}</span>
                  </div>
                  <div className="small muted">
                    Aan: {open.aan.join(', ') || '–'}
                    {open.cc.length > 0 && ` · Cc: ${open.cc.join(', ')}`}
                  </div>
                  <div className="input-with-btns mail-acties">
                    <button className="btn btn-sm btn-primary" onClick={() => void reageren('beantwoorden')}>
                      Beantwoorden
                    </button>
                    <button className="btn btn-sm" onClick={() => void reageren('allen')}>
                      Allen beantwoorden
                    </button>
                    <button className="btn btn-sm" onClick={() => void reageren('doorsturen')}>
                      Doorsturen
                    </button>
                    {gedeeld && (
                      <select
                        className="mail-toewijzen"
                        value={openTaak ? openTaak.assignee : '-'}
                        onChange={(e) => void toewijzen(e.target.value)}
                        aria-label="Toewijzen aan"
                        title="Maakt een taak van deze mail (op Home) en geeft hem aan iemand"
                      >
                        {!openTaak && (
                          <option value="-" disabled>
                            Toewijzen aan…
                          </option>
                        )}
                        <option value="">{openTaak ? 'Nog niemand' : 'Taak, nog voor niemand'}</option>
                        {HR_STAFF.map((s) => (
                          <option key={s} value={s}>
                            {openTaak ? s : `Toewijzen aan ${s}`}
                          </option>
                        ))}
                      </select>
                    )}
                    {openTaak?.done && <span className="mail-taak klaar">Klaar</span>}
                  </div>
                  {open.bijlagen.length > 0 && (
                    <div className="mail-ontvangen-bijlagen">
                      {open.bijlagen.map((b) => (
                        <button key={b.deel} className="btn btn-sm" title="Opslaan…" onClick={() => void opslaan(b)}>
                          <Icon name="doc" /> {b.naam} <span className="muted small">· {kb(b.grootte)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {open.html ? (
                  <iframe className="mail-html" title="Inhoud van de mail" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={veiligeHtml(open.html)} />
                ) : (
                  <pre className="mail-tekst">{open.tekst}</pre>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
