// ---------------------------------------------------------------------------
// Base de datos local (IndexedDB) con Dexie.
//
// Es un ESPEJO de backend/db/schema.sql (que a su vez refleja Neon):
//   · mismas tablas y mismas columnas, con los nombres en camelCase
//   · dinero: se guarda en CENTAVOS (entero) y en Postgres es numeric(12,2)
//   · fechas: se guardan como epoch en milisegundos y en Postgres son timestamptz
//   · booleanos: se guardan como 0 / 1 (IndexedDB no indexa booleanos)
//
// Tabla Postgres            → store Dexie
//   categorias              → categorias
//   sucursales              → sucursales
//   usuarios                → usuarios
//   productos               → productos
//   inventarios             → inventarios
//   ventas                  → ventas
//   detalle_ventas          → detalleVentas
//   pagos_venta             → pagosVenta
//   transferencias          → transferencias
//   detalle_transferencias  → detalleTransferencias
//   transferencias_eventos  → transferenciasEventos
//   caja_sesiones           → cajaSesiones
//   caja_movimientos        → cajaMovimientos
//   auditoria               → auditoria
//   sincronizacion          → sincronizacion
//   ajustes                 → ajustes
//
// Versionado: cada cambio de esquema va en un nuevo db.version(n).stores() con
// su .upgrade(). Nunca se edita una versión ya publicada.
// ---------------------------------------------------------------------------
import Dexie from 'dexie'

export const db = new Dexie('chesystem')

// La versión 1 era el prototipo con datos de ejemplo y nombres en inglés. Al
// declarar la 2, Dexie elimina esos stores: la base local arranca vacía y se
// configura desde cero.
db.version(2).stores({
  categorias: 'idCategoria, &nombre',
  sucursales: 'idSucursal, nombre',
  usuarios: 'idUsuario, &email, rol, idSucursalDefecto',
  productos: 'idProducto, &codigoBarras, idCategoria, activo, nombre',
  inventarios: '[idSucursal+idProducto], idInventario, idSucursal, idProducto',
  ventas: 'idVenta, &codigo, idSucursal, idUsuario, fechaVenta, estado, [idSucursal+fechaVenta]',
  detalleVentas: 'idDetalle, idVenta, idProducto',
  pagosVenta: 'idPago, idVenta, metodo',
  transferencias: 'idTransferencia, &codigo, estado, idSucursalOrigen, idSucursalDestino, fechaEnvio',
  detalleTransferencias: 'idDetalleTransf, idTransferencia, idProducto',
  transferenciasEventos: 'idEvento, idTransferencia, fechaCreacion',
  cajaSesiones: 'idSesion, idSucursal, estado, fechaApertura',
  cajaMovimientos: 'idMovimiento, idSesion, tipo, fechaCreacion',
  auditoria: 'idAuditoria, fechaCreacion, tipo, idUsuario, idSucursal',
  sincronizacion: 'idSincronizacion, sincronizado, entidad, fechaCreacion',
  ajustes: 'clave',
})

// Versión 3: conexión con la API.
//   · ventasPerdidas: lo que se pidió y no se pudo vender por falta de stock
//   · la cola de sincronización cambia de formato (operaciones con id propio
//     que el servidor aplica una sola vez). Las entradas viejas se descartan:
//     eran avisos, el servidor nunca las procesó.
db.version(3)
  .stores({
    ventasPerdidas: 'idVentaPerdida, idSucursal, fechaCreacion, idProducto',
  })
  .upgrade(async (tx) => {
    await tx
      .table('sincronizacion')
      .toCollection()
      .modify((row) => {
        if (row.sincronizado === 0) {
          row.sincronizado = 1
          row.error = 'Formato anterior a la API'
        }
      })
  })

/** Tablas que baja el servidor (mismo nombre en la respuesta de /api/sync/pull). */
export const SYNCED_TABLES = [
  'sucursales',
  'categorias',
  'usuarios',
  'productos',
  'inventarios',
  'ventas',
  'detalleVentas',
  'pagosVenta',
  'cajaSesiones',
  'cajaMovimientos',
  'transferencias',
  'detalleTransferencias',
  'transferenciasEventos',
  'ventasPerdidas',
  'auditoria',
]

// --------------------------------------------------------------------------
// Ajustes clave/valor
// --------------------------------------------------------------------------
export async function getSetting(clave, fallback = null) {
  const row = await db.ajustes.get(clave)
  return row && row.valor !== undefined ? row.valor : fallback
}

export async function setSetting(clave, valor) {
  await db.ajustes.put({ clave, valor, actualizado: Date.now() })
  return valor
}

// --------------------------------------------------------------------------
// Contadores para códigos legibles (V-3F2A-0001, T-3F2A-0007…).
// El tramo del medio identifica al dispositivo: así dos cajas que venden sin
// conexión nunca generan el mismo código.
// --------------------------------------------------------------------------
export async function deviceTag() {
  let id = await getSetting('deviceId')
  if (!id) {
    id = `dev-${crypto.randomUUID().slice(0, 8)}`
    await setSetting('deviceId', id)
  }
  return String(id).replace(/^dev-/, '').slice(0, 4).toUpperCase()
}

export async function nextCode(prefijo) {
  const tag = await deviceTag()
  return db.transaction('rw', db.ajustes, async () => {
    const clave = `contador:${prefijo}`
    const current = (await db.ajustes.get(clave))?.valor ?? 0
    const next = Number(current) + 1
    await db.ajustes.put({ clave, valor: next, actualizado: Date.now() })
    return `${prefijo}-${tag}-${String(next).padStart(4, '0')}`
  })
}

// --------------------------------------------------------------------------
// Sesión del usuario activo.
// El id identifica a la persona en este dispositivo; el token (JWT) es lo que
// el servidor valida en cada pedido. Sin token se puede seguir trabajando sin
// conexión, pero no sincronizar.
// --------------------------------------------------------------------------
const SESSION_KEY = 'cs.session'
const TOKEN_KEY = 'cs.token'

const safe = (fn, fallback = null) => {
  try {
    return fn()
  } catch {
    return fallback
  }
}

export const readSessionId = () => safe(() => localStorage.getItem(SESSION_KEY))
export const writeSessionId = (id) => safe(() => localStorage.setItem(SESSION_KEY, id))
export const clearSessionId = () =>
  safe(() => {
    localStorage.removeItem(SESSION_KEY)
    localStorage.removeItem(TOKEN_KEY)
  })

export const readToken = () => safe(() => localStorage.getItem(TOKEN_KEY))
export const writeToken = (token) => safe(() => localStorage.setItem(TOKEN_KEY, token))
export const clearToken = () => safe(() => localStorage.removeItem(TOKEN_KEY))

// --------------------------------------------------------------------------
// Ayudas de lectura
// --------------------------------------------------------------------------
export const activeProducts = () => db.productos.filter((p) => p.activo === 1).toArray()

/**
 * Stock de un producto en una sucursal.
 * La clave compuesta es [idSucursal+idProducto] (igual que uq_sucursal_producto).
 */
export async function stockOf(idProducto, idSucursal) {
  const row = await db.inventarios.get([idSucursal, idProducto])
  return row?.stockActual ?? 0
}

/** Estado del stock a partir de la cantidad y el mínimo de esa sucursal. */
export function stockStatus(stockActual, stockMinimo) {
  const qty = Number(stockActual) || 0
  const min = Number(stockMinimo) || 0
  // Sin mínimo definido (planillas viejas, productos que no se controlan) no
  // hay umbral contra el cual comparar: marcar "crítico" todo lo que está en
  // cero llenaba el panel de falsas alertas después de importar el catálogo.
  if (min <= 0) return qty > 0 ? 'ok' : 'low'
  if (qty <= 0 || qty < min * 0.5) return 'crit'
  if (qty < min) return 'low'
  return 'ok'
}

/** ¿Ya hay alguna sucursal y algún usuario cargados? */
export async function isConfigured() {
  const [sucursales, usuarios] = await Promise.all([db.sucursales.count(), db.usuarios.count()])
  return sucursales > 0 && usuarios > 0
}
