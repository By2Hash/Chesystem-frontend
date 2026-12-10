// ---------------------------------------------------------------------------
// Utilidades de formato. Todo el dinero se guarda en CENTAVOS (entero) para
// evitar errores de punto flotante; acá se convierte para mostrar.
// ---------------------------------------------------------------------------

const ARS = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const ARS_ENTEROS = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  maximumFractionDigits: 0,
})

const NUM = new Intl.NumberFormat('es-AR')

/** 123456 → "$ 1.234,56" */
export const money = (cents) => ARS.format((Number(cents) || 0) / 100)

/** 123456 → "$ 1.235" (para KPIs grandes) */
export const moneyShort = (cents) => ARS_ENTEROS.format((Number(cents) || 0) / 100)

/** 1234 → "1.234" */
export const num = (value) => NUM.format(Number(value) || 0)

/** "1.234,56" | "1234.56" | "1234,56" → 123456 centavos */
export function parseMoneyToCents(raw) {
  if (typeof raw === 'number') return Math.round(raw * 100)
  const text = String(raw ?? '')
    .replace(/[^\d.,-]/g, '')
    .trim()
  if (!text) return 0

  // Si hay coma y punto, el último separador es el decimal.
  const lastComma = text.lastIndexOf(',')
  const lastDot = text.lastIndexOf('.')
  let normalized = text

  if (lastComma > -1 && lastDot > -1) {
    normalized = lastComma > lastDot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '')
  } else if (lastComma > -1) {
    normalized = text.replace(/\./g, '').replace(',', '.')
  }

  const value = Number.parseFloat(normalized)
  return Number.isFinite(value) ? Math.round(value * 100) : 0
}

/** 123456 → "1234.56" para inputs */
export const centsToInput = (cents) => ((Number(cents) || 0) / 100).toFixed(2)

/** numeric(12,2) de Postgres (pesos) → centavos de IndexedDB. */
export const pesosToCents = (value) => Math.round((Number(value) || 0) * 100)

/** Centavos de IndexedDB → numeric(12,2) de Postgres (pesos). */
export const centsToPesos = (cents) => (Number(cents) || 0) / 100

const DATE = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })
const DATETIME = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
const TIME = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit' })

export const fmtDate = (ts) => (ts ? DATE.format(new Date(ts)) : '—')
export const fmtDateTime = (ts) => (ts ? DATETIME.format(new Date(ts)) : '—')
export const fmtTime = (ts) => (ts ? TIME.format(new Date(ts)) : '—')

/** "hoy", "ayer" o fecha corta */
export function relativeDay(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  const today = new Date()
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((startOf(today) - startOf(d)) / 86_400_000)
  if (diff === 0) return 'Hoy'
  if (diff === 1) return 'Ayer'
  return DATE.format(d)
}

/** uuid v4 con fallback para navegadores viejos. */
export function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

/** Iniciales para el avatar: "Nicolás Berardo" → "NB" */
export function initials(name = '') {
  return name
    .trim()
    .split(/\s+/)
    .map((word) => word[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

/** Precio final de una línea: cantidad × precio unitario. */
export const lineTotal = (line) => Math.round((line.qty || 0) * (line.unitPriceCents || 0))

/** Suma de una lista con selector. */
export const sum = (list, pick) => list.reduce((acc, item) => acc + (pick ? pick(item) : item), 0)
