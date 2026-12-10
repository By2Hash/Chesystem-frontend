// ---------------------------------------------------------------------------
// Sincronización del dispositivo con el servidor.
//
//   1. PUSH: se sube la cola `sincronizacion` en el orden en que se generó.
//      El servidor aplica cada operación una sola vez (aunque se reenvíe) y
//      calcula el stock con movimientos.
//   2. PULL: se baja lo que cambió desde el último cursor (ventas de la otra
//      sucursal, transferencias, stock, precios…) y se guarda en IndexedDB.
//
// Si el servidor RECHAZA una operación (permiso, transferencia que ya no
// estaba pendiente…), el dispositivo quedó con un dato que no existe en el
// servidor: se hace un pull completo para volver al estado real.
// ---------------------------------------------------------------------------
import { apiPull, apiPush, ApiError } from './api.js'
import { db, getSetting, readToken, setSetting, SYNCED_TABLES } from './db.js'

const BATCH_MAX_OPS = 50
const BATCH_MAX_BYTES = 1_500_000

/** Estados de una entrada de la cola. */
export const QUEUE = { PENDING: 0, DONE: 1, REJECTED: 2 }

let running = null

/** Operaciones pendientes, en el orden en que se generaron. */
async function pendingOps() {
  const rows = await db.sincronizacion.where('sincronizado').equals(QUEUE.PENDING).toArray()
  return rows.sort((a, b) => (a.seq ?? a.fechaCreacion) - (b.seq ?? b.fechaCreacion))
}

function batches(ops) {
  const out = []
  let current = []
  let size = 0
  for (const op of ops) {
    const weight = JSON.stringify(op.payload ?? null).length + 200
    if (current.length && (current.length >= BATCH_MAX_OPS || size + weight > BATCH_MAX_BYTES)) {
      out.push(current)
      current = []
      size = 0
    }
    current.push(op)
    size += weight
  }
  if (current.length) out.push(current)
  return out
}

/** Sube la cola. Devuelve { enviadas, rechazadas, errores }. */
export async function pushPending() {
  const ops = await pendingOps()
  const result = { enviadas: 0, rechazadas: 0, errores: [] }

  for (const batch of batches(ops)) {
    const { resultados } = await apiPush(
      batch.map((op) => ({
        idSincronizacion: op.idSincronizacion,
        entidad: op.entidad,
        operacion: op.operacion,
        idEntidad: op.idEntidad,
        payload: op.payload,
        fechaCreacion: op.fechaCreacion,
        idUsuario: op.idUsuario ?? null,
      })),
    )
    const byId = new Map(resultados.map((row) => [row.id, row]))
    const stamp = Date.now()
    await db.transaction('rw', db.sincronizacion, async () => {
      for (const op of batch) {
        const answer = byId.get(op.idSincronizacion)
        if (!answer) continue
        if (answer.estado === 'rechazada') {
          result.rechazadas += 1
          result.errores.push(answer.error)
          await db.sincronizacion.update(op.idSincronizacion, {
            sincronizado: QUEUE.REJECTED,
            error: answer.error ?? 'Rechazada por el servidor',
            fechaSincronizacion: stamp,
          })
        } else {
          result.enviadas += 1
          await db.sincronizacion.update(op.idSincronizacion, {
            sincronizado: QUEUE.DONE,
            fechaSincronizacion: stamp,
          })
        }
      }
    })
  }
  return result
}

/** Guarda en IndexedDB lo que bajó del servidor. */
async function applyPull(datos, { replace }) {
  const tables = SYNCED_TABLES.map((name) => db.table(name))
  await db.transaction('rw', tables, async () => {
    // Conserva el hash local de la contraseña (sirve para entrar sin conexión);
    // el servidor nunca lo manda.
    const usuarios = datos.usuarios ?? []
    if (usuarios.length) {
      const local = await db.usuarios.bulkGet(usuarios.map((row) => row.idUsuario))
      usuarios.forEach((row, index) => {
        if (local[index]?.passwordHash) row.passwordHash = local[index].passwordHash
        if (local[index]?.email && !row.email) row.email = local[index].email
      })
    }

    if (replace) {
      const keepHashes = await db.usuarios.toArray()
      for (const table of tables) await table.clear()
      // Los usuarios que no bajaron (p. ej. los empleados no ven correos) se
      // conservan para que puedan seguir entrando sin conexión.
      const incoming = new Set(usuarios.map((row) => row.idUsuario))
      const keep = keepHashes.filter((row) => !incoming.has(row.idUsuario) && row.passwordHash)
      if (keep.length) await db.usuarios.bulkPut(keep)
    }

    // Un producto creado sin conexión que el servidor fusionó con otro (mismo
    // código de barras) se reemplaza por el del servidor.
    const productos = datos.productos ?? []
    const codes = productos.map((row) => row.codigoBarras).filter(Boolean)
    if (codes.length && !replace) {
      const clashes = await db.productos.where('codigoBarras').anyOf(codes).toArray()
      const incomingIds = new Map(productos.map((row) => [row.codigoBarras, row.idProducto]))
      const stale = clashes
        .filter((row) => incomingIds.get(row.codigoBarras) !== row.idProducto)
        .map((row) => row.idProducto)
      if (stale.length) await db.productos.bulkDelete(stale)
    }

    for (const name of SYNCED_TABLES) {
      const rows = datos[name]
      if (rows?.length) await db.table(name).bulkPut(rows)
    }
  })
}

/** Baja cambios. Con `full`, trae el estado completo y reemplaza lo local. */
export async function pullChanges({ full = false } = {}) {
  const cursor = full ? null : await getSetting('syncCursor')
  const response = await apiPull(cursor)
  const datos = response.datos ?? {}

  // Solo se reemplaza todo si no quedó nada sin subir (se perdería).
  const pending = await db.sincronizacion.where('sincronizado').equals(QUEUE.PENDING).count()
  let replace = response.completo && pending === 0

  // Datos cargados antes de conectar la API: si el servidor todavía no tiene
  // productos, no se borran los de este dispositivo y se avisa para migrarlos.
  if (replace && !(datos.productos?.length)) {
    const localProducts = await db.productos.count()
    if (localProducts > 0) {
      replace = false
      await setSetting('migracionPendiente', true)
    }
  }

  await applyPull(datos, { replace })
  await setSetting('syncCursor', response.cursor)
  return { completo: Boolean(response.completo), cambios: countRows(datos) }
}

function countRows(datos) {
  return Object.values(datos).reduce((acc, rows) => acc + (rows?.length ?? 0), 0)
}

/**
 * Ciclo completo: subir y bajar. Si ya hay uno en curso, devuelve ese.
 * @param {{ full?: boolean, userId?: string }} options
 */
export function syncNow(options = {}) {
  if (!running) {
    running = runSync(options).finally(() => {
      running = null
    })
  }
  return running
}

async function runSync({ full = false, userId } = {}) {
  if (!readToken()) {
    throw new ApiError('Iniciá sesión con conexión para sincronizar.', { status: 401 })
  }

  // Si cambió la persona (otra sucursal, otro alcance), se baja todo de nuevo.
  if (userId) {
    const last = await getSetting('syncUser')
    if (last !== userId) {
      full = true
      await setSetting('syncUser', userId)
    }
  }

  const pushed = await pushPending()
  const pulled = await pullChanges({ full: full || pushed.rechazadas > 0 })
  const stamp = Date.now()
  await setSetting('lastSync', stamp)
  return { ...pushed, ...pulled, stamp }
}

export const pendingCount = () =>
  db.sincronizacion.where('sincronizado').equals(QUEUE.PENDING).count()
