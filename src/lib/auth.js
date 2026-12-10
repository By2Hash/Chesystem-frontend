// ---------------------------------------------------------------------------
// Inicio de sesión.
//
// Con conexión, quien valida es el SERVIDOR (bcrypt + JWT). Si sale bien, se
// guarda en el dispositivo una huella local de la contraseña para poder
// entrar más tarde aunque se corte Internet (la caja no puede frenarse).
//
// Sin conexión solo pueden entrar personas que ya iniciaron sesión antes en
// ESTE dispositivo. Sin token no se sincroniza: el trabajo queda en la cola
// hasta que vuelvan a entrar con conexión.
// ---------------------------------------------------------------------------
import { db, writeToken, clearToken } from './db.js'
import { uiRole } from './constants.js'
import { apiLogin } from './api.js'

const SALT = 'chesystem::v1::'

/** Huella local (solo para entrar sin conexión). El servidor usa bcrypt. */
export async function hashPassword(password, email = '') {
  const bytes = new TextEncoder().encode(`${SALT}${email}::${password}`)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Convierte una fila de `usuarios` (forma Neon) en el objeto de sesión que usa
 * la interfaz. Los nombres "amigables" existen solo acá, en el borde: las
 * tablas mantienen los nombres del esquema de Postgres.
 */
export function toSession(row) {
  if (!row) return null
  return {
    ...row,
    passwordHash: undefined,
    id: row.idUsuario,
    fullName: row.nombre,
    branchId: row.idSucursalDefecto ?? null,
    role: uiRole(row.rol),
    active: Boolean(row.activo),
  }
}

/** Login contra el servidor; si no hay conexión, contra la huella local. */
export async function login(email, password) {
  const clean = String(email || '').trim().toLowerCase()
  if (!clean) throw new Error('Ingresá tu correo electrónico.')
  if (!password) throw new Error('Ingresá tu contraseña.')

  try {
    const { token, usuario } = await apiLogin(clean, password)
    writeToken(token)
    const row = { ...usuario, passwordHash: await hashPassword(password, clean) }
    await db.usuarios.put(row)
    return { session: toSession(row), online: true }
  } catch (error) {
    // El servidor contestó (contraseña mal, cuenta desactivada…): no hay
    // segunda oportunidad local.
    if (!error.offline) throw error
  }

  const user = await db.usuarios.where('email').equals(clean).first()
  if (!user?.passwordHash) {
    throw new Error(
      'No hay conexión con el servidor y esta cuenta nunca entró en este dispositivo. Conectate a Internet para el primer ingreso.',
    )
  }
  if (!user.activo) throw new Error('Esa cuenta está desactivada. Hablá con el dueño.')
  if ((await hashPassword(password, clean)) !== user.passwordHash) {
    throw new Error('El correo o la contraseña no son correctos.')
  }
  // Sin token nuevo: se trabaja sin conexión hasta volver a entrar.
  clearToken()
  return { session: toSession(user), online: false }
}
