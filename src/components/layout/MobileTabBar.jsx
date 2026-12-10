import { NavLink, useLocation } from 'react-router-dom'
import Icon from '../Icon.jsx'
import { MOBILE_KEYS, NAV_ITEMS, can } from '../../lib/constants.js'
import { useAuth } from '../../state/AuthContext.jsx'

/**
 * Barra de navegación inferior para móvil.
 * Portada de Lucian UX/UI #041 "Notched bottom tab bar": la pestaña activa
 * se eleva dentro de una burbuja sobre el recorte de la barra.
 */
export default function MobileTabBar({ onMenu }) {
  const { user } = useAuth()
  const location = useLocation()

  const allowed = NAV_ITEMS.filter((item) => can(user, item.key))
  const picked = MOBILE_KEYS.filter((key) => key !== 'menu')
    .map((key) => allowed.find((item) => item.key === key))
    .filter(Boolean)

  const hasMenu = allowed.length > picked.length

  const isActive = (item) =>
    item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to)

  // Si la pantalla abierta no está en la barra, la pestaña activa es "Más":
  // así el indicador nunca señala una sección que no es la actual.
  const match = picked.findIndex((item) => isActive(item))
  const inMenu = hasMenu && match === -1
  const activeIndex = match === -1 ? (hasMenu ? picked.length : 0) : match
  const total = picked.length + (hasMenu ? 1 : 0)

  return (
    <nav
      className="tabbar"
      aria-label="Navegación inferior"
      style={{ '--i': activeIndex, '--n': total }}
    >
      <div className="tabbar__bar" aria-hidden="true" />
      <ul className="tabbar__list">
        {picked.map((item) => {
          const active = isActive(item)
          return (
            <li key={item.key}>
              <NavLink
                to={item.to}
                end={item.to === '/'}
                className={`tabbar__tab ${active ? 'is-active' : ''}`.trim()}
                aria-current={active ? 'page' : undefined}
              >
                <span className="tabbar__icon">
                  <Icon name={item.icon} size={22} />
                </span>
                <span className="tabbar__label">{item.short ?? item.label}</span>
              </NavLink>
            </li>
          )
        })}

        {hasMenu ? (
          <li>
            <button
              type="button"
              className={`tabbar__tab ${inMenu ? 'is-active' : ''}`.trim()}
              onClick={onMenu}
            >
              <span className="tabbar__icon">
                <Icon name="more" size={22} />
              </span>
              <span className="tabbar__label">Más</span>
            </button>
          </li>
        ) : null}
      </ul>
    </nav>
  )
}
