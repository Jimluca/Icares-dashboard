// Mailbox: Outlook op het web ín het dashboard (geen apart venster). Elke mailbox een eigen tabblad en een eigen login.
import { createElement, useEffect, useRef, useState } from 'react'
import type { HrMailbox } from '../../shared/highrise'
import { api } from './api'
import { Confirm, Icon, useToast } from './ui'

/** Zonder "Electron/…" en de app-naam, zodat Microsoft het als gewone Chrome behandelt. */
const UA = navigator.userAgent.replace(/\s(?!(?:Mozilla|AppleWebKit|Chrome|Safari)\/)[\w.-]+\/[\w.-]+/g, '')

type WebviewEl = HTMLElement & { reload(): void; loadURL(url: string): Promise<void> }

const webviewOf = (b: HrMailbox): WebviewEl | null => document.querySelector(`webview[partition="${b.partition}"]`)

export function Mailbox({ hidden }: { hidden: boolean }) {
  const [boxes, setBoxes] = useState<HrMailbox[] | null>(null)
  const [active, setActive] = useState<string>('')
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<HrMailbox | null>(null)
  const toast = useToast()

  useEffect(() => {
    void api.mailboxList().then((r) => {
      if (!r.ok) return setError(r.error)
      setBoxes(r.value)
      setActive(r.value[0]?.address ?? 'add')
    })
  }, [])

  const added = (list: HrMailbox[], address: string): void => {
    setBoxes(list)
    setActive(list.find((b) => b.address === address.trim().toLowerCase())?.address ?? list[list.length - 1]?.address ?? 'add')
  }

  const remove = async (b: HrMailbox): Promise<void> => {
    const r = await api.mailboxRemove(b.address)
    if (!r.ok) return setError(r.error)
    setBoxes(r.value)
    setActive(r.value[0]?.address ?? 'add')
    toast(`${b.address} is ontkoppeld.`)
  }

  const current = boxes?.find((b) => b.address === active)
  return (
    <div className={`hr-mailbox ${hidden ? 'is-hidden' : ''}`} aria-hidden={hidden}>
      <div className="hr-mail-tabs" role="tablist" aria-label="Mailboxen">
        {boxes?.map((b) => (
          <button key={b.address} role="tab" aria-selected={active === b.address} className={active === b.address ? 'on' : ''} onClick={() => setActive(b.address)}>
            <Icon name="mail" />
            {b.address}
          </button>
        ))}
        <button role="tab" aria-selected={active === 'add'} className={active === 'add' ? 'on' : ''} onClick={() => setActive('add')}>
          <Icon name="plus" />
          Mailbox koppelen
        </button>
        {current && (
          <span className="hr-mail-tools">
            <button className="btn btn-sm" onClick={() => void webviewOf(current)?.loadURL(current.url)} title="Terug naar de inbox">
              Inbox
            </button>
            <button className="btn btn-sm" onClick={() => webviewOf(current)?.reload()} title="Opnieuw laden">
              Vernieuwen
            </button>
            <button className="link-btn hr-danger-link" onClick={() => setConfirm(current)}>
              Ontkoppelen
            </button>
          </span>
        )}
      </div>
      {error && <div className="notice notice-danger hr-mail-error">{error}</div>}
      <div className="hr-mail-body">
        {boxes?.map((b) => <MailView key={b.address} box={b} visible={!hidden && active === b.address} />)}
        {active === 'add' && <AddMailbox onAdded={added} />}
      </div>
      {confirm && (
        <Confirm
          title="Mailbox ontkoppelen"
          text={`${confirm.address} verdwijnt uit het dashboard en je wordt hier uitgelogd voor deze mailbox. De mail zelf blijft gewoon bestaan.`}
          confirmLabel="Ontkoppelen"
          onConfirm={() => {
            const b = confirm
            setConfirm(null)
            void remove(b)
          }}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  )
}

/** Eén mailbox: Outlook op het web in een webview met een eigen sessie. Blijft geladen als je naar een ander tabblad gaat. */
function MailView({ box, visible }: { box: HrMailbox; visible: boolean }) {
  const ref = useRef<WebviewEl>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState('')
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const start = (): void => {
      setLoading(true)
      setFailed('')
    }
    const stop = (): void => setLoading(false)
    const fail = (e: Event): void => {
      const x = e as Event & { errorCode?: number; errorDescription?: string; isMainFrame?: boolean }
      // -3 = afgebroken (bijv. doorgestuurd naar het inlogscherm): geen echte fout
      if (x.isMainFrame === false || x.errorCode === -3) return
      setFailed(x.errorDescription || 'Outlook kon niet geladen worden.')
      setLoading(false)
    }
    el.addEventListener('did-start-loading', start)
    el.addEventListener('did-stop-loading', stop)
    el.addEventListener('did-fail-load', fail)
    return () => {
      el.removeEventListener('did-start-loading', start)
      el.removeEventListener('did-stop-loading', stop)
      el.removeEventListener('did-fail-load', fail)
    }
  }, [])
  return (
    <div className={`hr-mail-view ${visible ? '' : 'is-hidden'}`} data-mailbox={box.address}>
      {createElement('webview', { ref, src: box.url, partition: box.partition, useragent: UA, className: 'hr-webview' })}
      {visible && loading && <div className="hr-mail-loading">Outlook laden…</div>}
      {visible && failed && (
        <div className="notice notice-danger hr-mail-failed">
          {failed} Controleer de internetverbinding.{' '}
          <button className="link-btn" onClick={() => ref.current?.reload()}>
            Opnieuw proberen
          </button>
        </div>
      )}
    </div>
  )
}

function AddMailbox({ onAdded }: { onAdded: (list: HrMailbox[], address: string) => void }) {
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const add = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    const r = await api.mailboxAdd(address)
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setError('')
    onAdded(r.value, address)
    setAddress('')
  }
  return (
    <form className="card stack hr-mail-add" onSubmit={(e) => void add(e)} noValidate>
      <h2>Mailbox koppelen</h2>
      <p>
        Outlook opent hier in het dashboard, niet in een apart venster. Je logt één keer in bij Microsoft; daarna blijft de mailbox op deze pc gekoppeld. Heb je
        meer mailboxen, bijvoorbeeld <code>support@icares.nl</code>? Koppel ze allemaal: elke mailbox krijgt een eigen tabblad en een eigen login.
      </p>
      <label className="field">
        <span>E-mailadres van de mailbox</span>
        <input type="email" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="naam@icares.nl" autoFocus />
      </label>
      {error && <div className="notice notice-danger">{error}</div>}
      <div>
        <button className="btn btn-primary" disabled={busy || !address.trim()}>
          Koppelen
        </button>
      </div>
      <p className="muted small">
        Het dashboard ziet en bewaart je wachtwoord niet: je logt in op de inlogpagina van Microsoft. Verstuurde mail gaat in bcc naar de Highrise-dropbox via een
        regel in Exchange die de systeembeheerder instelt, zodat ook mail vanaf je telefoon in Highrise komt.
      </p>
    </form>
  )
}
