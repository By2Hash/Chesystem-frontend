// ---------------------------------------------------------------------------
// Cliente de la API de CheSystem (Express + Neon Postgres).
//
// La app sigue siendo offline-first: IndexedDB es la base de trabajo del
// dispositivo y la API es la fuente de verdad compartida por las sucursales.
// Ver lib/sync.js para el ida y vuelta de datos.
// ---------------------------------------------------------------------------
import { db, readToken } from './db.js'

/**
 * URL de la API. En producción (Vercel) la API vive en el mismo dominio, así
 * que alcanza con rutas relativas. Se puede forzar con VITE_API_URL.
 */
export const API_URL = (
  import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? '' : 'http://localhost:3001')
).replace(/\/+$/, '')

/** Error de la API con su estado HTTP (0 = no hubo respuesta). */
export class ApiError extends Error {
  constructor(message, { status = 0, code = null, cause } = {}) {
    super(message, { cause })
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }

  /** true cuando la API no respondió (sin red, servidor caído, timeout). */
  get offline() {
    return this.status === 0
  }
}

/** Se dispara cuando el servidor rechaza el token (venció o se revocó). */
export const AUTH_EXPIRED_EVENT = 'chesystem:auth-expired'

async function request(path, { timeout = 25_000, token = readToken(), auth = true, ...options } = {}) {
  let response
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers ?? {}),
      },
      signal: AbortSignal.timeout(timeout),
    })
  } catch (cause) {
    if (cause?.name === 'TimeoutError') {
      throw new ApiError('El servidor tardó demasiado en responder.', { cause })
    }
    throw new ApiError('No hay conexión con el servidor.', { cause })
  }

  const text = await response.text()
  let data
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }

  if (!response.ok) {
    if (response.status === 401 && auth) {
      window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT))
    }
    throw new ApiError(
      data?.error?.message || data?.message || `El servidor respondió ${response.status}.`,
      { status: response.status, code: data?.error?.code ?? null },
    )
  }
  return data
}

const post = (path, body, options) =>
  request(path, { method: 'POST', body: JSON.stringify(body), ...options })

// ---- Estado ---------------------------------------------------------------
export const pingApi = () => request('/api/health', { auth: false, timeout: 8_000 })

// ---- Sesión ---------------------------------------------------------------
export const fetchSetupStatus = () => request('/api/auth/estado', { auth: false, timeout: 8_000 })
export const apiSetup = (body) => post('/api/auth/setup', body, { auth: false })
export const apiLogin = (email, password) =>
  post('/api/auth/login', { email, password }, { auth: false, timeout: 15_000 })
export const apiMe = () => request('/api/auth/yo')
export const apiChangePassword = (actual, nueva) => post('/api/auth/password', { actual, nueva })

// ---- Usuarios (solo dueño) ------------------------------------------------
export const apiListUsers = () => request('/api/usuarios')
export const apiCreateUser = (data) => post('/api/usuarios', data)
export const apiUpdateUser = (id, data) =>
  request(`/api/usuarios/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) })
export const apiDeleteUser = (id) =>
  request(`/api/usuarios/${encodeURIComponent(id)}`, { method: 'DELETE' })

// ---- Sincronización -------------------------------------------------------
export const apiPush = (operaciones) =>
  post('/api/sync/push', { operaciones }, { timeout: 60_000 })

export const apiPull = (desde) =>
  request(`/api/sync/pull${desde ? `?desde=${encodeURIComponent(desde)}` : ''}`, {
    timeout: 90_000,
  })

// ---- Reportes -------------------------------------------------------------
export function apiSalesReport({ desde, hasta, sucursal }) {
  const params = new URLSearchParams({ desde, hasta })
  if (sucursal && sucursal !== 'all') params.set('sucursal', sucursal)
  return request(`/api/reportes/ventas?${params}`)
}

// ---- Migración del inventario cargado antes de la API -----------------------

/**
 * Sube TODO el inventario de este dispositivo y FIJA el stock en el servidor.
 * Es solo para migrar lo que se cargó antes de tener la API (dueño). La
 * operación diaria va por la cola de sincronización.
 */
export async function pushInventorySnapshot() {
  const [sucursales, categorias, productos, inventarios] = await Promise.all([
    db.sucursales.toArray(),
    db.categorias.toArray(),
    db.productos.toArray(),
    db.inventarios.toArray(),
  ])
  const snapshot = {
    sucursales: sucursales.map((row) => ({
      idSucursal: row.idSucursal,
      nombre: row.nombre,
      nombreCorto: row.nombreCorto ?? null,
      direccion: row.direccion ?? '',
      telefono: row.telefono ?? null,
      activa: row.activa !== 0,
      fechaCreacion: row.fechaCreacion ?? null,
    })),
    categorias: categorias.map((row) => ({
      idCategoria: row.idCategoria,
      nombre: row.nombre,
      descripcion: row.descripcion ?? null,
    })),
    productos: productos.map((row) => ({
      idProducto: row.idProducto,
      idCategoria: row.idCategoria ?? null,
      codigoBarras: row.codigoBarras ?? null,
      nombre: row.nombre,
      descripcion: row.descripcion ?? null,
      precioVentaCents: row.precioVentaCents ?? 0,
      costoCents: row.costoCents ?? 0,
      unidad: row.unidad ?? 'u',
      orden: row.orden ?? 99,
      activo: row.activo !== 0,
      fechaCreacion: row.fechaCreacion ?? null,
      fechaActualizacion: row.fechaActualizacion ?? null,
    })),
    inventarios: inventarios.map((row) => ({
      idInventario: row.idInventario,
      idSucursal: row.idSucursal,
      idProducto: row.idProducto,
      stockActual: row.stockActual ?? 0,
      stockMinimo: row.stockMinimo ?? 0,
      ultimaActualizacion: row.ultimaActualizacion ?? null,
    })),
  }
  return post('/api/inventario/sync', snapshot, { timeout: 60_000 })
}

/** Cantidades que hay hoy en Neon (para verificar desde Ajustes). */
export const fetchNeonSummary = () => request('/api/inventario/resumen')
