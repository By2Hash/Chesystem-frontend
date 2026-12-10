// ---------------------------------------------------------------------------
// Operaciones de dominio.
//
// Regla de oro del offline-first: cada operación escribe en UNA transacción
// de IndexedDB:
//   1. el cambio de datos
//   2. la entrada en la cola `sincronizacion` (para subirla a la API después)
//   3. el registro de `auditoria`
// Así nunca queda un cambio sin cola ni sin rastro.
//
// La cola guarda MOVIMIENTOS ("vendí 2", "sumé 5", "despaché T-0003"), no
// fotos del stock: el servidor los aplica sobre el valor real, así dos
// sucursales trabajando a la vez no se pisan (ver backend/src/sync).
//
// Los nombres de campos son los de backend/db/schema.sql en camelCase.
// ---------------------------------------------------------------------------
import { db, nextCode, readSessionId } from './db.js'
import { uid } from './format.js'
import { apiCreateUser, apiDeleteUser, apiUpdateUser } from './api.js'

const now = () => Date.now()

// Orden estricto de la cola, aunque dos operaciones caigan en el mismo ms.
let seqCounter = 0
const nextSeq = () => now() * 1000 + (seqCounter++ % 1000)

function auditEntry(user, tipo, texto, idSucursal) {
  return {
    idAuditoria: uid(),
    idUsuario: user?.id ?? null,
    nombreUsuario: user?.fullName ?? 'Sistema',
    rol: user?.rol ?? null,
    idSucursal: idSucursal ?? user?.branchId ?? null,
    tipo,
    texto,
    fechaCreacion: now(),
  }
}

function syncEntry(entidad, operacion, idEntidad, payload) {
  return {
    idSincronizacion: uid(),
    entidad,
    operacion,
    idEntidad: String(idEntidad ?? ''),
    payload,
    sincronizado: 0,
    fechaCreacion: now(),
    seq: nextSeq(),
    // Autor real: si la cola se sube en el turno de otra persona, el
    // servidor igual registra a quien hizo la operación.
    idUsuario: readSessionId(),
  }
}

/** Registra en auditoría y encola el registro para el servidor. */
async function addAudit(entry) {
  await db.auditoria.add(entry)
  await db.sincronizacion.add(syncEntry('auditoria', 'create', entry.idAuditoria, entry))
}

/** Producto tal como lo espera la API (con el nombre de la categoría). */
async function productPayload(row, extra = {}) {
  const categoria = row.idCategoria ? await db.categorias.get(row.idCategoria) : null
  return { ...row, categoriaNombre: categoria?.nombre ?? null, ...extra }
}

/** Crea (si no existe) la fila de inventario de un producto en una sucursal. */
async function ensureInventory(idProducto, idSucursal, { stockMinimo } = {}) {
  const existing = await db.inventarios.get([idSucursal, idProducto])
  if (existing) {
    if (stockMinimo !== undefined && Number(stockMinimo) !== Number(existing.stockMinimo)) {
      const next = { ...existing, stockMinimo: Number(stockMinimo) || 0, ultimaActualizacion: now() }
      await db.inventarios.put(next)
      return next
    }
    return existing
  }

  const row = {
    idInventario: uid(),
    idSucursal,
    idProducto,
    stockActual: 0,
    stockMinimo: Number(stockMinimo) || 0,
    ultimaActualizacion: now(),
  }
  await db.inventarios.put(row)
  return row
}

// ===========================================================================
// Categorías
// ===========================================================================

export async function saveCategory({ user, nombre }) {
  const clean = String(nombre || '').trim()
  if (clean.length < 2) throw new Error('Escribí el nombre de la categoría.')

  const existing = await db.categorias.where('nombre').equals(clean).first()
  if (existing) return existing

  const row = { idCategoria: uid(), nombre: clean, descripcion: null }
  await db.transaction('rw', db.categorias, db.auditoria, db.sincronizacion, async () => {
    await db.categorias.put(row)
    await addAudit(auditEntry(user, 'stock', `Creó la categoría "${clean}"`, null))
    await db.sincronizacion.add(syncEntry('categorias', 'create', row.idCategoria, row))
  })
  return row
}

// ===========================================================================
// Productos e inventario
// ===========================================================================

export async function saveProduct({ user, product }) {
  const isNew = !product.idProducto
  const idProducto = product.idProducto ?? uid()

  await db.transaction(
    'rw',
    [
      db.productos,
      db.categorias,
      db.inventarios,
      db.sucursales,
      db.auditoria,
      db.sincronizacion,
    ],
    async () => {
      // Categoría: puede venir elegida o escribirse una nueva.
      let idCategoria = product.idCategoria ?? null
      const nueva = String(product.categoriaNueva || '').trim()
      if (nueva) {
        const found = await db.categorias.where('nombre').equals(nueva).first()
        if (found) {
          idCategoria = found.idCategoria
        } else {
          const row = { idCategoria: uid(), nombre: nueva, descripcion: null }
          await db.categorias.put(row)
          idCategoria = row.idCategoria
        }
      }

      const existing = isNew ? null : await db.productos.get(idProducto)
      const row = {
        idProducto,
        idCategoria,
        codigoBarras: product.codigoBarras?.trim() || undefined,
        nombre: String(product.nombre || '').trim(),
        descripcion: product.descripcion?.trim() || null,
        precioVentaCents: Number(product.precioVentaCents) || 0,
        costoCents: Number(product.costoCents) || 0,
        unidad: product.unidad || 'u',
        orden: Number.isFinite(Number(product.orden)) ? Number(product.orden) : 99,
        activo: product.activo === false ? 0 : 1,
        fechaCreacion: existing?.fechaCreacion ?? now(),
        fechaActualizacion: now(),
      }
      await db.productos.put(row)

      // Una fila de inventario por sucursal. El mínimo es el mismo en todas
      // hasta que se ajuste por sucursal desde Inventario.
      const sucursales = await db.sucursales.toArray()
      for (const sucursal of sucursales) {
        await ensureInventory(idProducto, sucursal.idSucursal, {
          stockMinimo: product.stockMinimo,
        })
      }

      const categoria = idCategoria ? await db.categorias.get(idCategoria) : null
      await addAudit(
        auditEntry(
          user,
          isNew ? 'stock' : 'precio',
          isNew
            ? `Creó el producto "${row.nombre}"${categoria ? ` (${categoria.nombre})` : ''}`
            : `Editó el producto "${row.nombre}"`,
          product.idSucursal,
        ),
      )
      await db.sincronizacion.add(
        syncEntry(
          'productos',
          isNew ? 'create' : 'update',
          idProducto,
          { ...row, categoriaNombre: categoria?.nombre ?? null, stockMinimo: product.stockMinimo },
        ),
      )
    },
  )

  return idProducto
}

/**
 * Carga masiva desde una planilla.
 *
 * Se escribe por lotes de 200 filas: cada lote va en su propia transacción y
 * entre lote y lote se le devuelve el control al navegador. Así la pantalla
 * puede mostrar el progreso y no queda congelada mientras entran miles de
 * productos.
 *
 * @param {object} input
 * @param {object} input.user
 * @param {string|null} input.branchId sucursal que recibe el stock
 * @param {Array<object>} input.rows filas de `spreadsheet.js`
 * @param {boolean} [input.updateExisting] actualizar productos ya cargados
 * @param {boolean} [input.hasStockColumn] la planilla trae columna de stock
 * @param {(done: number, total: number) => void} [input.onProgress] avance
 */
export async function importProducts({
  user,
  branchId,
  rows,
  updateExisting = true,
  hasStockColumn = false,
  onProgress,
}) {
  const result = { created: 0, updated: 0, skipped: 0, stocked: 0 }

  if (!rows?.length) return result

  const total = rows.length
  const CHUNK = 200

  const [sucursales, categorias, productos, inventarios] = await Promise.all([
    db.sucursales.toArray(),
    db.categorias.toArray(),
    db.productos.toArray(),
    db.inventarios.toArray(),
  ])

  const catByName = new Map(categorias.map((row) => [row.nombre.toLowerCase(), row]))
  const categoryNameById = new Map(categorias.map((row) => [row.idCategoria, row.nombre]))
  const productByCode = new Map(
    productos.filter((row) => row.codigoBarras).map((row) => [row.codigoBarras, row]),
  )
  // Las filas sin código (porque la planilla lo traía inválido) se reconocen
  // por nombre para que una segunda importación no las duplique.
  const normName = (value) => String(value ?? '').trim().toLowerCase()
  const productByName = new Map(productos.map((row) => [normName(row.nombre), row]))
  const invMap = new Map(
    inventarios.map((row) => [`${row.idSucursal}:${row.idProducto}`, row]),
  )

  onProgress?.(0, total)

  for (let start = 0; start < total; start += CHUNK) {
    const chunk = rows.slice(start, start + CHUNK)
    const productsToPut = []
    const productPayloads = []
    const inventoryChanges = []
    const inventoriesToPut = []
    const newCategories = []

    for (const row of chunk) {
      const nombre = String(row.nombre ?? '').trim()
      if (!nombre) {
        result.skipped += 1
        continue
      }

      const existing = row.codigoBarras
        ? productByCode.get(row.codigoBarras)
        : productByName.get(normName(nombre))
      if (existing && !updateExisting) {
        result.skipped += 1
        continue
      }

      // Categoría: se reutiliza por nombre o se crea una sola vez.
      let idCategoria = existing?.idCategoria ?? null
      const categoriaNombre = String(row.categoria ?? '').trim()
      if (categoriaNombre) {
        let categoria = catByName.get(categoriaNombre.toLowerCase())
        if (!categoria) {
          categoria = { idCategoria: uid(), nombre: categoriaNombre, descripcion: null }
          catByName.set(categoriaNombre.toLowerCase(), categoria)
          categoryNameById.set(categoria.idCategoria, categoria.nombre)
          newCategories.push(categoria)
        }
        idCategoria = categoria.idCategoria
      }

      const idProducto = existing?.idProducto ?? uid()
      const productRow = {
        idProducto,
        idCategoria,
        codigoBarras: row.codigoBarras?.trim() || existing?.codigoBarras || undefined,
        nombre,
        descripcion: existing?.descripcion ?? null,
        // Si la planilla no trae el dato, se respeta lo que ya estaba.
        precioVentaCents: row.precioVentaCents || existing?.precioVentaCents || 0,
        costoCents: row.costoCents || existing?.costoCents || 0,
        unidad: row.unidad || 'u',
        orden: existing?.orden ?? 50,
        activo: 1,
        fechaCreacion: existing?.fechaCreacion ?? now(),
        fechaActualizacion: now(),
      }

      productsToPut.push(productRow)
      productPayloads.push({
        ...productRow,
        categoriaNombre: idCategoria ? categoryNameById.get(idCategoria) ?? null : null,
      })
      if (row.codigoBarras) productByCode.set(row.codigoBarras, productRow)
      productByName.set(normName(nombre), productRow)

      let stockEnLaSucursal = 0
      for (const sucursal of sucursales) {
        const key = `${sucursal.idSucursal}:${idProducto}`
        const inventory =
          invMap.get(key) ?? {
            idInventario: uid(),
            idSucursal: sucursal.idSucursal,
            idProducto,
            stockActual: 0,
            stockMinimo: 0,
          }

        const change = { idSucursal: sucursal.idSucursal, idProducto }
        if (row.stockMinimo !== null && row.stockMinimo !== undefined) {
          inventory.stockMinimo = Number(row.stockMinimo) || 0
          change.stockMinimo = inventory.stockMinimo
        }
        if (hasStockColumn && sucursal.idSucursal === branchId) {
          inventory.stockActual = Math.max(0, Number(row.stock) || 0)
          stockEnLaSucursal = inventory.stockActual
          change.stockActual = inventory.stockActual
        }
        if ('stockMinimo' in change || 'stockActual' in change) inventoryChanges.push(change)
        inventory.ultimaActualizacion = now()

        inventoriesToPut.push(inventory)
        invMap.set(key, inventory)
      }

      if (existing) result.updated += 1
      else result.created += 1
      if (stockEnLaSucursal > 0) result.stocked += 1
    }

    try {
      await db.transaction(
        'rw',
        [db.categorias, db.productos, db.inventarios, db.sincronizacion],
        async () => {
          if (newCategories.length) await db.categorias.bulkPut(newCategories)
          if (productsToPut.length) await db.productos.bulkPut(productsToPut)
          if (inventoriesToPut.length) await db.inventarios.bulkPut(inventoriesToPut)
          // Un lote de la cola por cada lote de la planilla.
          if (productPayloads.length) {
            await db.sincronizacion.add(
              syncEntry('productos', 'import', branchId ?? 'todas', {
                productos: productPayloads,
                inventarios: inventoryChanges,
              }),
            )
          }
        },
      )
    } catch (error) {
      throw new Error(
        `La importación se cortó cerca de la fila ${start + 1} de ${total}: ${error.message}`,
        { cause: error },
      )
    }

    onProgress?.(Math.min(start + chunk.length, total), total)
    // Deja que el navegador pinte la barra antes del próximo lote.
    await new Promise((resolve) => setTimeout(resolve, 0))
  }

  await db.transaction('rw', [db.auditoria, db.sincronizacion], async () => {
    const sucursal = sucursales.find((row) => row.idSucursal === branchId)
    await addAudit(
      auditEntry(
        user,
        'stock',
        `Importó ${total} productos desde una planilla: ${result.created} nuevos, ${result.updated} actualizados, ${result.stocked} con stock${
          sucursal ? ` en ${sucursal.nombre}` : ''
        }`,
        branchId,
      ),
    )
  })

  return result
}

export async function adjustStock({ user, productId, branchId, mode, qty, note }) {
  await db.transaction(
    'rw',
    [db.productos, db.inventarios, db.sucursales, db.auditoria, db.sincronizacion],
    async () => {
      const product = await db.productos.get(productId)
      const row = (await ensureInventory(productId, branchId)) ?? null
      const before = row.stockActual
      row.stockActual = mode === 'add' ? before + qty : qty
      row.ultimaActualizacion = now()
      await db.inventarios.put(row)

      const branch = await db.sucursales.get(branchId)
      await addAudit(
        auditEntry(
          user,
          'stock',
          mode === 'add'
            ? `Sumó ${qty} u. de ${product.nombre} en ${branch.nombre}: ${before} → ${row.stockActual}${note ? ` (${note})` : ''}`
            : `Ajustó el stock de ${product.nombre} en ${branch.nombre}: ${before} → ${row.stockActual}${note ? ` (${note})` : ''}`,
          branchId,
        ),
      )
      await db.sincronizacion.add(
        syncEntry('inventarios', 'ajuste', `${productId}:${branchId}`, {
          idProducto: productId,
          idSucursal: branchId,
          modo: mode === 'add' ? 'add' : 'set',
          cantidad: qty,
        }),
      )
    },
  )
}

export async function applyPriceAdjust({ user, idCategoria, percent, direction }) {
  const factor = 1 + (direction === 'down' ? -1 : 1) * (percent / 100)
  let affected = 0

  await db.transaction(
    'rw',
    [db.productos, db.categorias, db.auditoria, db.sincronizacion],
    async () => {
      const products = await db.productos.where('idCategoria').equals(idCategoria).toArray()
      for (const product of products) {
        if (!product.activo) continue
        product.precioVentaCents = Math.max(0, Math.round(product.precioVentaCents * factor))
        product.fechaActualizacion = now()
        await db.productos.put(product)
        await db.sincronizacion.add(
          syncEntry('productos', 'update', product.idProducto, await productPayload(product)),
        )
        affected += 1
      }

      if (affected) {
        const categoria = await db.categorias.get(idCategoria)
        await addAudit(
          auditEntry(
            user,
            'precio',
            `Ajustó ${direction === 'down' ? '−' : '+'}${percent}% los precios de ${categoria?.nombre ?? 'una categoría'} (${affected} productos)`,
            null,
          ),
        )
      }
    },
  )

  return affected
}

export async function deleteProduct({ user, productId }) {
  await db.transaction('rw', db.productos, db.auditoria, db.sincronizacion, async () => {
    const product = await db.productos.get(productId)
    if (!product) return
    product.activo = 0
    product.fechaActualizacion = now()
    await db.productos.put(product)
    await addAudit(
      auditEntry(user, 'stock', `Eliminó el producto "${product.nombre}"`, null),
    )
    await db.sincronizacion.add(syncEntry('productos', 'delete', productId, { idProducto: productId }))
  })
}

/** Cambia el stock mínimo de un producto en una sucursal concreta. */
export async function setStockMinimo({ user, productId, branchId, stockMinimo }) {
  await db.transaction(
    'rw',
    [db.productos, db.inventarios, db.auditoria, db.sincronizacion],
    async () => {
      const row = await ensureInventory(productId, branchId, { stockMinimo })
      await addAudit(
        auditEntry(
          user,
          'stock',
          `Cambió el stock mínimo de ${(await db.productos.get(productId))?.nombre ?? 'un producto'} a ${stockMinimo}`,
          branchId,
        ),
      )
      await db.sincronizacion.add(
        syncEntry('inventarios', 'minimo', `${productId}:${branchId}`, {
          idProducto: productId,
          idSucursal: branchId,
          stockMinimo: row.stockMinimo,
        }),
      )
    },
  )
}

// ===========================================================================
// Ventas
// ===========================================================================

export async function createSale({ user, branchId, lines, payments, discountCents = 0 }) {
  if (!lines.length) throw new Error('El carrito está vacío.')

  const codigo = await nextCode('V')

  return db.transaction(
    'rw',
    [
      db.ventas,
      db.detalleVentas,
      db.pagosVenta,
      db.inventarios,
      db.productos,
      db.auditoria,
      db.sincronizacion,
    ],
    async () => {
      const idVenta = uid()

      // Validar y descontar stock.
      for (const line of lines) {
        if (!line.idProducto) continue
        const row = await db.inventarios.get([branchId, line.idProducto])
        const available = row?.stockActual ?? 0
        if (line.cantidad > available) {
          const product = await db.productos.get(line.idProducto)
          throw new Error(
            `No hay stock suficiente de ${product?.nombre ?? 'un producto'} (quedan ${available}).`,
          )
        }
      }

      for (const line of lines) {
        if (!line.idProducto) continue
        const row = await db.inventarios.get([branchId, line.idProducto])
        row.stockActual -= line.cantidad
        row.ultimaActualizacion = now()
        await db.inventarios.put(row)
      }

      const subtotalCents = lines.reduce(
        (acc, l) => acc + l.cantidad * l.precioUnitarioCents,
        0,
      )
      const totalCents = Math.max(0, subtotalCents - discountCents)
      const metodoPago = payments.length > 1 ? 'MIXTO' : payments[0].metodo

      const sale = {
        idVenta,
        codigo,
        idSucursal: branchId,
        idUsuario: user.id,
        fechaVenta: now(),
        subtotalCents,
        descuentoCents: discountCents,
        totalCents,
        metodoPago,
        estado: 'COMPLETADA',
      }
      await db.ventas.put(sale)

      const items = lines.map((line) => ({
        idDetalle: uid(),
        idVenta,
        idProducto: line.idProducto ?? null,
        nombreProducto: line.nombreProducto,
        cantidad: line.cantidad,
        precioUnitarioCents: line.precioUnitarioCents,
        subtotalCents: Math.round(line.cantidad * line.precioUnitarioCents),
      }))
      await db.detalleVentas.bulkPut(items)

      const payRows = payments.map((payment) => ({
        idPago: uid(),
        idVenta,
        metodo: payment.metodo,
        montoCents: payment.montoCents,
      }))
      await db.pagosVenta.bulkPut(payRows)

      await addAudit(
        auditEntry(
          user,
          'venta',
          `Registró la venta ${codigo} por $ ${(totalCents / 100).toFixed(2)}`,
          branchId,
        ),
      )
      await db.sincronizacion.add(
        syncEntry('ventas', 'create', idVenta, { sale, items, payments: payRows }),
      )

      return { sale, items, payments: payRows }
    },
  )
}

export async function cancelSale({ user, saleId, reason = '' }) {
  await db.transaction(
    'rw',
    [db.ventas, db.detalleVentas, db.inventarios, db.productos, db.auditoria, db.sincronizacion],
    async () => {
      const sale = await db.ventas.get(saleId)
      if (!sale || sale.estado === 'CANCELADA') return

      sale.estado = 'CANCELADA'
      await db.ventas.put(sale)

      // Devolver el stock de los ítems que sí son productos del inventario.
      const items = await db.detalleVentas.where('idVenta').equals(saleId).toArray()
      for (const item of items) {
        if (!item.idProducto) continue
        const row = await db.inventarios.get([sale.idSucursal, item.idProducto])
        if (row) {
          row.stockActual += item.cantidad
          row.ultimaActualizacion = now()
          await db.inventarios.put(row)
        }
      }

      await addAudit(
        auditEntry(
          user,
          'venta',
          `Canceló la venta ${sale.codigo}${reason ? ` (${reason})` : ''} y devolvió el stock`,
          sale.idSucursal,
        ),
      )
      await db.sincronizacion.add(
        syncEntry('ventas', 'cancel', saleId, { idVenta: saleId, motivo: reason || null }),
      )
    },
  )
}

// ===========================================================================
// Caja
// ===========================================================================

export async function openCash({ user, branchId, openingCents }) {
  const idSesion = uid()
  await db.transaction(
    'rw',
    [db.cajaSesiones, db.sucursales, db.auditoria, db.sincronizacion],
    async () => {
      const session = {
        idSesion,
        idSucursal: branchId,
        idUsuarioApertura: user.id,
        idUsuarioCierre: null,
        fechaApertura: now(),
        montoAperturaCents: openingCents,
        fechaCierre: null,
        montoEsperadoCents: null,
        montoContadoCents: null,
        diferenciaCents: null,
        estado: 'ABIERTA',
        notas: null,
      }
      await db.cajaSesiones.put(session)
      const branch = await db.sucursales.get(branchId)
      await addAudit(
        auditEntry(
          user,
          'caja',
          `Abrió la caja de ${branch.nombre} con $ ${(openingCents / 100).toFixed(2)}`,
          branchId,
        ),
      )
      await db.sincronizacion.add(syncEntry('cajaSesiones', 'create', idSesion, session))
    },
  )
  return idSesion
}

export async function closeCash({ user, session, countedCents, expectedCents, note }) {
  await db.transaction(
    'rw',
    [db.cajaSesiones, db.sucursales, db.auditoria, db.sincronizacion],
    async () => {
      const row = await db.cajaSesiones.get(session.idSesion)
      row.fechaCierre = now()
      row.idUsuarioCierre = user.id
      row.montoContadoCents = countedCents
      row.montoEsperadoCents = expectedCents
      row.diferenciaCents = countedCents - expectedCents
      row.estado = 'CERRADA'
      row.notas = note || null
      await db.cajaSesiones.put(row)

      const branch = await db.sucursales.get(session.idSucursal)
      await addAudit(
        auditEntry(
          user,
          'caja',
          `Cerró la caja de ${branch.nombre}: esperado $ ${(expectedCents / 100).toFixed(2)}, contado $ ${(countedCents / 100).toFixed(2)}, diferencia $ ${((countedCents - expectedCents) / 100).toFixed(2)}${note ? ` (${note})` : ''}`,
          session.idSucursal,
        ),
      )
      await db.sincronizacion.add(syncEntry('cajaSesiones', 'close', row.idSesion, row))
    },
  )
}

export async function addCashMove({ user, session, kind, amountCents, note }) {
  const idMovimiento = uid()
  await db.transaction('rw', db.cajaMovimientos, db.auditoria, db.sincronizacion, async () => {
    const movement = {
      idMovimiento,
      idSesion: session.idSesion,
      idUsuario: user.id,
      tipo: kind,
      montoCents: amountCents,
      nota: note || null,
      fechaCreacion: now(),
    }
    await db.cajaMovimientos.put(movement)
    await addAudit(
      auditEntry(
        user,
        'caja',
        `${kind === 'INGRESO' ? 'Ingreso' : 'Egreso'} de caja por $ ${(amountCents / 100).toFixed(2)}${note ? ` (${note})` : ''}`,
        session.idSucursal,
      ),
    )
    await db.sincronizacion.add(
      syncEntry('cajaMovimientos', 'create', idMovimiento, movement),
    )
  })
}

// ===========================================================================
// Transferencias entre sucursales
// ===========================================================================

export async function createTransfer({ user, productId, qty, fromBranch, toBranch }) {
  const codigo = await nextCode('T')
  const idTransferencia = uid()

  await db.transaction(
    'rw',
    [
      db.transferencias,
      db.detalleTransferencias,
      db.transferenciasEventos,
      db.productos,
      db.sucursales,
      db.auditoria,
      db.sincronizacion,
    ],
    async () => {
      const transfer = {
        idTransferencia,
        codigo,
        idSucursalOrigen: fromBranch,
        idSucursalDestino: toBranch,
        idUsuarioEnvia: user.id,
        idUsuarioRecibe: null,
        estado: 'PENDIENTE',
        fechaEnvio: now(),
        fechaRecepcion: null,
      }
      await db.transferencias.put(transfer)

      const detail = {
        idDetalleTransf: uid(),
        idTransferencia,
        idProducto: productId,
        cantidad: qty,
        cantidadRecibida: null,
      }
      await db.detalleTransferencias.put(detail)

      const evento = {
        idEvento: uid(),
        idTransferencia,
        idUsuario: user.id,
        estado: 'PENDIENTE',
        nota: null,
        fechaCreacion: now(),
      }
      await db.transferenciasEventos.put(evento)

      const product = await db.productos.get(productId)
      const from = await db.sucursales.get(fromBranch)
      const to = await db.sucursales.get(toBranch)
      await addAudit(
        auditEntry(
          user,
          'transferencia',
          `Solicitó traslado ${codigo} (${product.nombre} × ${qty}) de ${from.nombre} a ${to.nombre}`,
          fromBranch,
        ),
      )
      await db.sincronizacion.add(
        syncEntry('transferencias', 'create', idTransferencia, { transfer, detail, evento }),
      )
    },
  )

  return idTransferencia
}

/** Carga la transferencia y su primera línea de detalle. */
async function loadTransfer(idTransferencia) {
  const transfer = await db.transferencias.get(idTransferencia)
  if (!transfer) throw new Error('La transferencia no existe.')
  const detail = await db.detalleTransferencias
    .where('idTransferencia')
    .equals(idTransferencia)
    .first()
  if (!detail) throw new Error('La transferencia no tiene productos.')
  return { transfer, detail }
}

async function addEvent(transfer, user, estado, nota) {
  const evento = {
    idEvento: uid(),
    idTransferencia: transfer.idTransferencia,
    idUsuario: user.id,
    estado,
    nota: nota || null,
    fechaCreacion: now(),
  }
  await db.transferenciasEventos.put(evento)
  return evento
}

export async function dispatchTransfer({ user, idTransferencia }) {
  await db.transaction(
    'rw',
    [
      db.transferencias,
      db.detalleTransferencias,
      db.transferenciasEventos,
      db.inventarios,
      db.productos,
      db.sucursales,
      db.auditoria,
      db.sincronizacion,
    ],
    async () => {
      const { transfer, detail } = await loadTransfer(idTransferencia)
      if (transfer.estado !== 'PENDIENTE') {
        throw new Error('Solo se puede despachar una transferencia pendiente.')
      }

      const stockRow = await db.inventarios.get([
        transfer.idSucursalOrigen,
        detail.idProducto,
      ])
      if (!stockRow || stockRow.stockActual < detail.cantidad) {
        throw new Error('La sucursal de origen no tiene stock suficiente para despachar.')
      }
      stockRow.stockActual -= detail.cantidad
      stockRow.ultimaActualizacion = now()
      await db.inventarios.put(stockRow)

      transfer.estado = 'EN_TRANSITO'
      await db.transferencias.put(transfer)
      const evento = await addEvent(transfer, user, 'EN_TRANSITO')

      const product = await db.productos.get(detail.idProducto)
      const from = await db.sucursales.get(transfer.idSucursalOrigen)
      await addAudit(
        auditEntry(
          user,
          'transferencia',
          `Despachó ${transfer.codigo} desde ${from.nombre} (${product.nombre} × ${detail.cantidad})`,
          transfer.idSucursalOrigen,
        ),
      )
      await db.sincronizacion.add(
        syncEntry('transferencias', 'dispatch', transfer.idTransferencia, {
          idTransferencia: transfer.idTransferencia,
          evento,
        }),
      )
    },
  )
}

export async function receiveTransfer({ user, idTransferencia, receivedQty }) {
  await db.transaction(
    'rw',
    [
      db.transferencias,
      db.detalleTransferencias,
      db.transferenciasEventos,
      db.inventarios,
      db.productos,
      db.sucursales,
      db.auditoria,
      db.sincronizacion,
    ],
    async () => {
      const { transfer, detail } = await loadTransfer(idTransferencia)
      if (transfer.estado !== 'EN_TRANSITO') {
        throw new Error('Solo se puede recibir una transferencia en tránsito.')
      }

      const stockRow = (await db.inventarios.get([
        transfer.idSucursalDestino,
        detail.idProducto,
      ])) ?? {
        idInventario: uid(),
        idSucursal: transfer.idSucursalDestino,
        idProducto: detail.idProducto,
        stockActual: 0,
        stockMinimo: 0,
        ultimaActualizacion: now(),
      }
      stockRow.stockActual += receivedQty
      stockRow.ultimaActualizacion = now()
      await db.inventarios.put(stockRow)

      transfer.estado = 'COMPLETADA'
      transfer.idUsuarioRecibe = user.id
      transfer.fechaRecepcion = now()
      await db.transferencias.put(transfer)

      detail.cantidadRecibida = receivedQty
      await db.detalleTransferencias.put(detail)

      const evento = await addEvent(
        transfer,
        user,
        'COMPLETADA',
        receivedQty !== detail.cantidad
          ? `Recibió ${receivedQty} de ${detail.cantidad}`
          : null,
      )

      const product = await db.productos.get(detail.idProducto)
      const to = await db.sucursales.get(transfer.idSucursalDestino)
      await addAudit(
        auditEntry(
          user,
          'transferencia',
          `Recibió ${transfer.codigo} en ${to.nombre} (${receivedQty} de ${detail.cantidad} u. de ${product.nombre})`,
          transfer.idSucursalDestino,
        ),
      )
      await db.sincronizacion.add(
        syncEntry('transferencias', 'receive', transfer.idTransferencia, {
          idTransferencia: transfer.idTransferencia,
          cantidadRecibida: receivedQty,
          fechaRecepcion: transfer.fechaRecepcion,
          evento,
        }),
      )
    },
  )
}

export async function rejectTransfer({ user, idTransferencia, note }) {
  await db.transaction(
    'rw',
    [
      db.transferencias,
      db.transferenciasEventos,
      db.auditoria,
      db.sincronizacion,
    ],
    async () => {
      const { transfer } = await loadTransfer(idTransferencia)
      if (transfer.estado !== 'PENDIENTE') {
        throw new Error('Solo se puede cancelar una transferencia pendiente.')
      }

      transfer.estado = 'CANCELADA'
      await db.transferencias.put(transfer)
      const evento = await addEvent(
        transfer,
        user,
        'CANCELADA',
        note || 'Sin stock disponible para enviar',
      )

      await addAudit(
        auditEntry(user, 'transferencia', `Canceló ${transfer.codigo}`, transfer.idSucursalOrigen),
      )
      await db.sincronizacion.add(
        syncEntry('transferencias', 'reject', transfer.idTransferencia, {
          idTransferencia: transfer.idTransferencia,
          evento,
        }),
      )
    },
  )
}

// ===========================================================================
// Usuarios
// ===========================================================================

/**
 * Alta o edición de un usuario. Va directo al servidor (necesita conexión):
 * las contraseñas solo se procesan allá y la auditoría la escribe el servidor.
 *
 * @param {object} input
 * @param {object} input.data { idUsuario?, nombre, email, rol, idSucursalDefecto, activo, password? }
 */
export async function saveUser({ data }) {
  const body = {
    nombre: data.nombre.trim(),
    email: data.email.trim().toLowerCase(),
    rol: data.rol,
    idSucursalDefecto: data.idSucursalDefecto || null,
    activo: data.activo !== false,
    ...(data.password ? { password: data.password } : {}),
  }
  const { usuario } = data.idUsuario
    ? await apiUpdateUser(data.idUsuario, body)
    : await apiCreateUser(body)

  const existing = await db.usuarios.get(usuario.idUsuario)
  await db.usuarios.put({ ...usuario, passwordHash: existing?.passwordHash })
  return usuario.idUsuario
}

/**
 * Elimina una cuenta de empleado. Requiere conexión y permiso de dueño: el
 * servidor es quien decide si se puede (la persona no debe tener historial).
 * Si lo permite, la fila desaparece de Neon y de la copia local del dispositivo.
 */
export async function deleteUser({ idUsuario }) {
  await apiDeleteUser(idUsuario)
  await db.usuarios.delete(idUsuario)
  return idUsuario
}

// ===========================================================================
// Ventas perdidas
// ===========================================================================

/**
 * Registra lo que un cliente pidió y no se pudo vender por falta de stock.
 * Es el dato que el sistema anterior nunca guardaba.
 */
export async function recordLostSale({ user, branchId, product, cantidad, disponible }) {
  const row = {
    idVentaPerdida: uid(),
    idSucursal: branchId,
    idUsuario: user.id,
    idProducto: product?.idProducto ?? null,
    nombreProducto: product?.nombre ?? 'Producto',
    cantidad: Number(cantidad) || 0,
    stockDisponible: Number(disponible) || 0,
    motivo: 'SIN_STOCK',
    fechaCreacion: now(),
  }
  await db.transaction('rw', db.ventasPerdidas, db.sincronizacion, async () => {
    await db.ventasPerdidas.put(row)
    await db.sincronizacion.add(syncEntry('ventasPerdidas', 'create', row.idVentaPerdida, row))
  })
  return row
}
