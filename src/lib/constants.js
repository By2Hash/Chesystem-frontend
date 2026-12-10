// ---------------------------------------------------------------------------
// Constantes de navegación, roles y pagos.
//
// Los valores de rol, estado y forma de pago son los MISMOS enums de Postgres
// (ver backend/db/schema.sql). Así lo que se guarda local y lo que va a la API
// no necesita traducción.
// ---------------------------------------------------------------------------

/** Etiquetas de los roles tal como los define el enum `rol_usuario`. */
export const ROLES = {
  'DUEÑO': 'Dueño / Admin',
  ADMIN: 'Administrador',
  SUPERADMIN: 'Superadministrador',
  EMPLEADO: 'Empleado/a',
}

/** Roles que se pueden asignar desde la pantalla de usuarios. */
export const ASSIGNABLE_ROLES = ['DUEÑO', 'EMPLEADO']

/** Qué hace cada rol (se muestra al elegirlo). */
export const ROLE_HELP = {
  'DUEÑO': 'Acceso total: las dos sucursales, reportes, auditoría y usuarios.',
  EMPLEADO: 'Trabaja en su sucursal: vende, cobra, carga y ajusta stock y pide traslados.',
}

const OWNER_ROLES = new Set(['DUEÑO', 'ADMIN', 'SUPERADMIN'])
const GLOBAL_ROLES = OWNER_ROLES

export const isOwnerRol = (rol) => OWNER_ROLES.has(rol)

/** El empleado/a trabaja en una sola sucursal. */
export const isBranchRol = (rol) => !GLOBAL_ROLES.has(rol)

/**
 * Rol de interfaz: "dueno" ve todas las sucursales; "empleada" trabaja en la
 * suya.
 */
export const uiRole = (rol) => (isBranchRol(rol) ? 'empleada' : 'dueno')

export const roleLabel = (rol) => ROLES[rol] ?? rol ?? 'Sistema'

/**
 * Permisos por rol (mismo criterio que backend/src/lib/roles.js; el servidor
 * es quien decide, acá solo se muestran u ocultan pantallas y botones).
 *
 *   stock.edit    → crear/editar productos, importar, ajustar stock y precios
 *   sales.cancel  → anular ventas
 */
const ALL = ['dashboard', 'pos', 'caja', 'stock', 'stock.edit', 'transfers', 'history', 'sales.cancel', 'audit', 'settings']
export const PERMISSIONS = {
  'DUEÑO': [...ALL, 'users'],
  ADMIN: [...ALL, 'users'],
  SUPERADMIN: [...ALL, 'users'],
  EMPLEADO: ['pos', 'caja', 'stock', 'stock.edit', 'transfers', 'history', 'settings'],
}

export const NAV_ITEMS = [
  { key: 'dashboard', to: '/', icon: 'dashboard', label: 'Panel', short: 'Panel' },
  { key: 'pos', to: '/pos', icon: 'cart', label: 'Punto de venta', short: 'Venta' },
  { key: 'caja', to: '/caja', icon: 'cash', label: 'Caja', short: 'Caja' },
  { key: 'stock', to: '/stock', icon: 'box', label: 'Inventario', short: 'Stock' },
  {
    key: 'transfers',
    to: '/transferencias',
    icon: 'swap',
    label: 'Transferencias',
    short: 'Traslados',
  },
  { key: 'history', to: '/historial', icon: 'receipt', label: 'Historial', short: 'Historial' },
  { key: 'audit', to: '/auditoria', icon: 'shield', label: 'Auditoría', short: 'Auditoría' },
  { key: 'users', to: '/usuarios', icon: 'users', label: 'Usuarios', short: 'Usuarios' },
  { key: 'settings', to: '/ajustes', icon: 'settings', label: 'Ajustes', short: 'Ajustes' },
]

/** Ítems de la barra inferior en móvil (máximo 5 para que se toquen cómodo). */
export const MOBILE_KEYS = ['dashboard', 'pos', 'stock', 'transfers', 'menu']

/** Formas de pago: valores del enum `metodo_pago_enum`. */
export const PAY_METHODS = [
  { value: 'EFECTIVO', label: 'Efectivo' },
  { value: 'DEBITO', label: 'Débito' },
  { value: 'CREDITO', label: 'Crédito' },
  { value: 'TRANSFERENCIA', label: 'Transferencia' },
  { value: 'QR', label: 'QR' },
]

export const paymentLabel = (value) =>
  PAY_METHODS.find((method) => method.value === value)?.label ?? value

/** Tipos de movimiento de caja (enum `tipo_movimiento_caja`). */
export const CASH_MOVE_KINDS = { INGRESO: 'Ingreso', EGRESO: 'Egreso' }

/** Unidades de venta. */
export const UNITS = [
  { value: 'u', label: 'Unidad (u)' },
  { value: 'kg', label: 'Kilogramo (kg)' },
  { value: 'pack', label: 'Pack' },
]

/** Estados de una transferencia (enum `estado_transferencia`). */
export const TRANSFER_STATUS = {
  PENDIENTE: 'Pendiente',
  EN_TRANSITO: 'En tránsito',
  COMPLETADA: 'Completada',
  CANCELADA: 'Cancelada',
}

/** Estados de una venta (enum `estado_venta`). */
export const SALE_STATUS = {
  COMPLETADA: 'Completada',
  CANCELADA: 'Cancelada',
}

/** Estados de una caja (enum `estado_caja`). */
export const CASH_STATUS = {
  ABIERTA: 'Abierta',
  CERRADA: 'Cerrada',
}

/** Tipos de registro de auditoría (columna `auditoria.tipo`). */
export const AUDIT_TYPES = {
  sesion: 'Sesión',
  venta: 'Venta',
  stock: 'Stock',
  precio: 'Precio',
  transferencia: 'Transferencia',
  caja: 'Caja',
  usuario: 'Usuario',
}

export const can = (user, key) =>
  Boolean(user) && (PERMISSIONS[user.rol] ?? []).includes(key)

/** Pantalla de inicio según el rol. */
export const homeFor = (user) => (can(user, 'dashboard') ? '/' : '/pos')
