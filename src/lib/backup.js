// ---------------------------------------------------------------------------
// Respaldo: exportar e importar todos los datos locales (JSON) y CSV.
// Sirve para mover la información entre dispositivos o recuperarla.
//
// Los respaldos guardan los nombres de campo del esquema local (camelCase), que
// son los mismos de backend/db/schema.sql salvo el dinero (centavos).
// ---------------------------------------------------------------------------
import { db, setSetting } from './db.js'

const APP = 'CheSystem'
const FORMAT_VERSION = 2

export async function buildBackup() {
  const data = {}
  for (const table of db.tables) {
    data[table.name] = await table.toArray()
  }
  return {
    app: APP,
    formatVersion: FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    counts: Object.fromEntries(Object.entries(data).map(([name, rows]) => [name, rows.length])),
    data,
  }
}

export function downloadText(content, filename, type = 'application/json') {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function exportJson() {
  const backup = await buildBackup()
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  downloadText(JSON.stringify(backup, null, 2), `chesystem-respaldo-${stamp}.json`)
  return backup
}

const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`

/** Exporta el inventario. `categories` permite escribir el nombre en vez del id. */
export function exportProductsCsv(products, categories = []) {
  const byId = new Map(categories.map((category) => [category.idCategoria, category.nombre]))
  const header = [
    'nombre',
    'categoria',
    'codigoBarras',
    'unidad',
    'costoCents',
    'precioVentaCents',
    'stockMinimo',
  ]
  const rows = products.map((product) =>
    [
      product.nombre,
      byId.get(product.idCategoria) ?? '',
      product.codigoBarras ?? '',
      product.unidad ?? 'u',
      product.costoCents ?? 0,
      product.precioVentaCents ?? 0,
      product.stockMinimo ?? 0,
    ]
      .map(csvCell)
      .join(','),
  )
  downloadText(
    [header.join(','), ...rows].join('\n'),
    'chesystem-productos.csv',
    'text/csv;charset=utf-8',
  )
}

export function exportSalesCsv(sales) {
  const header = [
    'codigo',
    'fechaVenta',
    'idSucursal',
    'nombreUsuario',
    'estado',
    'metodoPago',
    'subtotalCents',
    'descuentoCents',
    'totalCents',
  ]
  const rows = sales.map((sale) =>
    [
      sale.codigo,
      new Date(sale.fechaVenta).toISOString(),
      sale.idSucursal,
      sale.nombreUsuario ?? sale.idUsuario,
      sale.estado,
      sale.metodoPago,
      sale.subtotalCents,
      sale.descuentoCents,
      sale.totalCents,
    ]
      .map(csvCell)
      .join(','),
  )
  downloadText(
    [header.join(','), ...rows].join('\n'),
    'chesystem-ventas.csv',
    'text/csv;charset=utf-8',
  )
}

/** Importa un respaldo JSON. Reemplaza todo el contenido local. */
export async function importJson(file) {
  const text = await file.text()
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('El archivo no es un JSON válido.')
  }

  if (parsed.app !== APP || !parsed.data) {
    throw new Error('Ese archivo no parece un respaldo de CheSystem.')
  }

  const tables = db.tables.map((table) => table.name)
  const payload = parsed.data

  await db.transaction('rw', db.tables, async () => {
    for (const name of tables) {
      if (!Array.isArray(payload[name])) continue
      await db.table(name).clear()
      if (payload[name].length) await db.table(name).bulkPut(payload[name])
    }
  })

  await setSetting('lastImportAt', Date.now())
  return parsed.counts ?? {}
}

