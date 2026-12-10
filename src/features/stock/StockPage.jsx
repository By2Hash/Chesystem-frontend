import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'

import PageHeader from '../../components/PageHeader.jsx'
import Icon from '../../components/Icon.jsx'
import Button, { IconButton } from '../../components/ui/Button.jsx'
import { Card } from '../../components/ui/Card.jsx'
import Badge, { StockBadge } from '../../components/ui/Badge.jsx'
import EmptyState from '../../components/ui/EmptyState.jsx'
import Modal from '../../components/ui/Modal.jsx'
import BarcodeScanner from '../../components/ui/BarcodeScanner.jsx'
import { Field, Input, Select, Textarea, SearchInput } from '../../components/ui/Field.jsx'
import { SkeletonCard } from '../../components/ui/Skeleton.jsx'
import { db, getSetting, setSetting, stockStatus } from '../../lib/db.js'
import {
  money,
  parseMoneyToCents,
  centsToInput,
} from '../../lib/format.js'
import { UNITS, can } from '../../lib/constants.js'
import {
  adjustStock,
  applyPriceAdjust,
  deleteProduct,
  importProducts,
  saveProduct,
} from '../../lib/actions.js'
import { exportProductsCsv } from '../../lib/backup.js'
import { ACCEPTED_FILES, readProductSheet } from '../../lib/spreadsheet.js'
import { useSync } from '../../state/SyncContext.jsx'
import Switch from '../../components/ui/Switch.jsx'
import { useAuth } from '../../state/AuthContext.jsx'
import { useToast } from '../../state/ToastContext.jsx'
import { useConfirm } from '../../state/ConfirmContext.jsx'

const NEW_CATEGORY = '__nueva__'
const PAGE_SIZES = [50, 100, 200, 500, 1000]
const DEFAULT_PAGE_SIZE = 50

export default function StockPage() {
  const { user, branchId } = useAuth()
  const { flush } = useSync()
  // Dueño y empleado/a cargan y editan (el servidor limita al empleado a su sucursal).
  const canEdit = can(user, 'stock.edit')
  const { toast } = useToast()
  const confirm = useConfirm()

  const data = useLiveQuery(async () => {
    const [branches, products, inventories, categories] = await Promise.all([
      db.sucursales.toArray(),
      db.productos.filter((product) => product.activo === 1).toArray(),
      db.inventarios.toArray(),
      db.categorias.toArray(),
    ])
    return { branches, products, inventories, categories }
  }, [])

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [modal, setModal] = useState(null)

  useEffect(() => {
    let active = true
    getSetting('stockPageSize', DEFAULT_PAGE_SIZE).then((value) => {
      const size = Number(value)
      if (active && PAGE_SIZES.includes(size)) setPageSize(size)
    })
    return () => {
      active = false
    }
  }, [])

  const branches = data?.branches ?? []
  const categories = useMemo(() => data?.categories ?? [], [data])
  const categoriesById = useMemo(
    () => new Map(categories.map((entry) => [entry.idCategoria, entry])),
    [categories],
  )

  const workingBranch =
    branchId === 'all'
      ? branches[0] ?? null
      : branches.find((branch) => branch.idSucursal === branchId) ?? branches[0] ?? null

  const rows = useMemo(() => {
    if (!data || !workingBranch) return []
    const query = search.trim().toLowerCase()
    // Índice sucursal:producto → inventario. Buscar con `.find` dentro del map
    // recorría 4.600 filas por cada producto y colgaba la pantalla.
    const inventoryByKey = new Map(
      data.inventories.map((entry) => [`${entry.idSucursal}:${entry.idProducto}`, entry]),
    )

    return data.products
      .map((product) => {
        const stockByBranch = {}
        const minByBranch = {}
        for (const branch of data.branches) {
          const row = inventoryByKey.get(`${branch.idSucursal}:${product.idProducto}`)
          stockByBranch[branch.idSucursal] = row?.stockActual ?? 0
          minByBranch[branch.idSucursal] = row?.stockMinimo ?? 0
        }
        const current = stockByBranch[workingBranch.idSucursal] ?? 0
        const min = minByBranch[workingBranch.idSucursal] ?? 0
        return {
          product,
          category: product.idCategoria ? categoriesById.get(product.idCategoria) : null,
          stockByBranch,
          current,
          min,
          status: stockStatus(current, min),
        }
      })
      .filter((row) => {
        if (
          query &&
          !row.product.nombre.toLowerCase().includes(query) &&
          !(row.product.codigoBarras ?? '').includes(query)
        ) {
          return false
        }
        if (statusFilter !== 'all' && row.status !== statusFilter) return false
        if (categoryFilter !== 'all' && row.product.idCategoria !== categoryFilter) return false
        return true
      })
      .sort((a, b) => a.product.nombre.localeCompare(b.product.nombre, 'es'))
  }, [data, workingBranch, search, statusFilter, categoryFilter, categoriesById])

  // Con miles de productos, montar toda la tabla de una vez congela el
  // navegador. Se muestra de a una página, con tamaño elegible.
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
  const currentPage = Math.min(page, totalPages - 1)
  const pageRows = useMemo(
    () => rows.slice(currentPage * pageSize, currentPage * pageSize + pageSize),
    [rows, currentPage, pageSize],
  )

  function changePageSize(value) {
    const size = Number(value)
    if (!PAGE_SIZES.includes(size)) return
    setPageSize(size)
    setPage(0)
    // Se recuerda en este dispositivo para la próxima vez.
    setSetting('stockPageSize', size).catch(() => {})
  }

  // Volver a la primera página al cambiar un filtro se hace en cada handler,
  // así no hace falta un effect que dispare renders en cascada.

  if (!data) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Inventario y stock</h1>
          </div>
        </div>
        <SkeletonCard />
      </>
    )
  }

  async function handleDelete(product) {
    const ok = await confirm({
      title: 'Eliminar producto',
      description: `"${product.nombre}" deja de aparecer en el punto de venta. Las ventas viejas conservan su nombre.`,
      confirmLabel: 'Eliminar producto',
      tone: 'danger',
      requireText: product.nombre,
    })
    if (!ok) return
    try {
      await deleteProduct({ user, productId: product.idProducto })
      toast({ kind: 'ok', title: 'Producto eliminado', message: product.nombre })
    } catch (error) {
      toast({ kind: 'error', title: 'No se pudo eliminar', message: error.message })
    }
  }

  return (
    <>
      <PageHeader
        title="Inventario y stock"
        subtitle="Un precio por producto para las dos sucursales. El stock se lleva por sucursal."
        actions={
          <>
            <Button
              icon="download"
              onClick={() => exportProductsCsv(data.products, data.categories)}
              disabled={!data.products.length}
            >
              Exportar CSV
            </Button>
            {canEdit ? (
              <>
                <Button icon="upload" onClick={() => setModal({ type: 'import' })}>
                  Carga masiva
                </Button>
                <Button
                  icon="arrowUp"
                  onClick={() => setModal({ type: 'price' })}
                  disabled={!categories.length}
                >
                  Ajuste por proveedor
                </Button>
                <Button
                  variant="primary"
                  icon="plus"
                  onClick={() => setModal({ type: 'product' })}
                >
                  Nuevo producto
                </Button>
              </>
            ) : null}
          </>
        }
      />

      <div className="toolbar">
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value)
            setPage(0)
          }}
          placeholder="Buscar por nombre o código…"
          label="Buscar producto"
        />

        <Select
          aria-label="Filtrar por estado"
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value)
            setPage(0)
          }}
          style={{ width: 'auto' }}
        >
          <option value="all">Todos los estados</option>
          <option value="ok">Óptimo</option>
          <option value="low">Umbral mínimo</option>
          <option value="crit">Crítico</option>
        </Select>

        <Select
          aria-label="Filtrar por proveedor o categoría"
          value={categoryFilter}
          onChange={(event) => {
            setCategoryFilter(event.target.value)
            setPage(0)
          }}
          style={{ width: 'auto' }}
        >
          <option value="all">Todas las categorías</option>
          {categories.map((category) => (
            <option key={category.idCategoria} value={category.idCategoria}>
              {category.nombre}
            </option>
          ))}
        </Select>

        <span className="muted" style={{ fontSize: 12 }}>
          Estado según {workingBranch?.nombre ?? '—'}
        </span>
      </div>

      {rows.length === 0 ? (
        <Card>
          <EmptyState
            title={data.products.length ? 'Sin resultados' : 'Todavía no hay productos'}
            description={
              data.products.length
                ? 'Probá con otro nombre, código o filtro.'
                : 'Cargá el primer producto para poder venderlo en el punto de venta.'
            }
            suggestions={[
              data.products.length
                ? {
                    label: 'Limpiar filtros',
                    onClick: () => {
                      setSearch('')
                      setStatusFilter('all')
                      setCategoryFilter('all')
                      setPage(0)
                    },
                  }
                : canEdit
                  ? { label: 'Nuevo producto', onClick: () => setModal({ type: 'product' }) }
                  : null,
            ].filter(Boolean)}
          />
        </Card>
      ) : (
        <div className="table-wrap">
          <table className="table" style={{ minWidth: 640 }}>
            <caption className="sr-only">
              Inventario con stock por sucursal, mínimo, precio y estado
            </caption>
            <thead>
              <tr>
                <th scope="col">Producto</th>
                {branches.map((branch) => (
                  <th scope="col" className="r" key={branch.idSucursal}>
                    {branch.nombreCorto ?? branch.nombre}
                  </th>
                ))}
                <th scope="col" className="r">
                  Mínimo
                </th>
                <th scope="col" className="r">
                  Precio
                </th>
                <th scope="col" className="c">
                  Estado
                </th>
                <th scope="col">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => (
                <tr key={row.product.idProducto}>
                  <td>
                    <div className="cell-title">{row.product.nombre}</div>
                    <div className="cell-sub">
                      {row.product.codigoBarras ?? 'sin código'} ·{' '}
                      {row.category?.nombre ?? 'sin categoría'}
                    </div>
                  </td>
                  {branches.map((branch) => (
                    <td
                      className="r"
                      key={branch.idSucursal}
                      style={
                        branch.idSucursal === workingBranch?.idSucursal
                          ? { fontWeight: 700, color: 'var(--ink)' }
                          : { color: 'var(--ink3)' }
                      }
                    >
                      {row.stockByBranch[branch.idSucursal] ?? 0}
                    </td>
                  ))}
                  <td className="r muted">{row.min}</td>
                  <td className="r">
                    {row.product.precioVentaCents > 0 ? (
                      money(row.product.precioVentaCents)
                    ) : (
                      <Badge tone="crit" icon="alert">
                        Sin precio
                      </Badge>
                    )}
                  </td>
                  <td className="c">
                    <StockBadge status={row.status} />
                  </td>
                  <td>
                    {canEdit ? (
                    <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                      <IconButton
                        icon="plus"
                        label={`Sumar stock a ${row.product.nombre}`}
                        onClick={() =>
                          setModal({ type: 'adjust', product: row.product })
                        }
                      />
                      <IconButton
                        icon="edit"
                        label={`Editar ${row.product.nombre}`}
                        onClick={() => setModal({ type: 'product', product: row.product })}
                      />
                      <IconButton
                        icon="trash"
                        label={`Eliminar ${row.product.nombre}`}
                        onClick={() => handleDelete(row.product)}
                      />
                    </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {rows.length > DEFAULT_PAGE_SIZE ? (
            <div className="pager">
              <span className="pager__info">
                {currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, rows.length)} de{' '}
                {rows.length}
              </span>
              <div className="row" style={{ gap: 6 }}>
                <label className="pager__size">
                  <span>Mostrar</span>
                  <Select
                    aria-label="Productos por página"
                    value={pageSize}
                    onChange={(event) => changePageSize(event.target.value)}
                    style={{ width: 'auto' }}
                  >
                    {PAGE_SIZES.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </Select>
                </label>
                <Button
                  variant="secondary"
                  icon="chevronLeft"
                  onClick={() => setPage((value) => Math.max(0, value - 1))}
                  disabled={currentPage === 0}
                >
                  Anterior
                </Button>
                <span className="pager__page">
                  {currentPage + 1} / {totalPages}
                </span>
                <Button
                  variant="secondary"
                  icon="chevronRight"
                  onClick={() => setPage((value) => Math.min(totalPages - 1, value + 1))}
                  disabled={currentPage >= totalPages - 1}
                >
                  Siguiente
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <p className="muted" style={{ marginTop: 10, fontSize: 12 }}>
        El <b>+</b> de cada fila suma mercadería sin pisar el stock actual. Un precio
        único vale para las dos sucursales.
      </p>

      {modal?.type === 'product' ? (
        <ProductModal
          product={modal.product ?? null}
          categories={categories}
          branch={workingBranch}
          onClose={() => setModal(null)}
          onSubmit={async (payload) => {
          try {
            const productId = await saveProduct({ user, product: payload.product })
            if (payload.extraQty > 0) {
              await adjustStock({
                user,
                productId,
                branchId: workingBranch.idSucursal,
                mode: 'add',
                qty: payload.extraQty,
                note: payload.product.idProducto ? 'Sumar mercadería' : 'Stock inicial',
              })
            }
            toast({
              kind: 'ok',
              title: payload.product.idProducto ? 'Producto actualizado' : 'Producto creado',
              message: payload.extraQty
                ? `Se sumaron ${payload.extraQty} u. en ${workingBranch.nombre}.`
                : 'El precio ya vale en las dos sucursales.',
            })
            setModal(null)
          } catch (error) {
            toast({ kind: 'error', title: 'No se pudo guardar', message: error.message })
          }
        }}
        />
      ) : null}

      {modal?.type === 'adjust' ? (
        <AdjustStockModal
          product={modal.product}
          branch={workingBranch}
          onClose={() => setModal(null)}
          onSubmit={async (mode, qty, note) => {
          try {
            await adjustStock({
              user,
              productId: modal.product.idProducto,
              branchId: workingBranch.idSucursal,
              mode,
              qty,
              note,
            })
            const total = mode === 'add' ? 'sumado' : 'fijado'
            toast({
              kind: 'ok',
              title: 'Stock actualizado',
              message: `${qty} u. ${total} en ${workingBranch.nombre}.`,
            })
            setModal(null)
          } catch (error) {
            toast({ kind: 'error', title: 'No se pudo ajustar', message: error.message })
          }
        }}
        />
      ) : null}

      {modal?.type === 'price' ? (
        <PriceAdjustModal
          categories={categories}
          onClose={() => setModal(null)}
          onSubmit={async (idCategoria, percent, direction) => {
          try {
            const affected = await applyPriceAdjust({ user, idCategoria, percent, direction })
            const categoria = categoriesById.get(idCategoria)
            toast({
              kind: affected ? 'ok' : 'warn',
              title: affected ? 'Precios actualizados' : 'Sin productos',
              message: affected
                ? `${affected} productos de ${categoria?.nombre ?? 'la categoría'} ajustados ${direction === 'down' ? '−' : '+'}${percent} %.`
                : `No hay productos activos en ${categoria?.nombre ?? 'esa categoría'}.`,
            })
            setModal(null)
          } catch (error) {
            toast({ kind: 'error', title: 'No se pudo ajustar', message: error.message })
          }
        }}
        />
      ) : null}

      {modal?.type === 'import' ? (
        <ImportModal
          branch={workingBranch}
          onClose={() => setModal(null)}
          onImport={async ({ rows: rowsToImport, updateExisting, hasStockColumn, onProgress }) => {
          let resumen
          try {
            resumen = await importProducts({
              user,
              branchId: workingBranch?.idSucursal ?? null,
              rows: rowsToImport,
              updateExisting,
              hasStockColumn,
              onProgress,
            })
          } catch (error) {
            toast({
              kind: 'error',
              title: 'No se pudo importar',
              message: error.message,
            })
            return
          }

          // La importación local ya terminó: se avisa enseguida y la subida al
          // servidor sigue en segundo plano (la cola tiene un lote por bloque).
          toast({
            kind: resumen.created || resumen.updated ? 'ok' : 'warn',
            title: 'Carga masiva terminada',
            message: `${resumen.created} productos creados${
              resumen.updated ? ` · ${resumen.updated} actualizados` : ''
            }${
              resumen.stocked
                ? ` · ${resumen.stocked} con stock en ${workingBranch?.nombre ?? 'la sucursal'}`
                : ''
            }${resumen.skipped ? ` · ${resumen.skipped} omitidos` : ''}.`,
          })
          setModal(null)

          flush()
        }}
        />
      ) : null}
    </>
  )
}

/* -------------------------------------------------------------------------
   Formulario de producto
   ------------------------------------------------------------------------- */
function ProductModal({ product, categories, branch, onClose, onSubmit }) {
  const isNew = !product
  const initialCategory =
    product?.idCategoria ?? categories[0]?.idCategoria ?? NEW_CATEGORY

  const [codigoBarras, setCodigoBarras] = useState(product?.codigoBarras ?? '')
  const [nombre, setNombre] = useState(product?.nombre ?? '')
  const [idCategoria, setIdCategoria] = useState(initialCategory)
  const [categoriaNueva, setCategoriaNueva] = useState('')
  const [unidad, setUnidad] = useState(product?.unidad ?? 'u')
  const [precio, setPrecio] = useState(product ? centsToInput(product.precioVentaCents) : '')
  const [costo, setCosto] = useState(product ? centsToInput(product.costoCents) : '')
  const [stockMinimo, setStockMinimo] = useState(() => {
    if (!product) return '10'
    return String(product.stockMinimo ?? 0)
  })
  const [extraQty, setExtraQty] = useState('0')
  const [scanOpen, setScanOpen] = useState(false)
  const [error, setError] = useState('')

  // El mínimo se guarda por sucursal; el formulario lo aplica a todas.
  const inventory = useLiveQuery(
    () =>
      product && branch
        ? db.inventarios.get([branch.idSucursal, product.idProducto])
        : null,
    [product?.idProducto, branch?.idSucursal],
  )

  const minValue = isNew ? stockMinimo : String(inventory?.stockMinimo ?? stockMinimo)

  function submit() {
    const cleanBarcode = codigoBarras.trim()
    if (!/^\d{8,14}$/.test(cleanBarcode)) {
      setError('El código de barras debe tener entre 8 y 14 números.')
      return
    }
    if (nombre.trim().length < 2) {
      setError('Escribí el nombre del producto.')
      return
    }
    if (idCategoria === NEW_CATEGORY && categoriaNueva.trim().length < 2) {
      setError('Escribí el nombre de la nueva categoría.')
      return
    }
    const precioVentaCents = parseMoneyToCents(precio)
    if (precioVentaCents <= 0) {
      setError('El precio tiene que ser mayor a cero.')
      return
    }
    const costoCents = parseMoneyToCents(costo)
    const min = Number.parseInt(minValue, 10)
    if (!Number.isFinite(min) || min < 0) {
      setError('El stock mínimo tiene que ser un número entero.')
      return
    }
    const qty = Number.parseInt(extraQty, 10) || 0
    if (qty < 0) {
      setError('La cantidad tiene que ser 0 o más.')
      return
    }

    onSubmit({
      product: {
        idProducto: product?.idProducto,
        codigoBarras: cleanBarcode,
        nombre: nombre.trim(),
        idCategoria: idCategoria === NEW_CATEGORY ? null : idCategoria,
        categoriaNueva: idCategoria === NEW_CATEGORY ? categoriaNueva.trim() : '',
        unidad,
        precioVentaCents,
        costoCents,
        stockMinimo: min,
        activo: true,
        orden: product?.orden,
      },
      extraQty: qty,
    })
  }

  return (
    <Modal
      open
      wide
      title={isNew ? 'Nuevo producto' : 'Editar producto'}
      subtitle={
        isNew
          ? 'Se crea para las dos sucursales, con stock inicial en la sucursal activa.'
          : 'El precio aplica a las dos sucursales. El stock se lleva por separado.'
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={submit}>
            {isNew ? 'Crear producto' : 'Guardar cambios'}
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Código de barras" hint="Entre 8 y 14 números, o escanealo con la cámara." htmlFor="product-barcode">
          <div className="field-with-action">
            <IconButton
              icon="camera"
              variant="secondary"
              label="Escanear el código con la cámara"
              onClick={() => setScanOpen(true)}
            />
            <Input
              id="product-barcode"
              inputMode="numeric"
              value={codigoBarras}
              onChange={(event) => setCodigoBarras(event.target.value)}
              placeholder="7790001000011"
            />
          </div>
        </Field>

        <Field label="Nombre del producto" htmlFor="product-name">
          <Input
            id="product-name"
            value={nombre}
            onChange={(event) => setNombre(event.target.value)}
            placeholder="Ej.: Jamón Cocido Natural 200 g"
          />
        </Field>

        <div className="form-row">
          <Field label="Proveedor / categoría" htmlFor="product-category">
            <Select
              id="product-category"
              value={idCategoria}
              onChange={(event) => setIdCategoria(event.target.value)}
            >
              {categories.map((entry) => (
                <option key={entry.idCategoria} value={entry.idCategoria}>
                  {entry.nombre}
                </option>
              ))}
              <option value={NEW_CATEGORY}>➕ Nueva categoría…</option>
            </Select>
          </Field>
          <Field label="Unidad" htmlFor="product-unit">
            <Select id="product-unit" value={unidad} onChange={(event) => setUnidad(event.target.value)}>
              {UNITS.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {idCategoria === NEW_CATEGORY ? (
          <Field label="Nombre de la nueva categoría" htmlFor="product-category-new">
            <Input
              id="product-category-new"
              value={categoriaNueva}
              onChange={(event) => setCategoriaNueva(event.target.value)}
              placeholder="Ej.: Fiambres"
            />
          </Field>
        ) : null}

        <div className="form-row">
          <Field label="Precio de venta" hint="Único para las dos sucursales." htmlFor="product-price">
            <Input
              id="product-price"
              inputMode="decimal"
              value={precio}
              onChange={(event) => setPrecio(event.target.value)}
              placeholder="0,00"
            />
          </Field>
          <Field label="Costo" hint="Sirve para calcular el margen." htmlFor="product-cost">
            <Input
              id="product-cost"
              inputMode="decimal"
              value={costo}
              onChange={(event) => setCosto(event.target.value)}
              placeholder="0,00"
            />
          </Field>
        </div>

        <div className="form-row">
          <Field
            label={isNew ? `Stock inicial en ${branch?.nombre ?? 'la sucursal'}` : 'Sumar mercadería'}
            hint={
              isNew
                ? 'Se puede corregir después desde el + de la fila.'
                : 'Se suma al stock actual. Ej.: hay 12 y llegan 30 → quedan 42.'
            }
            htmlFor="product-qty"
          >
            <Input
              id="product-qty"
              inputMode="numeric"
              value={extraQty}
              onChange={(event) => setExtraQty(event.target.value)}
            />
          </Field>
          <Field label="Stock mínimo" hint="Dispara la alerta de stock." htmlFor="product-min">
            <Input
              id="product-min"
              inputMode="numeric"
              value={minValue}
              onChange={(event) => setStockMinimo(event.target.value)}
              readOnly={!isNew}
            />
          </Field>
        </div>

        {!isNew && branch ? (
          <p className="field__hint">
            Stock actual en {branch.nombre}:{' '}
            <StockHint product={product} branch={branch} /> · el mínimo se edita por sucursal
            desde la fila.
          </p>
        ) : null}

        {error ? (
          <p className="field__error" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      {scanOpen ? (
        <BarcodeScanner
          title="Escanear código de barras"
          subtitle="Apuntá la cámara al código del producto."
          onClose={() => setScanOpen(false)}
          onDetected={(code) => {
            setCodigoBarras(code.replace(/\s+/g, '').slice(0, 14))
            setError('')
          }}
        />
      ) : null}
    </Modal>
  )
}

function StockHint({ product, branch }) {
  const row = useLiveQuery(
    () =>
      product && branch
        ? db.inventarios.get([branch.idSucursal, product.idProducto])
        : null,
    [product?.idProducto, branch?.idSucursal],
  )
  return <>{row?.stockActual ?? 0} u.</>
}

/* -------------------------------------------------------------------------
   Ajuste de stock
   ------------------------------------------------------------------------- */
function AdjustStockModal({ product, branch, onClose, onSubmit }) {
  const [mode, setMode] = useState('add')
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')

  const quantity = Number.parseInt(qty, 10) || 0

  return (
    <Modal
      open
      title={`Stock de ${product?.nombre ?? ''}`}
      subtitle={branch?.nombre ?? ''}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={quantity <= 0}
            onClick={() => onSubmit(mode, quantity, note.trim())}
          >
            Guardar stock
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Operación" htmlFor="adjust-mode">
          <Select id="adjust-mode" value={mode} onChange={(event) => setMode(event.target.value)}>
            <option value="add">Sumar mercadería</option>
            <option value="set">Fijar stock total</option>
          </Select>
        </Field>

        <Field
          label={mode === 'add' ? 'Cantidad que llegó' : 'Nuevo stock total'}
          hint={
            mode === 'add'
              ? 'Se suma al stock actual.'
              : 'Reemplaza el stock actual de esta sucursal.'
          }
          htmlFor="adjust-qty"
        >
          <Input
            id="adjust-qty"
            inputMode="numeric"
            value={qty}
            onChange={(event) => setQty(event.target.value)}
            placeholder="0"
          />
        </Field>

        <Field label="Nota" hint="Opcional: queda registrada en auditoría." htmlFor="adjust-note">
          <Textarea
            id="adjust-note"
            rows={2}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Ej.: reposición del proveedor"
          />
        </Field>
      </div>
    </Modal>
  )
}

/* -------------------------------------------------------------------------
   Ajuste de precios por proveedor
   ------------------------------------------------------------------------- */
function PriceAdjustModal({ categories, onClose, onSubmit }) {
  const [idCategoria, setIdCategoria] = useState(categories[0]?.idCategoria ?? '')
  const [percent, setPercent] = useState('')
  const [direction, setDirection] = useState('up')

  const numeric = Number(String(percent).replace(',', '.')) || 0
  const categoria = categories.find((entry) => entry.idCategoria === idCategoria)

  return (
    <Modal
      open
      title="Ajuste por proveedor"
      subtitle="Subí o bajá el precio de todos los productos de una categoría."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={numeric <= 0 || !idCategoria}
            onClick={() => onSubmit(idCategoria, numeric, direction)}
          >
            Aplicar {direction === 'down' ? '−' : '+'}
            {numeric} %
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Proveedor / categoría" htmlFor="price-category">
          <Select
            id="price-category"
            value={idCategoria}
            onChange={(event) => setIdCategoria(event.target.value)}
          >
            {categories.map((entry) => (
              <option key={entry.idCategoria} value={entry.idCategoria}>
                {entry.nombre}
              </option>
            ))}
          </Select>
        </Field>

        <div className="form-row">
          <Field label="Dirección" htmlFor="price-direction">
            <Select
              id="price-direction"
              value={direction}
              onChange={(event) => setDirection(event.target.value)}
            >
              <option value="up">Subir precios</option>
              <option value="down">Bajar precios</option>
            </Select>
          </Field>
          <Field label="Porcentaje" htmlFor="price-percent">
            <Input
              id="price-percent"
              inputMode="decimal"
              value={percent}
              onChange={(event) => setPercent(event.target.value)}
              placeholder="0"
            />
          </Field>
        </div>

        <div className="banner banner--warn">
          <Icon name="alert" size={18} />
          <div>
            Se aplica a <b>todos</b> los productos activos de {categoria?.nombre ?? 'la categoría'}.
            Queda registrado en auditoría con tu usuario.
          </div>
        </div>
      </div>
    </Modal>
  )
}

/* -------------------------------------------------------------------------
   Carga masiva desde Excel o CSV
   ------------------------------------------------------------------------- */
const ISSUE_GROUPS = [
  ['sin-nombre', 'sin nombre', 'se omiten'],
  ['encabezado-repetido', 'encabezados repetidos', 'se saltean'],
  ['columnas-invertidas', 'con nombre y código invertidos', 'se acomodan'],
  ['codigo-invalido', 'con código inválido', 'se cargan sin código'],
  ['codigo-repetido', 'con código repetido', 'se queda una sola'],
  ['precio-igual-codigo', 'con precio igual al código', 'se cargan en $ 0'],
  ['precio-cero', 'sin precio', 'se cargan en $ 0'],
  ['precio-bajo', 'con precio menor a $ 100', 'puede estar en otra moneda'],
  ['stock-negativo', 'con stock negativo', 'se cargan en 0'],
]

function ImportModal({ branch, onClose, onImport }) {
  const inputRef = useRef(null)
  const [rows, setRows] = useState(null)
  const [issues, setIssues] = useState([])
  const [total, setTotal] = useState(0)
  const [hasStockColumn, setHasStockColumn] = useState(false)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [updateExisting, setUpdateExisting] = useState(true)
  const [parsing, setParsing] = useState(false)
  const [progress, setProgress] = useState(null)

  const importing = progress !== null

  async function startImport() {
    setProgress({ done: 0, total: rows.length })
    try {
      await onImport({
        rows,
        updateExisting,
        hasStockColumn,
        onProgress: (done, total) => setProgress({ done, total }),
      })
    } finally {
      // Si la importación fue bien, la pantalla de stock cierra el modal.
      setProgress(null)
    }
  }

  async function onFile(event) {
    const file = event.target.files?.[0]
    if (!file) return
    setFileName(file.name)
    setError('')
    setRows(null)
    setIssues([])
    setParsing(true)
    try {
      const parsed = await readProductSheet(file)
      if (!parsed.rows.length) throw new Error('El archivo no tiene filas de productos.')
      setRows(parsed.rows)
      setIssues(parsed.issues)
      setTotal(parsed.total)
      setHasStockColumn(parsed.hasStockColumn)
    } catch (cause) {
      setRows(null)
      setError(cause.message)
    } finally {
      setParsing(false)
    }
  }

  const withStock = rows?.filter((row) => row.stock > 0).length ?? 0

  const counts = useMemo(() => {
    const map = new Map()
    for (const issue of issues) {
      map.set(issue.tipo, (map.get(issue.tipo) ?? 0) + 1)
    }
    return map
  }, [issues])

  const detalles = useMemo(
    () => issues.filter((issue) => issue.tipo !== 'stock-negativo').slice(0, 6),
    [issues],
  )

  return (
    <Modal
      open
      title="Carga masiva de productos"
      subtitle="Se leen planillas de Excel (.xls o .xlsx) y archivos CSV."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={importing}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={!rows?.length || importing || parsing}
            onClick={startImport}
          >
            {importing
              ? `Importando ${progress.done} de ${progress.total}…`
              : `Importar ${rows?.length ?? 0} productos`}
          </Button>
        </>
      }
    >
      <div className="form">
        <div className="banner">
          <Icon name="file" size={18} />
          <div>
            Se reconocen las columnas <b>nombre</b> (obligatoria), <b>categoría</b>,{' '}
            <b>código de barras</b>, <b>unidad</b>, <b>costo</b>, <b>precio</b>,{' '}
            <b>stock mínimo</b> y <b>stock</b>. No importan mayúsculas, acentos ni el
            orden, y puede haber filas de título arriba. Los precios se toman en pesos.
          </div>
        </div>

        <Field
          label="Archivo Excel o CSV"
          hint="Formatos: .xlsx, .xls y .csv"
          htmlFor="import-file"
        >
          <input
            ref={inputRef}
            id="import-file"
            className="input"
            type="file"
            accept={ACCEPTED_FILES}
            onChange={onFile}
            disabled={importing}
            style={{ paddingTop: 10 }}
          />
        </Field>

        {parsing ? (
          <p className="field__hint" role="status">
            Leyendo el archivo…
          </p>
        ) : null}

        {fileName ? (
          <p className="field__hint">
            Archivo: <b>{fileName}</b>
            {rows ? ` · ${total} filas leídas, ${rows.length} productos para importar` : ''}
          </p>
        ) : null}

        {error ? (
          <p className="field__error" role="alert">
            {error}
          </p>
        ) : null}

        {importing ? (
          <div className="import-progress" role="status" aria-live="polite">
            <div className="import-progress__head">
              <b>Importando productos…</b>
              <span>
                {progress.done} de {progress.total}
              </span>
            </div>
            <div
              className="progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.done}
            >
              <div
                className="progress__bar"
                style={{
                  width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%`,
                }}
              />
            </div>
            <p className="field__hint">
              No cierres esta pantalla. Al terminar se intenta subir el inventario a Neon; si la
              API no está disponible, queda guardado en este dispositivo.
            </p>
          </div>
        ) : null}

        {rows?.length ? (
          <div className="setting-row">
            <div className="setting-row__text">
              <b>Actualizar los productos que ya existen</b>
              <small>
                Si el código de barras ya está cargado, se actualizan nombre, precio y
                costo, y el stock se fija con el de la planilla.
              </small>
            </div>
            <Switch
              checked={updateExisting}
              onChange={setUpdateExisting}
              disabled={importing}
              label="Actualizar los productos que ya existen"
            />
          </div>
        ) : null}

        {counts.size ? (
          <div className="banner banner--warn">
            <Icon name="alert" size={18} />
            <div>
              <b>La planilla necesita algunos ajustes automáticos:</b>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {ISSUE_GROUPS.filter(([tipo]) => counts.has(tipo)).map(([tipo, label, action]) => (
                  <li key={tipo}>
                    {counts.get(tipo)} {counts.get(tipo) === 1 ? 'fila' : 'filas'} {label} ({action})
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}

        {hasStockColumn && branch ? (
          <div className="banner banner--warn">
            <Icon name="alert" size={18} />
            <div>
              La planilla trae stock{withStock ? ` (${withStock} ${withStock === 1 ? 'fila' : 'filas'} con más de 0)` : ''} y se va a
              cargar en <b>{branch.nombre}</b>, la sucursal activa. La otra sucursal
              arranca en cero.
            </div>
          </div>
        ) : null}

        {detalles.length ? (
          <div className="banner">
            <Icon name="help" size={18} />
            <div>
              <b>Ejemplos para revisar:</b>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {detalles.map((issue) => (
                  <li key={`${issue.tipo}-${issue.fila}`}>
                    Fila {issue.fila}: {issue.nombre} — {issue.detalle}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}

        {rows?.length ? (
          <div className="table-wrap" style={{ maxHeight: 240, overflowY: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Nombre</th>
                  <th scope="col">Categoría</th>
                  <th scope="col" className="r">
                    Precio
                  </th>
                  <th scope="col" className="r">
                    Stock
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 8).map((row, index) => (
                  <tr key={`${row.codigoBarras ?? 'row'}-${index}`}>
                    <td>{row.nombre}</td>
                    <td className="muted">{row.categoria || '—'}</td>
                    <td className="r">{money(row.precioVentaCents)}</td>
                    <td className="r muted">{row.stock || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {rows && rows.length > 8 ? (
          <p className="field__hint">y {rows.length - 8} filas más…</p>
        ) : null}
      </div>
    </Modal>
  )
}
