import { Suspense, useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import Sidebar from './Sidebar.jsx'
import Topbar from './Topbar.jsx'
import MobileTabBar from './MobileTabBar.jsx'
import { SkeletonCard } from '../ui/Skeleton.jsx'

/** Mientras baja el fragmento de la pantalla pedida. */
function PageLoading() {
  return (
    <div className="stack" aria-busy="true" aria-live="polite">
      <SkeletonCard />
      <SkeletonCard />
    </div>
  )
}

export default function AppShell() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('cs.sidebar') === '1')
  const location = useLocation()

  // El menú móvil queda abierto solo mientras no cambie la pantalla, así no
  // hace falta un efecto que lo cierre al navegar.
  const [drawer, setDrawer] = useState({ open: false, path: location.pathname })
  const drawerOpen = drawer.open && drawer.path === location.pathname
  const openDrawer = () => setDrawer({ open: true, path: location.pathname })
  const closeDrawer = () => setDrawer((current) => ({ ...current, open: false }))

  // Bloquea el scroll cuando el drawer está abierto y lo cierra con Escape.
  useEffect(() => {
    if (!drawerOpen) return undefined

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setDrawer((current) => ({ ...current, open: false }))
      }
    }

    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.body.style.overflow = ''
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [drawerOpen])

  const toggleCollapsed = () => {
    setCollapsed((current) => {
      localStorage.setItem('cs.sidebar', current ? '0' : '1')
      return !current
    })
  }

  return (
    <div className={`shell ${collapsed ? 'is-collapsed' : ''}`.trim()}>
      <a className="skip-link" href="#main">
        Saltar al contenido
      </a>

      <Sidebar collapsed={collapsed} onToggle={toggleCollapsed} />

      <div className={`drawer ${drawerOpen ? 'is-open' : ''}`.trim()} aria-hidden={!drawerOpen}>
        <div className="drawer__backdrop" onClick={closeDrawer} aria-hidden="true" />
        <div className="drawer__panel">
          <Sidebar mobile collapsed={false} onToggle={closeDrawer} onNavigate={closeDrawer} />
        </div>
      </div>

      <div className="main-wrap">
        <Topbar onMenu={openDrawer} />
        <main className="main" id="main" tabIndex={-1}>
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <MobileTabBar onMenu={openDrawer} />
    </div>
  )
}
