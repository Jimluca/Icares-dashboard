import { useEffect, useState } from 'react'
import type { Library } from '../../shared/m365'
import { api, unwrap } from './api'
import { announceM365, useM365Status } from './m365'
import { Icon, useAction } from './ui'

/** Het blok "Microsoft 365" op Deze pc: de twee ID's uit Entra, koppelen en de bibliotheken. */
export function M365Settings() {
  const { status } = useM365Status()
  const [clientId, setClientId] = useState('')
  const [tenantId, setTenantId] = useState('')
  const [libraries, setLibraries] = useState<Library[]>([])
  const [site, setSite] = useState('')
  const act = useAction()

  useEffect(() => {
    if (!status) return
    setClientId(status.clientId)
    setTenantId(status.tenantId)
    void api.m365Libraries().then((r) => r.ok && setLibraries(r.value))
  }, [status])

  const save = async (): Promise<void> => {
    const s = await act(() => unwrap(api.m365Configure(clientId, tenantId)), 'Microsoft 365-instellingen opgeslagen.')
    if (s) announceM365(s)
  }
  const connect = async (): Promise<void> => {
    const s = await act(() => unwrap(api.m365Connect()), 'Gekoppeld met Microsoft 365.')
    if (s) announceM365(s)
  }
  const disconnect = async (): Promise<void> => {
    const s = await act(() => unwrap(api.m365Disconnect()), 'Ontkoppeld van Microsoft 365.')
    if (s) announceM365(s)
  }
  const add = async (): Promise<void> => {
    const list = await act(() => unwrap(api.m365AddLibrary(site)), `${site.trim()} toegevoegd.`)
    if (list) {
      setLibraries(list)
      setSite('')
    }
  }
  const remove = async (l: Library): Promise<void> => {
    const list = await act(() => unwrap(api.m365RemoveLibrary(l.id)), `${l.name} verwijderd.`)
    if (list) setLibraries(list)
  }

  if (!status) return null
  const changed = clientId.trim() !== status.clientId || tenantId.trim() !== status.tenantId

  return (
    <>
      <h2 className="section-title">Microsoft 365</h2>
      <div className="card stack">
        <p className="muted small">
          Voor Documenten en Wie is wie. De ID's van de app-registratie "Icares Dashboard" in Microsoft Entra staan al ingevuld; pas ze alleen aan als de beheerder een nieuwe registratie maakt. Het zijn geen geheimen.
        </p>
        <div className="grid-form">
          <label className="field">
            <span>Toepassings-id (client)</span>
            <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" spellCheck={false} />
          </label>
          <label className="field">
            <span>Map-id (tenant)</span>
            <input value={tenantId} onChange={(e) => setTenantId(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" spellCheck={false} />
          </label>
        </div>
        <div className="row-between">
          <span>
            {status.connected ? (
              <span className="pill pill-ok">Gekoppeld als {status.account}</span>
            ) : status.configured ? (
              <span className="pill">Nog niet gekoppeld</span>
            ) : (
              <span className="pill pill-nok">Nog niet ingesteld</span>
            )}
          </span>
          <span className="row-end">
            {changed && (
              <button className="btn btn-primary btn-sm" onClick={() => void save()}>
                Opslaan
              </button>
            )}
            {!changed && status.configured && !status.connected && (
              <button className="btn btn-primary btn-sm" onClick={() => void connect()}>
                Koppelen
              </button>
            )}
            {status.connected && (
              <button className="btn btn-sm" onClick={() => void disconnect()}>
                Ontkoppelen
              </button>
            )}
          </span>
        </div>

        {status.connected && (
          <>
            <div className="field-label">Bibliotheken</div>
            {libraries.length === 0 && <p className="muted small">Nog geen bibliotheken gevonden. Koppel opnieuw of voeg een site toe.</p>}
            {libraries.map((l) => (
              <div key={l.id} className="row-between lib-row">
                <span>
                  <Icon name="folder" /> <strong>{l.name}</strong> <span className="muted small">op deze pc: Icares B.V\{l.localFolder}</span>
                </span>
                <button className="btn btn-sm" onClick={() => void remove(l)}>
                  Verwijderen
                </button>
              </div>
            ))}
            <div className="input-with-btns">
              <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="Naam van een SharePoint-site, bijv. Directie" aria-label="Site toevoegen" />
              <button className="btn btn-sm" onClick={() => void add()} disabled={!site.trim()}>
                Toevoegen
              </button>
            </div>
          </>
        )}
      </div>
    </>
  )
}
