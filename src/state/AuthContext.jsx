import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import {
  db,
  readSessionId,
  writeSessionId,
  clearSessionId,
  setSetting,
  writeToken,
} from '../lib/db.js'
import { login as loginRequest, toSession } from '../lib/auth.js'
import { AUTH_EXPIRED_EVENT } from '../lib/api.js'
import { syncNow } from '../lib/sync.js'

const AuthContext = createContext(null)
const BRANCH_KEY = 'cs.branch'

const readBranch = () => {
  try {
    return localStorage.getItem(BRANCH_KEY) || null
  } catch {
    return null
  }
}
const writeBranch = (value) => {
  try {
    localStorage.setItem(BRANCH_KEY, String(value))
  } catch {
    // Sin almacenamiento: la sucursal elegida dura hasta recargar.
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  // Si no hay sesión guardada, no hay nada que esperar: arrancamos sin carga.
  const [loading, setLoading] = useState(() => Boolean(readSessionId()))
  const [activeBranch, setActiveBranchState] = useState(readBranch)
  /** Motivo por el que se cerró la sesión sola (se muestra en el login). */
  const [notice, setNotice] = useState('')

  // Restaurar sesión guardada.
  useEffect(() => {
    let alive = true
    const id = readSessionId()
    if (!id) return () => { alive = false }

    db.usuarios
      .get(id)
      .then((found) => {
        if (!alive) return
        const session = found && found.activo ? toSession(found) : null
        setUser(session)
        if (!session) clearSessionId()
      })
      .catch(() => alive && setUser(null))
      .finally(() => alive && setLoading(false))

    return () => {
      alive = false
    }
  }, [])

  const signOut = useCallback((reason = '') => {
    clearSessionId()
    setUser(null)
    setNotice(reason)
  }, [])

  // El servidor rechazó el token (venció, o el dueño desactivó la cuenta):
  // se cierra la sesión. Lo que quedó en la cola se sube al volver a entrar.
  useEffect(() => {
    const onExpired = () =>
      signOut('La sesión venció o la cuenta cambió. Volvé a ingresar para seguir sincronizando.')
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired)
  }, [signOut])

  const setActiveBranch = useCallback((branchId) => {
    setActiveBranchState(branchId)
    writeBranch(branchId)
    setSetting('activeBranch', branchId).catch(() => {})
  }, [])

  /**
   * Primera sincronización después de entrar. Si el dispositivo está vacío
   * (primer ingreso) se espera a que bajen sucursales y productos; si no, corre
   * en segundo plano.
   */
  const initialSync = useCallback(async (session) => {
    const empty = (await db.sucursales.count()) === 0
    const run = syncNow({ userId: session.id })
    if (empty) {
      await run
    } else {
      run.catch(() => {})
    }
  }, [])

  const signIn = useCallback(
    async (email, password) => {
      const { session, online } = await loginRequest(email, password)
      writeSessionId(session.id)
      setNotice('')
      if (online) await initialSync(session)
      setUser(session)
      // Si la persona tiene sucursal asignada, esa es la activa.
      if (session.idSucursalDefecto) {
        setActiveBranchState(session.idSucursalDefecto)
        writeBranch(session.idSucursalDefecto)
      }
      return { ...session, online }
    },
    [initialSync],
  )

  /** Entra con lo que devolvió la configuración inicial (sin pedir de nuevo la clave). */
  const signInWithToken = useCallback(
    async ({ token, usuario, passwordHash }) => {
      writeToken(token)
      const row = { ...usuario, passwordHash }
      await db.usuarios.put(row)
      const session = toSession(row)
      writeSessionId(session.id)
      await initialSync(session)
      setUser(session)
      return session
    },
    [initialSync],
  )

  const branchId = useMemo(() => {
    if (!user) return null
    if (user.role === 'empleada' && user.idSucursalDefecto) return user.idSucursalDefecto
    return activeBranch && activeBranch !== 'all' ? activeBranch : 'all'
  }, [user, activeBranch])

  const value = useMemo(
    () => ({
      user,
      loading,
      branchId,
      activeBranch,
      notice,
      setActiveBranch,
      signIn,
      signInWithToken,
      signOut,
    }),
    [user, loading, branchId, activeBranch, notice, setActiveBranch, signIn, signInWithToken, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return context
}
