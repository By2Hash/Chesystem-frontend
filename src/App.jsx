import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'

import AppShell from './components/layout/AppShell.jsx'
import { ThemeProvider } from './state/ThemeContext.jsx'
import { ToastProvider } from './state/ToastContext.jsx'
import { ConfirmProvider } from './state/ConfirmContext.jsx'
import { AuthProvider, useAuth } from './state/AuthContext.jsx'
import { SyncProvider } from './state/SyncContext.jsx'
import UpdatePrompt from './pwa/UpdatePrompt.jsx'
import { can, homeFor } from './lib/constants.js'

// Cada pantalla se descarga solo cuando hace falta: el arranque queda liviano.
// El service worker igual precachea todos los fragmentos, así que sigue
// funcionando sin conexión después de la primera visita.
const LoginPage = lazy(() => import('./features/auth/LoginPage.jsx'))
const DashboardPage = lazy(() => import('./features/dashboard/DashboardPage.jsx'))
const PosPage = lazy(() => import('./features/pos/PosPage.jsx'))
const CajaPage = lazy(() => import('./features/caja/CajaPage.jsx'))
const StockPage = lazy(() => import('./features/stock/StockPage.jsx'))
const TransfersPage = lazy(() => import('./features/transfers/TransfersPage.jsx'))
const HistoryPage = lazy(() => import('./features/history/HistoryPage.jsx'))
const AuditPage = lazy(() => import('./features/audit/AuditPage.jsx'))
const UsersPage = lazy(() => import('./features/users/UsersPage.jsx'))
const SettingsPage = lazy(() => import('./features/settings/SettingsPage.jsx'))
const NotFoundPage = lazy(() => import('./features/NotFoundPage.jsx'))

/** Pantalla de arranque mientras se restaura la sesión. */
function BootScreen() {
  return (
    <div className="boot" role="status" aria-live="polite">
      <span className="boot__spinner" aria-hidden="true" />
      <p>Cargando CheSystem…</p>
    </div>
  )
}

/** A dónde va cada rol al entrar (definido en constants.js). */

/** Exige sesión iniciada. */
function Protected({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <BootScreen />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return children
}

/** Exige un permiso concreto según el rol. */
function Guard({ perm, children }) {
  const { user } = useAuth()
  if (!can(user, perm)) return <Navigate to={homeFor(user)} replace />
  return children
}

/** La raíz depende del rol: el dueño ve el panel, la empleada el POS. */
function HomeRedirect() {
  const { user } = useAuth()
  return <Navigate to={homeFor(user)} replace />
}

function PublicOnly({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <BootScreen />
  if (user) return <Navigate to={homeFor(user)} replace />
  return children
}

function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicOnly>
            <LoginPage />
          </PublicOnly>
        }
      />

      <Route
        element={
          <Protected>
            <AppShell />
          </Protected>
        }
      >
        <Route
          index
          element={
            <Guard perm="dashboard">
              <DashboardPage />
            </Guard>
          }
        />

        <Route
          path="pos"
          element={
            <Guard perm="pos">
              <PosPage />
            </Guard>
          }
        />

        <Route
          path="caja"
          element={
            <Guard perm="caja">
              <CajaPage />
            </Guard>
          }
        />

        <Route
          path="stock"
          element={
            <Guard perm="stock">
              <StockPage />
            </Guard>
          }
        />

        <Route
          path="transferencias"
          element={
            <Guard perm="transfers">
              <TransfersPage />
            </Guard>
          }
        />

        <Route
          path="historial"
          element={
            <Guard perm="history">
              <HistoryPage />
            </Guard>
          }
        />

        <Route
          path="auditoria"
          element={
            <Guard perm="audit">
              <AuditPage />
            </Guard>
          }
        />

        <Route
          path="usuarios"
          element={
            <Guard perm="users">
              <UsersPage />
            </Guard>
          }
        />

        <Route
          path="ajustes"
          element={
            <Guard perm="settings">
              <SettingsPage />
            </Guard>
          }
        />

        <Route path="inicio" element={<HomeRedirect />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <ConfirmProvider>
          <AuthProvider>
            <SyncProvider>
              <BrowserRouter>
                <Suspense fallback={<BootScreen />}>
                  <AppRoutes />
                </Suspense>
              </BrowserRouter>
              <UpdatePrompt />
            </SyncProvider>
          </AuthProvider>
        </ConfirmProvider>
      </ToastProvider>
    </ThemeProvider>
  )
}
