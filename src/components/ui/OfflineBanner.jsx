// ---------------------------------------------------------------------------
// Banner de estado de conexión y cola.
// Portado de Lucian UX/UI #091 "Offline message queue": los arcos de Wi-Fi
// parpadean cuando busca señal y el banner se pone verde al reconectar.
// ---------------------------------------------------------------------------
import Icon from '../Icon.jsx'
import { useSync } from '../../state/SyncContext.jsx'

export default function OfflineBanner() {
  const { online, pending, syncing, flush, lastSync } = useSync()

  if (online && pending === 0) return null

  const state = !online ? 'offline' : pending > 0 ? 'pending' : 'ok'

  return (
    <div className={`lx-offline lx-offline--${state}`} role="status" aria-live="polite">
      <span className="lx-offline__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          {state === 'offline' ? (
            <>
              <path className="a a3" d="M2.8 9.2a13.2 13.2 0 0 1 18.4 0" />
              <path className="a a2" d="M5.7 12.4a9 9 0 0 1 12.6 0" />
              <path className="a" d="M8.6 15.6a4.8 4.8 0 0 1 6.8 0" />
              <circle cx="12" cy="19" r="1.3" fill="currentColor" stroke="none" />
              <path className="cross" d="M4.5 3.5l15 17" />
            </>
          ) : (
            <>
              <path d="M2.8 9.2a13.2 13.2 0 0 1 18.4 0" />
              <path d="M5.7 12.4a9 9 0 0 1 12.6 0" />
              <path d="M8.6 15.6a4.8 4.8 0 0 1 6.8 0" />
              <circle cx="12" cy="19" r="1.3" fill="currentColor" stroke="none" />
            </>
          )}
        </svg>
      </span>

      <span className="lx-offline__text">
        {state === 'offline' ? (
          <>
            <b>Sin conexión</b>
            <small>
              {pending > 0
                ? `${pending} ${pending === 1 ? 'cambio guardado' : 'cambios guardados'} · se envían al volver`
                : 'Todo se guarda en este dispositivo'}
            </small>
          </>
        ) : (
          <>
            <b>
              {pending} {pending === 1 ? 'cambio pendiente' : 'cambios pendientes'}
            </b>
            <small>
              {lastSync
                ? `Última sincronización: ${new Date(lastSync).toLocaleTimeString('es-AR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`
                : 'Todavía no sincronizaste'}
            </small>
          </>
        )}
      </span>

      {online && pending > 0 ? (
        <button type="button" className="lx-offline__action" onClick={flush} disabled={syncing}>
          <Icon name="refresh" size={15} />
          {syncing ? 'Enviando…' : 'Sincronizar'}
        </button>
      ) : null}
    </div>
  )
}
