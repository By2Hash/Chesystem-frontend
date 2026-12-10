import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../lib/db.js'
import { roleLabel } from '../../lib/constants.js'
import { initials, fmtTime } from '../../lib/format.js'
import { useAuth } from '../../state/AuthContext.jsx'
import { useTheme } from '../../state/ThemeContext.jsx'
import { useSync } from '../../state/SyncContext.jsx'
import Icon from '../Icon.jsx'
import { IconButton } from '../ui/Button.jsx'
import OfflineBanner from '../ui/OfflineBanner.jsx'
import { useInstallPrompt } from '../../pwa/useInstallPrompt.js'

export default function Topbar({ onMenu }) {
  const { user, branchId, setActiveBranch, signOut } = useAuth()
  const { resolved, cycleTheme } = useTheme()
  const { online, lastSync, flush, syncing, pending } = useSync()
  const { canInstall, promptInstall } = useInstallPrompt()

  const branches = useLiveQuery(() => db.sucursales.toArray(), [], [])
  const isOwner = user?.role === 'dueno'
  const activeBranch = branches.find((b) => b.idSucursal === branchId)

  return (
    <header className="topbar">
      <button type="button" className="btn btn--ghost btn--icon topbar__menu" onClick={onMenu} aria-label="Abrir menú">
        <Icon name="menu" size={22} />
      </button>

      {isOwner ? (
        <label className="ctx">
          <span className={`ctx__dot ${online ? 'is-on' : 'is-off'}`} aria-hidden="true" />
          <span className="sr-only">Sucursal activa</span>
          <select
            value={branchId ?? 'all'}
            onChange={(event) => setActiveBranch(event.target.value)}
            aria-label="Sucursal activa"
          >
            {branches.map((branch) => (
              <option key={branch.idSucursal} value={branch.idSucursal}>
                {branch.nombreCorto ? `${branch.nombre} · ${branch.nombreCorto}` : branch.nombre}
              </option>
            ))}
            <option value="all">Consolidado general</option>
          </select>
        </label>
      ) : (
        <div className="ctx ctx--static">
          <span className={`ctx__dot ${online ? 'is-on' : 'is-off'}`} aria-hidden="true" />
          <span>
            {activeBranch
              ? `${activeBranch.nombre} · ${activeBranch.nombreCorto ?? ''}`
              : 'Sucursal'}
          </span>
        </div>
      )}

      <div className="topbar__spacer" />

      <OfflineBanner />

      {online && pending > 0 ? (
        <IconButton
          icon="refresh"
          label={syncing ? 'Sincronizando' : 'Sincronizar cambios pendientes'}
          onClick={flush}
          disabled={syncing}
          className="topbar__sync"
        />
      ) : null}

      {canInstall ? (
        <button type="button" className="btn btn--secondary btn--sm topbar__install" onClick={promptInstall}>
          <Icon name="install" size={16} />
          <span>Instalar</span>
        </button>
      ) : null}

      <button
        type="button"
        className="btn btn--ghost btn--icon"
        onClick={cycleTheme}
        aria-label={`Tema ${resolved === 'dark' ? 'oscuro' : 'claro'} activo. Cambiar tema`}
        title={`Tema: ${resolved === 'dark' ? 'oscuro' : 'claro'}`}
      >
        <Icon name={resolved === 'dark' ? 'sun' : 'moon'} size={20} />
      </button>

      <div className="userbox">
        <span className="avatar" aria-hidden="true">
          {initials(user?.fullName)}
        </span>
        <span className="userbox__text">
          <b>{user?.fullName}</b>
          <small>{roleLabel(user?.rol)}</small>
        </span>
        <IconButton icon="logout" label="Cerrar sesión" onClick={() => signOut()} />
      </div>

      <span className="sr-only" role="status" aria-live="polite">
        {online ? 'En línea' : 'Sin conexión'}
        {lastSync ? `, última sincronización ${fmtTime(lastSync)}` : ''}
      </span>
    </header>
  )
}
