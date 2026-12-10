// ---------------------------------------------------------------------------
// Estado de conexión y sincronización automática.
//
// La app funciona completa sin red. Cuando hay conexión y sesión, sincroniza
// sola: al entrar, al volver Internet, cada 30 segundos y unos segundos
// después de cada cambio local. El botón "Sincronizar" fuerza un ciclo.
// ---------------------------------------------------------------------------
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getSetting } from '../lib/db.js'
import { QUEUE, syncNow } from '../lib/sync.js'
import { useAuth } from './AuthContext.jsx'
import { useToast } from './ToastContext.jsx'

const SyncContext = createContext(null)

const INTERVAL_MS = 30_000
const AFTER_CHANGE_MS = 3_000

export function SyncProvider({ children }) {
  const { toast } = useToast()
  const { user } = useAuth()
  const [online, setOnline] = useState(() => navigator.onLine)
  const [lastSync, setLastSync] = useState(null)
  const [syncing, setSyncing] = useState(false)
  const [lastError, setLastError] = useState('')
  const busy = useRef(false)
  const warnedNoToken = useRef(false)

  const pending =
    useLiveQuery(
      () => db.sincronizacion.where('sincronizado').equals(QUEUE.PENDING).count(),
      [],
      0,
    ) ?? 0

  const rejectedRows = useLiveQuery(
    () =>
      db.sincronizacion
        .where('sincronizado')
        .equals(QUEUE.REJECTED)
        .reverse()
        .sortBy('fechaCreacion')
        .then((rows) => rows.slice(0, 20)),
    [],
  )
  const rejected = useMemo(() => rejectedRows ?? [], [rejectedRows])

  useEffect(() => {
    getSetting('lastSync').then((value) => value && setLastSync(value))

    const goOnline = () => setOnline(true)
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  /**
   * Un ciclo de sincronización. `manual` muestra avisos; el automático solo
   * avisa si el servidor rechazó algo.
   */
  const run = useCallback(
    async ({ manual = false, full = false } = {}) => {
      if (!user || busy.current) return null
      if (!navigator.onLine) {
        if (manual) {
          toast({
            kind: 'warn',
            title: 'Sin conexión',
            message: 'Los cambios quedan guardados en este dispositivo.',
          })
        }
        return null
      }

      busy.current = true
      setSyncing(true)
      try {
        const result = await syncNow({ userId: user.id, full })
        setLastSync(result.stamp)
        setLastError('')
        if (result.rechazadas) {
          toast({
            kind: 'warn',
            title: `El servidor rechazó ${result.rechazadas} ${result.rechazadas === 1 ? 'cambio' : 'cambios'}`,
            message: `${result.errores[0] ?? ''} Se volvió a bajar el estado real. Detalle en Ajustes.`,
          })
        } else if (manual) {
          toast({
            kind: 'ok',
            title: 'Sincronizado',
            message: result.enviadas
              ? `${result.enviadas} ${result.enviadas === 1 ? 'cambio subido' : 'cambios subidos'} y datos de todas las sucursales al día.`
              : 'Los datos de todas las sucursales están al día.',
          })
        }
        return result
      } catch (error) {
        setLastError(error.message)
        // Entró sin conexión: hay red, pero falta una sesión del servidor.
        if (error.status === 401 && !warnedNoToken.current) {
          warnedNoToken.current = true
          toast({
            kind: 'warn',
            title: 'Volvé a ingresar para sincronizar',
            message:
              'Entraste sin conexión. Ya hay Internet: cerrá sesión y volvé a entrar para subir lo que quedó guardado.',
          })
        }
        if (manual && error.status !== 401) {
          toast({ kind: 'error', title: 'No se pudo sincronizar', message: error.message })
        }
        return null
      } finally {
        busy.current = false
        setSyncing(false)
      }
    },
    [user, toast],
  )

  const flush = useCallback(() => run({ manual: true }), [run])
  const resyncAll = useCallback(() => run({ manual: true, full: true }), [run])

  // Sincronización automática.
  useEffect(() => {
    if (!user || !online) return undefined
    // Primer ciclo en la próxima vuelta del event loop (no dentro del render).
    const first = setTimeout(() => run(), 0)
    const timer = setInterval(() => run(), INTERVAL_MS)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [user, online, run])

  // Poco después de cada cambio local (venta, ajuste…), sin esperar al intervalo.
  useEffect(() => {
    if (!user || !online || pending === 0) return undefined
    const timer = setTimeout(() => run(), AFTER_CHANGE_MS)
    return () => clearTimeout(timer)
  }, [pending, user, online, run])

  const value = useMemo(
    () => ({ online, pending, rejected, lastSync, lastError, syncing, flush, resyncAll }),
    [online, pending, rejected, lastSync, lastError, syncing, flush, resyncAll],
  )

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>
}

export function useSync() {
  const context = useContext(SyncContext)
  if (!context) throw new Error('useSync debe usarse dentro de SyncProvider')
  return context
}
