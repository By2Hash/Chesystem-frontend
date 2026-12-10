import { NavLink } from 'react-router-dom'
import Icon from '../Icon.jsx'
import { NAV_ITEMS, can } from '../../lib/constants.js'
import { useAuth } from '../../state/AuthContext.jsx'
import { useSync } from '../../state/SyncContext.jsx'
import { useTheme } from '../../state/ThemeContext.jsx'

/**
 * Navegación lateral de escritorio.
 * Inspirada en Lucian UX/UI #040 "Expanding side rail": colapsada muestra
 * solo iconos y al expandirse las etiquetas aparecen.
 */
export default function Sidebar({ collapsed, onToggle, onNavigate, mobile = false }) {
  const { user } = useAuth()
  const { pending, online } = useSync()
  const { theme, cycleTheme } = useTheme()

  const items = NAV_ITEMS.filter((item) => can(user, item.key))

  return (
    <aside className={`sidebar ${collapsed ? 'is-collapsed' : ''} ${mobile ? 'is-mobile' : ''}`.trim()}>
      <div className="sidebar__brand">
        <span className="brand-logo" aria-hidden="true">
          CS
        </span>
        <span className="sidebar__brand-text">
          <b>CheSystem</b>
          <small>Che Salame · Distribuidora</small>
        </span>
      </div>

      <p className="sidebar__label">Gestión operativa</p>

      <nav className="sidebar__nav" aria-label="Navegación principal">
        {items.map((item) => (
          <NavLink
            key={item.key}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
            onClick={onNavigate}
            title={collapsed ? item.label : undefined}
          >
            <Icon name={item.icon} size={20} />
            <span className="nav-link__label">{item.label}</span>
            {item.key === 'transfers' ? null : null}
          </NavLink>
        ))}
      </nav>

      <div className="sidebar__foot">
        <div className={`sync-pill ${online ? 'is-on' : 'is-off'}`}>
          <span className="sync-pill__dot" aria-hidden="true" />
          <span className="sync-pill__text">
            {online ? 'En línea · sincronizado' : `Sin conexión${pending ? ` · ${pending} pend.` : ''}`}
          </span>
        </div>

        <button type="button" className="link-button" onClick={cycleTheme}>
          Tema: {theme === 'auto' ? 'automático' : theme === 'dark' ? 'oscuro' : 'claro'}
        </button>

        <button type="button" className="link-button" onClick={onToggle}>
          {collapsed ? 'Expandir menú' : 'Colapsar menú'}
        </button>
      </div>
    </aside>
  )
}
