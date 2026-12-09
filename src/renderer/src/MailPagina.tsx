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
  type MailVerzoek
} from '../../shared/mail'
import { api, unwrap } from './api'
import { MAILBOXEN_GEWIJZIGD, useMail } from './mail'
import { Empty, Icon, useAction, useToast } from './ui'

const VERVERS_MS = 2 * 60 * 1000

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
 * Menu-item Mail met het aantal ongelezen mails op support@, en een melding in het dashboard bij nieuwe mail.
 * Een klik op een Windows-melding komt hier ook binnen (`openen` met de mailbox en de mail).
 */
export function MailMenuKnop({ actief, openen }: { actief: boolean; openen: (v?: MailVerzoek) => void }) {
  const toast = useToast()
  const [ongelezen, setOngelezen] = useState<Record<string, number>>({})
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
  const totaal = Object.values(ongelezen).reduce((a, b) => a + b, 0)
  return (
    <button className={`nav-item ${actief ? 'active' : ''}`} onClick={() => openen()}>
      <Icon name="mail" />
      Mail
      {totaal > 0 && (
        <span className="nav-teller" title={`${totaal} ongelezen op ${Object.keys(ongelezen).join(', ')}`}>
          {totaal}
        </span>
      )}
    </button>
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
    if (!verzoek) return
    teOpenen.current = verzoek.uid ?? null
    if (verzoek.mailboxId === huidigeBox.current) void verversen(verzoek.mailboxId, true)
    else setBoxId(verzoek.mailboxId)
  }, [verzoek?.nr])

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

      {boxen && boxen.mailboxen.length === 0 && (
        <div className="notice notice-warn">Er staat nog geen mailbox klaar. Klik op Nieuwe mail en koppel je eigen e-mailadres met de + naast Van; daarna staat je inbox hier.</div>
      )}
      {fout && <div className="notice notice-warn">{fout}</div>}

      {boxId && (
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
