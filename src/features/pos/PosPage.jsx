import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'

import Icon from '../../components/Icon.jsx'
import Button from '../../components/ui/Button.jsx'
import { Card } from '../../components/ui/Card.jsx'
import Badge from '../../components/ui/Badge.jsx'
import Stepper from '../../components/ui/Stepper.jsx'
import EmptyState from '../../components/ui/EmptyState.jsx'
import PaymentOverlay from '../../components/ui/PaymentOverlay.jsx'
import BarcodeScanner from '../../components/ui/BarcodeScanner.jsx'
import Modal from '../../components/ui/Modal.jsx'
import { Field, Input, Select, SearchInput } from '../../components/ui/Field.jsx'
import { SkeletonCard } from '../../components/ui/Skeleton.jsx'
import { db } from '../../lib/db.js'
import { money, parseMoneyToCents, uid } from '../../lib/format.js'
import { PAY_METHODS, paymentLabel } from '../../lib/constants.js'
import { createSale, recordLostSale } from '../../lib/actions.js'
import { useAuth } from '../../state/AuthContext.jsx'
import { useToast } from '../../state/ToastContext.jsx'

const MAX_TABS = 3

const newTab = () => ({
  key: uid(),
  cart: [],
  discount: { mode: 'none', value: 0 },
  payment: 'EFECTIVO',
  split: null,
})

function tabTotal(tab) {
  const subtotal = tab.cart.reduce(
    (acc, line) => acc + line.cantidad * line.precioUnitarioCents,
    0,
  )
  const adjustment =
    tab.discount.mode === 'none'
      ? 0
      : Math.round((subtotal * tab.discount.value) / 100) *
        (tab.discount.mode === 'recargo' ? 1 : -1)
  return Math.max(0, subtotal + adjustment)
}

export default function PosPage() {
  const { user, branchId } = useAuth()
  const { toast } = useToast()
  const navigate = useNavigate()

  const data = useLiveQuery(async () => {
    const [sucursales, productos, inventarios] = await Promise.all([
      db.sucursales.toArray(),
      db.productos.filter((product) => product.activo === 1).toArray(),
      db.inventarios.toArray(),
    ])
    return { sucursales, productos, inventarios }
  }, [])

  const [tabs, setTabs] = useState(() => [newTab()])
  const [activeIndex, setActiveIndex] = useState(0)
  const [search, setSearch] = useState('')
  const [scan, setScan] = useState('')
  const [overlay, setOverlay] = useState(null)
  const [scanOpen, setScanOpen] = useState(false)
  const [discountOpen, setDiscountOpen] = useState(false)
  const [splitOpen, setSplitOpen] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const scanRef = useRef(null)
  const activeTab = tabs[activeIndex] ?? tabs[0]

  // Arrays estables: si `data` todavía no llegó, no recreamos [] en cada render.
  const branches = useMemo(() => data?.sucursales ?? [], [data])
  const products = useMemo(() => data?.productos ?? [], [data])
  const inventory = useMemo(() => data?.inventarios ?? [], [data])

  const branch = useMemo(() => {
    if (branchId === 'all') return branches[0] ?? null
    return branches.find((entry) => entry.idSucursal === branchId) ?? branches[0] ?? null
  }, [branchId, branches])

  const productsById = useMemo(
    () => new Map(products.map((product) => [product.idProducto, product])),
    [products],
  )

  /** Stock de un producto en una sucursal (por defecto, la de esta caja). */
  const stockOf = useCallback(
    (idProducto, idSucursal = branch?.idSucursal) =>
      inventory.find((row) => row.idProducto === idProducto && row.idSucursal === idSucursal)
        ?.stockActual ?? 0,
    [inventory, branch?.idSucursal],
  )

  /** Guarda lo que no se pudo vender (no frena la venta si falla). */
  const registerLost = useCallback(
    (product, cantidad, disponible) => {
      if (!product || !branch || cantidad <= 0) return
      recordLostSale({ user, branchId: branch.idSucursal, product, cantidad, disponible }).catch(
        () => {},
      )
    },
    [user, branch],
  )

  const query = search.trim().toLowerCase()
  const visibleProducts = useMemo(() => {
    const list = products.filter(
      (product) =>
        !query ||
        product.nombre.toLowerCase().includes(query) ||
        (product.codigoBarras ?? '').includes(query),
    )
    return list.slice(0, 12)
  }, [products, query])

  const offending = activeTab.cart.filter(
    (line) => line.idProducto && line.cantidad > stockOf(line.idProducto),
  )

  const subtotal = activeTab.cart.reduce(
    (acc, line) => acc + line.cantidad * line.precioUnitarioCents,
    0,
  )
  const total = tabTotal(activeTab)

  // Foco automático en el escáner al entrar.
  useEffect(() => {
    scanRef.current?.focus()
  }, [])

  function patchTab(key, patch) {
    setTabs((current) =>
      current.map((tab) => (tab.key === key ? { ...tab, ...patch(tab) } : tab)),
    )
  }

  function setCart(nextCart) {
    patchTab(activeTab.key, () => ({ cart: nextCart }))
  }

  function addProduct(product) {
    if (!product || !branch) return
    if (product.precioVentaCents <= 0) {
      toast({
        kind: 'error',
        title: 'Sin precio',
        message: `"${product.nombre}" no tiene precio asignado. Cargalo en Inventario.`,
      })
      return
    }
    const available = stockOf(product.idProducto)
    if (available <= 0) {
      // Consulta cruzada: ¿hay en la otra sucursal?
      const elsewhere = branches
        .filter((entry) => entry.idSucursal !== branch.idSucursal)
        .map((entry) => ({ entry, qty: stockOf(product.idProducto, entry.idSucursal) }))
        .filter((item) => item.qty > 0)
      registerLost(product, 1, 0)
      toast({
        kind: 'warn',
        title: 'Sin stock',
        message: `"${product.nombre}" no tiene unidades en ${branch.nombre}.${
          elsewhere.length
            ? ` En ${elsewhere.map((item) => `${item.entry.nombre} hay ${item.qty} u.`).join(' · ')} Podés pedir un traslado.`
            : ' Tampoco hay en la otra sucursal.'
        } Quedó registrada como venta perdida.`,
      })
      return
    }

    const existing = activeTab.cart.find((line) => line.idProducto === product.idProducto)
    if (existing) {
      if (existing.cantidad >= available) {
        toast({
          kind: 'warn',
          title: 'Llegaste al stock disponible',
          message: `Hay ${available} u. en ${branch.nombre}.`,
        })
        return
      }
      setCart(
        activeTab.cart.map((line) =>
          line.key === existing.key ? { ...line, cantidad: line.cantidad + 1 } : line,
        ),
      )
      return
    }

    setCart([
      ...activeTab.cart,
      {
        key: uid(),
        idProducto: product.idProducto,
        nombreProducto: product.nombre,
        precioUnitarioCents: product.precioVentaCents,
        cantidad: 1,
      },
    ])
  }

  function setQty(lineKey, cantidad) {
    setCart(
      activeTab.cart.map((line) => (line.key === lineKey ? { ...line, cantidad } : line)),
    )
  }

  function removeLine(lineKey) {
    setCart(activeTab.cart.filter((line) => line.key !== lineKey))
  }

  function addByCode(rawCode) {
    const code = String(rawCode ?? '').trim()
    if (!code) return false
    const found = products.find((product) => product.codigoBarras === code)
    if (!found) {
      toast({
        kind: 'error',
        title: 'Código no encontrado',
        message: `No hay un producto con el código ${code}.`,
      })
      return false
    }
    addProduct(found)
    return true
  }

  function onScan(event) {
    event.preventDefault()
    const code = scan.trim()
    if (!code) return
    addByCode(code)
    setScan('')
    scanRef.current?.focus()
  }

  function addTab() {
    if (tabs.length >= MAX_TABS) return
    setTabs((current) => [...current, newTab()])
    setActiveIndex(tabs.length)
  }

  function closeTab(index) {
    if (tabs.length === 1) return
    setTabs((current) => current.filter((_, position) => position !== index))
    setActiveIndex((current) => Math.max(0, current - (index <= current ? 1 : 0)))
  }

  const resetActiveTab = useCallback(() => {
    if (tabs.length > 1) {
      setTabs((current) => current.filter((tab) => tab.key !== activeTab.key))
      setActiveIndex((current) => Math.max(0, current - 1))
    } else {
      setTabs([newTab()])
      setActiveIndex(0)
    }
  }, [tabs.length, activeTab.key])

  const handleCharge = useCallback(async () => {
    if (!activeTab.cart.length || busy) return
    if (!branch) return
    if (offending.length) {
      toast({
        kind: 'error',
        title: 'Falta stock',
        message: 'Resolvé la falta de stock antes de cobrar.',
      })
      return
    }
    if (total <= 0) {
      toast({ kind: 'error', title: 'Total inválido', message: 'El total tiene que ser mayor a cero.' })
      return
    }

    let payments
    if (activeTab.split) {
      if (activeTab.split.cash <= 0 || activeTab.split.cash >= total) {
        toast({
          kind: 'error',
          title: 'Pago dividido inválido',
          message: 'El efectivo debe ser mayor a 0 y menor al total.',
        })
        return
      }
      payments = [
        { metodo: 'EFECTIVO', montoCents: activeTab.split.cash },
        { metodo: activeTab.split.method, montoCents: total - activeTab.split.cash },
      ]
    } else {
      payments = [{ metodo: activeTab.payment, montoCents: total }]
    }

    const discountCents = subtotal - total

    setBusy(true)
    try {
      const result = await createSale({
        user,
        branchId: branch.idSucursal,
        lines: activeTab.cart.map((line) => ({
          idProducto: line.idProducto,
          nombreProducto: line.nombreProducto,
          cantidad: line.cantidad,
          precioUnitarioCents: line.precioUnitarioCents,
        })),
        payments,
        discountCents,
      })

      setOverlay({
        ...result.sale,
        items: result.items,
        payments: result.payments,
      })
      resetActiveTab()
      toast({
        kind: 'ok',
        title: `Venta ${result.sale.codigo} registrada`,
        message: `${money(result.sale.totalCents)} · ${paymentLabel(result.payments[0].metodo)}`,
      })
    } catch (error) {
      toast({ kind: 'error', title: 'No se pudo cobrar', message: error.message })
    } finally {
      setBusy(false)
    }
  }, [activeTab, branch, busy, offending.length, resetActiveTab, subtotal, total, toast, user])

  // Atajo F2 para cobrar.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'F2' && !overlay) {
        event.preventDefault()
        handleCharge()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleCharge, overlay])

  if (!data || !branch) {
    return (
      <div className="grid grid--pos">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    )
  }

  const otherBranch = branches.find((entry) => entry.idSucursal !== branch.idSucursal)
  const firstOffending = offending[0]
  const offendingProduct = firstOffending
    ? productsById.get(firstOffending.idProducto)
    : null

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Punto de venta</h1>
          <p className="page-head__sub">
            {branch.nombre} · {branch.direccion} · atiende {user?.fullName}
          </p>
        </div>
        <div className="page-head__actions">
          <Badge tone="ok" icon="check">
            Caja local
          </Badge>
          <Badge tone="neutral" icon="lock">
            Datos en el dispositivo
          </Badge>
        </div>
      </div>

      {branchId === 'all' ? (
        <div className="banner" style={{ marginBottom: 14 }}>
          <Icon name="store" size={18} />
          <div>
            <b>El punto de venta trabaja sobre una sucursal.</b> Se está usando{' '}
            {branch.nombre}. Podés cambiarla desde el selector de la barra superior.
          </div>
        </div>
      ) : null}

      <div className="grid grid--pos">
        <Card>
          <label className="field__label" htmlFor="scan-input">
            Escanear código de barras
          </label>
          <form className="scanrow" onSubmit={onScan} style={{ marginTop: 6 }}>
            <div className="scan-input">
              <button
                type="button"
                className="scan-input__button"
                aria-label="Escanear con la cámara"
                title="Escanear con la cámara"
                aria-pressed={scanOpen}
                onClick={() => setScanOpen((current) => !current)}
              >
                <Icon name="scan" size={20} />
              </button>
              <input
                id="scan-input"
                ref={scanRef}
                value={scan}
                onChange={(event) => setScan(event.target.value)}
                inputMode="numeric"
                autoComplete="off"
                placeholder="Escaneá o escribí el código y apretá Enter"
                aria-label="Código de barras"
              />
            </div>
            <Button variant="primary" type="submit" icon="plus">
              Agregar
            </Button>
          </form>

          {scanOpen ? (
            <div style={{ marginTop: 12 }}>
              <BarcodeScanner
                onClose={() => {
                  setScanOpen(false)
                  scanRef.current?.focus()
                }}
                onDetected={(code) => {
                  addByCode(code)
                  setScan('')
                }}
              />
            </div>
          ) : null}

          <div className="hints">
            <span>Probá con:</span>
            {products.slice(0, 3).map((product) => (
              <button
                key={product.idProducto}
                type="button"
                className="hint"
                onClick={() => addProduct(product)}
                title={product.nombre}
              >
                {product.codigoBarras}
              </button>
            ))}
          </div>

          <div style={{ marginTop: 16 }}>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="O buscá por nombre o código…"
              label="Buscar producto para vender"
            />
          </div>

          <div className="plist">
            {visibleProducts.length === 0 ? (
              <div style={{ gridColumn: '1 / -1' }}>
                <EmptyState
                  compact
                  title="No encontramos productos"
                  description="Probá con otro nombre o revisá que el producto esté cargado en Inventario."
                  suggestions={
                    search
                      ? [{ label: 'Limpiar búsqueda', onClick: () => setSearch('') }]
                      : []
                  }
                />
              </div>
            ) : (
              visibleProducts.map((product) => {
                const available = stockOf(product.idProducto)
                return (
                  <button
                    key={product.idProducto}
                    type="button"
                    className="ptile"
                    onClick={() => addProduct(product)}
                    aria-label={`Agregar ${product.nombre} al carrito`}
                  >
                    <span className="ptile__name">{product.nombre}</span>
                    <span className="ptile__meta">
                      <span className="ptile__price">
                        {product.precioVentaCents > 0
                          ? money(product.precioVentaCents)
                          : 'Sin precio'}
                      </span>
                      <span className="ptile__stock">
                        {available > 0 ? `${available} u.` : 'sin stock'}
                      </span>
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </Card>

        <Card>
          <div className="ptabs" role="tablist" aria-label="Ventas en paralelo">
            {tabs.map((tab, index) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                className="ptab"
                aria-selected={index === activeIndex}
                onClick={() => setActiveIndex(index)}
              >
                Venta {index + 1}
                {tab.cart.length ? ` · ${money(tabTotal(tab))}` : ''}
                {tabs.length > 1 ? (
                  <span
                    className="ptab__x"
                    role="button"
                    tabIndex={-1}
                    aria-label={`Cerrar venta ${index + 1}`}
                    onClick={(event) => {
                      event.stopPropagation()
                      closeTab(index)
                    }}
                  >
                    ×
                  </span>
                ) : null}
              </button>
            ))}
            {tabs.length < MAX_TABS ? (
              <button type="button" className="ptab" onClick={addTab}>
                <Icon name="plus" size={14} />
                Nueva venta
              </button>
            ) : null}
          </div>

          <div className="card__head" style={{ marginTop: 10 }}>
            <div className="card__heading">
              <h2 className="card__title">Venta actual</h2>
              <p className="card__sub">
                {branch.nombre} · atiende {user?.fullName}
              </p>
            </div>
          </div>

          {activeTab.cart.length === 0 ? (
            <EmptyState
              compact
              title="El carrito está vacío"
              description="Escaneá un código, tocá un producto o agregá un ítem manual."
              suggestions={[
                { label: 'Agregar ítem manual', onClick: () => setManualOpen(true) },
              ]}
            />
          ) : (
            <div className="cartlines">
              {activeTab.cart.map((line) => {
                const product = line.idProducto ? productsById.get(line.idProducto) : null
                const available = product ? stockOf(product.idProducto) : null
                const over = product ? line.cantidad > available : false
                const max = product ? Math.max(available, line.cantidad) : 999

                return (
                  <div
                    className={`cartline ${over ? 'cartline--warn' : ''}`.trim()}
                    key={line.key}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className="cartline__name">{line.nombreProducto}</div>
                      <div className="cartline__meta">
                        <span>{money(line.precioUnitarioCents)} c/u</span>
                        {product ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>stock aquí {available}</span>
                            {over ? (
                              <Badge tone="warn" icon="alert">
                                Falta stock
                              </Badge>
                            ) : null}
                          </>
                        ) : (
                          <span>· ítem manual, no descuenta stock</span>
                        )}
                      </div>
                    </div>

                    <Stepper
                      value={line.cantidad}
                      min={1}
                      max={max}
                      onChange={(cantidad) => setQty(line.key, cantidad)}
                      label={`Cantidad de ${line.nombreProducto}`}
                    />

                    <div className="cartline__price">
                      <b>{money(line.cantidad * line.precioUnitarioCents)}</b>
                      <button
                        type="button"
                        className="cartline__remove"
                        onClick={() => removeLine(line.key)}
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {offending.length && otherBranch ? (
            <div className="cross" role="alert">
              <div className="cross__head">
                <Icon name="alert" size={16} />
                Falta stock de “{offendingProduct?.nombre}”
              </div>
              <div>
                Pedís {firstOffending.cantidad} u. y en {branch.nombre} hay{' '}
                {stockOf(firstOffending.idProducto)}. Esto hay en cada sucursal:
              </div>
              <div className="cross__box">
                <span>
                  {branch.nombre} (acá)
                  <br />
                  <b>{stockOf(firstOffending.idProducto)} u.</b>
                </span>
                <span style={{ textAlign: 'right' }}>
                  {otherBranch.nombre}
                  <br />
                  <b>{stockOf(firstOffending.idProducto, otherBranch.idSucursal)} u.</b>
                </span>
              </div>
              <div className="row wrap">
                <Button
                  size="sm"
                  icon="swap"
                  onClick={() =>
                    navigate(
                      `/transferencias?nuevo=1&producto=${firstOffending.idProducto}&destino=${branch.idSucursal}`,
                    )
                  }
                >
                  Pedir traslado
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const available = stockOf(firstOffending.idProducto)
                    registerLost(
                      offendingProduct,
                      firstOffending.cantidad - available,
                      available,
                    )
                    setQty(firstOffending.key, Math.max(1, available))
                  }}
                >
                  Vender solo {stockOf(firstOffending.idProducto)} u.
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    registerLost(
                      offendingProduct,
                      firstOffending.cantidad,
                      stockOf(firstOffending.idProducto),
                    )
                    removeLine(firstOffending.key)
                  }}
                >
                  Quitar del carrito
                </Button>
              </div>
            </div>
          ) : null}

          <div className="row wrap" style={{ marginTop: 14 }}>
            <Button size="sm" variant="secondary" icon="plus" onClick={() => setManualOpen(true)}>
              Ítem manual
            </Button>
            <Button size="sm" variant="secondary" icon="edit" onClick={() => setDiscountOpen(true)}>
              Descuento o recargo
            </Button>
          </div>

          {activeTab.discount.mode !== 'none' && activeTab.discount.value ? (
            <div className="discbar">
              <span>
                {activeTab.discount.mode === 'recargo' ? 'Recargo' : 'Descuento'}{' '}
                {activeTab.discount.value} % sobre {money(subtotal)}
              </span>
              <b className={activeTab.discount.mode === 'recargo' ? 'pos' : 'neg'}>
                {activeTab.discount.mode === 'recargo' ? '+' : '−'}{' '}
                {money(Math.abs(subtotal - total))}
              </b>
            </div>
          ) : null}

          <div className="totalrow">
            <span>Total</span>
            <b>{money(total)}</b>
          </div>

          <p className="field__label" style={{ margin: '12px 0 6px' }}>
            Forma de pago
          </p>
          <div className="paygrid">
            {PAY_METHODS.map((method) => (
              <button
                key={method.value}
                type="button"
                aria-pressed={!activeTab.split && activeTab.payment === method.value}
                onClick={() =>
                  patchTab(activeTab.key, () => ({
                    payment: method.value,
                    split: null,
                  }))
                }
              >
                {method.label}
              </button>
            ))}
          </div>

          {activeTab.split ? (
            <div className="paychip" style={{ marginTop: 8 }}>
              <Icon name="cash" size={16} />
              <span>
                <b>Pago dividido:</b> {money(activeTab.split.cash)} en efectivo +{' '}
                {money(Math.max(0, total - activeTab.split.cash))} con{' '}
                {paymentLabel(activeTab.split.method)}
              </span>
              <span className="spacer" />
              <button
                type="button"
                className="link-button"
                onClick={() => patchTab(activeTab.key, () => ({ split: null }))}
              >
                Quitar
              </button>
            </div>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              style={{ marginTop: 8 }}
              onClick={() => setSplitOpen(true)}
            >
              Pago dividido (efectivo + digital)
            </Button>
          )}

          <div className="row" style={{ marginTop: 16 }}>
            <Button
              variant="secondary"
              disabled={!activeTab.cart.length}
              onClick={() => {
                resetActiveTab()
                toast({ kind: 'info', title: 'Venta cancelada', message: 'No se registró nada.' })
              }}
            >
              Cancelar venta
            </Button>
            <span className="spacer" />
            <Button
              variant="primary"
              size="lg"
              icon="cash"
              disabled={!activeTab.cart.length || offending.length > 0 || busy}
              onClick={handleCharge}
            >
              {busy ? 'Cobrando…' : `Cobrar ${activeTab.cart.length ? money(total) : ''}`}
            </Button>
          </div>

          <p className="field__hint" style={{ marginTop: 8 }}>
            Atajo <span className="kbd">F2</span> para cobrar. Las ventas se guardan
            sin conexión y se sincronizan después.
          </p>
        </Card>
      </div>

      {/* ---- Descuento o recargo ---- */}
      {discountOpen ? (
        <DiscountModal
          initial={activeTab.discount}
          subtotal={subtotal}
          onClose={() => setDiscountOpen(false)}
          onApply={(discount) => {
            patchTab(activeTab.key, () => ({ discount }))
            setDiscountOpen(false)
          }}
        />
      ) : null}

      {/* ---- Pago dividido ---- */}
      {splitOpen ? (
        <SplitModal
          total={total}
          onClose={() => setSplitOpen(false)}
          onApply={(split) => {
            patchTab(activeTab.key, () => ({ split }))
            setSplitOpen(false)
          }}
        />
      ) : null}

      {/* ---- Ítem manual ---- */}
      {manualOpen ? (
        <ManualModal
          onClose={() => setManualOpen(false)}
          onApply={(item) => {
            setCart([
              ...activeTab.cart,
              {
                key: uid(),
                idProducto: null,
                nombreProducto: item.nombre,
                precioUnitarioCents: item.precioCents,
                cantidad: item.cantidad,
              },
            ])
            setManualOpen(false)
          }}
        />
      ) : null}

      {overlay ? (
        <PaymentOverlay key={overlay.idVenta} open sale={overlay} onClose={() => setOverlay(null)} />
      ) : null}
    </>
  )
}

/* -------------------------------------------------------------------------
   Modales auxiliares
   ------------------------------------------------------------------------- */

function DiscountModal({ initial, subtotal, onClose, onApply }) {
  const [mode, setMode] = useState(initial.mode)
  const [value, setValue] = useState(initial.value ? String(initial.value) : '')

  const numeric = Number(String(value).replace(',', '.')) || 0
  const delta = Math.round((subtotal * numeric) / 100)

  return (
    <Modal
      open
      title="Descuento o recargo"
      subtitle="Se aplica solo a esta venta."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            onClick={() =>
              onApply(
                mode === 'none'
                  ? { mode: 'none', value: 0 }
                  : { mode, value: Math.max(0, numeric) },
              )
            }
          >
            Aplicar
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Tipo de ajuste" htmlFor="discount-mode">
          <Select
            id="discount-mode"
            value={mode}
            onChange={(event) => setMode(event.target.value)}
          >
            <option value="none">Sin ajuste</option>
            <option value="descuento">Descuento</option>
            <option value="recargo">Recargo</option>
          </Select>
        </Field>

        {mode !== 'none' ? (
          <>
            <Field label="Porcentaje" hint="Se calcula sobre el subtotal del carrito." htmlFor="discount-value">
              <Input
                id="discount-value"
                inputMode="decimal"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder="0"
              />
            </Field>
            <div className="discbar">
              <span>
                {mode === 'recargo' ? 'Recargo' : 'Descuento'} del {numeric} % sobre{' '}
                {money(subtotal)}
              </span>
              <b className={mode === 'recargo' ? 'pos' : 'neg'}>
                {mode === 'recargo' ? '+' : '−'} {money(delta)}
              </b>
            </div>
          </>
        ) : (
          <p className="muted" style={{ fontSize: 13 }}>
            El total se cobra sin ajustes.
          </p>
        )}
      </div>
    </Modal>
  )
}

function SplitModal({ total, onClose, onApply }) {
  const [cash, setCash] = useState('')
  const [method, setMethod] = useState('DEBITO')

  const cashCents = parseMoneyToCents(cash)
  const rest = Math.max(0, total - cashCents)
  const valid = cashCents > 0 && cashCents < total

  return (
    <Modal
      open
      title="Pago dividido"
      subtitle={`Total a cobrar: ${money(total)}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={!valid}
            onClick={() => onApply({ cash: cashCents, method })}
          >
            Aplicar
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Parte en efectivo" hint="Tiene que ser mayor a 0 y menor al total." htmlFor="split-cash">
          <Input
            id="split-cash"
            inputMode="decimal"
            value={cash}
            onChange={(event) => setCash(event.target.value)}
            placeholder="0,00"
          />
        </Field>

        <Field label="Resto con" htmlFor="split-method">
          <Select
            id="split-method"
            value={method}
            onChange={(event) => setMethod(event.target.value)}
          >
            {PAY_METHODS.filter((entry) => entry.value !== 'EFECTIVO').map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </Select>
        </Field>

        <div className="discbar">
          <span>Resto con {paymentLabel(method)}</span>
          <b>{money(rest)}</b>
        </div>
      </div>
    </Modal>
  )
}

function ManualModal({ onClose, onApply }) {
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [qty, setQty] = useState('1')

  const priceCents = parseMoneyToCents(price)
  const cantidad = Math.max(1, Number.parseInt(qty, 10) || 1)
  const valid = name.trim().length > 1 && priceCents > 0

  return (
    <Modal
      open
      title="Ítem manual"
      subtitle="Para algo que no está cargado en Inventario. No descuenta stock."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={!valid}
            onClick={() =>
              onApply({ nombre: name.trim(), precioCents: priceCents, cantidad })
            }
          >
            Agregar al carrito
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Nombre" htmlFor="manual-name">
          <Input
            id="manual-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ej.: Picada especial"
          />
        </Field>
        <div className="form-row">
          <Field label="Precio" htmlFor="manual-price">
            <Input
              id="manual-price"
              inputMode="decimal"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              placeholder="0,00"
            />
          </Field>
          <Field label="Cantidad" htmlFor="manual-qty">
            <Input
              id="manual-qty"
              inputMode="numeric"
              value={qty}
              onChange={(event) => setQty(event.target.value)}
            />
          </Field>
        </div>
      </div>
    </Modal>
  )
}
