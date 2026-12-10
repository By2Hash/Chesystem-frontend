import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'

import PageHeader from '../../components/PageHeader.jsx'
import Icon from '../../components/Icon.jsx'
import Button from '../../components/ui/Button.jsx'
import { Card, CardHead } from '../../components/ui/Card.jsx'
import Badge, { StockBadge } from '../../components/ui/Badge.jsx'
import Kpi from '../../components/ui/Kpi.jsx'
import EmptyState from '../../components/ui/EmptyState.jsx'
import { SkeletonCard } from '../../components/ui/Skeleton.jsx'
import { db, stockStatus } from '../../lib/db.js'
import { money, moneyShort, fmtDateTime } from '../../lib/format.js'
import { exportSalesCsv } from '../../lib/backup.js'
import { useAuth } from '../../state/AuthContext.jsx'
import ReportsCard from './ReportsCard.jsx'

function startOfToday() {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

const SLOTS = ['08–10', '10–12', '12–14', '14–16', '16–18', '18–20']

const slotOf = (hour) => Math.min(5, Math.max(0, Math.floor((hour - 8) / 2)))

function greetingDate() {
  const text = new Intl.DateTimeFormat('es-AR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date())
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Resumen de caja en efectivo de una sucursal. */
function CashSummary({ branch, session, movements, cashSales, cashCount }) {
  if (!session) {
    return (
      <Card>
        <CardHead title={`Caja · ${branch.nombre}`} subtitle="Todavía no se abrió hoy" />
        <p className="muted" style={{ fontSize: 13 }}>
          Abrí la caja desde la pantalla Caja para empezar a contar el efectivo.
        </p>
      </Card>
    )
  }

  const ingresos = movements
    .filter((movement) => movement.tipo === 'INGRESO')
    .reduce((acc, movement) => acc + movement.montoCents, 0)
  const egresos = movements
    .filter((movement) => movement.tipo === 'EGRESO')
    .reduce((acc, movement) => acc + movement.montoCents, 0)

  const expected = session.montoAperturaCents + cashSales + ingresos - egresos
  const abierta = session.estado === 'ABIERTA'

  return (
    <Card>
      <CardHead
        title={`Caja · ${branch.nombre}`}
        subtitle={
          abierta
            ? `Abierta a las ${new Date(session.fechaApertura).toLocaleTimeString('es-AR', {
                hour: '2-digit',
                minute: '2-digit',
              })}`
            : 'Cerrada'
        }
        actions={
          <Badge tone={abierta ? 'ok' : 'neutral'} icon={abierta ? 'check' : 'lock'}>
            {abierta ? 'Abierta' : 'Cerrada'}
          </Badge>
        }
      />

      <div className="cash-grid">
        <div className="cash-box cash-box--hi">
          <span className="cash-box__label">Efectivo esperado</span>
          <b>{money(expected)}</b>
          <small>Contá los billetes</small>
        </div>
        <div className="cash-box">
          <span className="cash-box__label">Ventas en efectivo</span>
          <b>{money(cashSales)}</b>
          <small>
            {cashCount} {cashCount === 1 ? 'venta' : 'ventas'}
          </small>
        </div>
        <div className="cash-box">
          <span className="cash-box__label">Ingresos − egresos</span>
          <b>{money(ingresos - egresos)}</b>
          <small>
            {money(ingresos)} / {money(egresos)}
          </small>
        </div>
      </div>
    </Card>
  )
}

/** Gráfico de barras por franja horaria (SVG accesible). */
function SlotChart({ data, branches }) {
  const W = 560
  const H = 220
  const padBottom = 26
  const padTop = 10
  const chartHeight = H - padBottom - padTop
  const groupWidth = W / SLOTS.length
  const barWidth = branches.length === 1 ? 30 : 20
  const max = Math.max(1, ...data.flat())

  const summary = SLOTS.map(
    (label, index) =>
      `${label} h: ${data[index]
        .map((value, branchIndex) => `${branches[branchIndex].nombreCorto ?? branches[branchIndex].nombre} ${money(value)}`)
        .join(', ')}`,
  ).join('. ')

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Ventas por franja horaria. ${summary}`}>
      {[0, 1, 2, 3, 4].map((line) => {
        const y = padTop + chartHeight - (chartHeight * line) / 4
        return (
          <line
            key={line}
            className="grid-line"
            x1="0"
            x2={W}
            y1={y}
            y2={y}
            strokeDasharray={line ? '3 4' : '0'}
          />
        )
      })}

      {data.map((values, groupIndex) => {
        const centerX = groupWidth * groupIndex + groupWidth / 2
        const startX =
          centerX - (barWidth * branches.length + 4 * (branches.length - 1)) / 2

        return (
          <g key={SLOTS[groupIndex]}>
            {values.map((value, branchIndex) => {
              const height = Math.max(value ? 3 : 0, (chartHeight * value) / max)
              const x = startX + branchIndex * (barWidth + 4)
              return (
                <rect
                  key={branches[branchIndex].idSucursal}
                  x={x}
                  y={padTop + chartHeight - height}
                  width={barWidth}
                  height={height}
                  rx="2.5"
                  fill={branchIndex === 0 ? 'var(--pri)' : 'var(--s2)'}
                />
              )
            })}
            <text x={centerX} y={H - 8} textAnchor="middle">
              {SLOTS[groupIndex]}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export default function DashboardPage() {
  const { branchId } = useAuth()
  const navigate = useNavigate()

  const data = useLiveQuery(async () => {
    const [sucursales, productos, ventas, detalles, pagos, inventarios, transferencias, sesiones, movimientos] =
      await Promise.all([
        db.sucursales.toArray(),
        db.productos.toArray(),
        db.ventas.toArray(),
        db.detalleVentas.toArray(),
        db.pagosVenta.toArray(),
        db.inventarios.toArray(),
        db.transferencias.toArray(),
        db.cajaSesiones.toArray(),
        db.cajaMovimientos.toArray(),
      ])
    return { sucursales, productos, ventas, detalles, pagos, inventarios, transferencias, sesiones, movimientos }
  }, [])

  const view = useMemo(() => {
    if (!data) return null

    const start = startOfToday()
    const branchFilter = branchId === 'all' ? null : branchId
    const branches = data.sucursales.filter(
      (branch) => !branchFilter || branch.idSucursal === branchFilter,
    )

    const productById = new Map(data.productos.map((product) => [product.idProducto, product]))
    const itemsBySale = new Map()
    for (const item of data.detalles) {
      if (!itemsBySale.has(item.idVenta)) itemsBySale.set(item.idVenta, [])
      itemsBySale.get(item.idVenta).push(item)
    }
    const paymentsBySale = new Map()
    for (const payment of data.pagos) {
      if (!paymentsBySale.has(payment.idVenta)) paymentsBySale.set(payment.idVenta, [])
      paymentsBySale.get(payment.idVenta).push(payment)
    }

    const sales = data.ventas.filter(
      (sale) =>
        sale.estado === 'COMPLETADA' &&
        sale.fechaVenta >= start &&
        (!branchFilter || sale.idSucursal === branchFilter),
    )

    const total = sales.reduce((acc, sale) => acc + sale.totalCents, 0)
    const average = sales.length ? Math.round(total / sales.length) : 0

    const margin = sales.reduce((acc, sale) => {
      const items = itemsBySale.get(sale.idVenta) ?? []
      return (
        acc +
        items.reduce((sum, item) => {
          const product = item.idProducto ? productById.get(item.idProducto) : null
          return sum + item.cantidad * (item.precioUnitarioCents - (product?.costoCents ?? 0))
        }, 0)
      )
    }, 0)

    const byBranch = branches.map((branch) => ({
      branch,
      total: sales
        .filter((sale) => sale.idSucursal === branch.idSucursal)
        .reduce((acc, sale) => acc + sale.totalCents, 0),
    }))

    const openTransfers = data.transferencias.filter(
      (transfer) =>
        (transfer.estado === 'PENDIENTE' || transfer.estado === 'EN_TRANSITO') &&
        (!branchFilter ||
          (transfer.estado === 'PENDIENTE'
            ? transfer.idSucursalOrigen === branchFilter
            : transfer.idSucursalDestino === branchFilter)),
    ).length

    // Alertas de stock por sucursal (el mínimo es de cada inventario).
    // Se indexa el inventario una sola vez: con miles de productos, buscar con
    // `.find` dentro del doble bucle congelaba el panel.
    const inventoryByKey = new Map(
      data.inventarios.map((entry) => [
        `${entry.idSucursal}:${entry.idProducto}`,
        entry,
      ]),
    )
    const alerts = []
    for (const branch of branches) {
      for (const product of data.productos) {
        if (product.activo !== 1) continue
        const row = inventoryByKey.get(`${branch.idSucursal}:${product.idProducto}`)
        // Sin fila de inventario, el producto no se lleva en esa sucursal.
        // Sin mínimo (> 0) tampoco hay umbral contra el cual alertar: el panel
        // muestra solo artículos por debajo de un mínimo definido.
        if (!row || Number(row.stockMinimo) <= 0) continue
        const qty = Number(row.stockActual) || 0
        const min = Number(row.stockMinimo) || 0
        const status = stockStatus(qty, min)
        if (status !== 'ok') alerts.push({ product, branch, qty, min, status })
      }
    }
    alerts.sort(
      (a, b) =>
        (a.status === 'crit' ? 0 : 1) - (b.status === 'crit' ? 0 : 1) || a.qty - b.qty,
    )
    const critical = alerts.filter((alert) => alert.status === 'crit').length

    // Más vendidos hoy.
    const qtyByProduct = new Map()
    for (const sale of sales) {
      for (const item of itemsBySale.get(sale.idVenta) ?? []) {
        if (!item.idProducto) continue
        qtyByProduct.set(
          item.idProducto,
          (qtyByProduct.get(item.idProducto) ?? 0) + item.cantidad,
        )
      }
    }
    const top = [...qtyByProduct.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([idProducto, qty]) => ({
        product: productById.get(idProducto),
        qty,
      }))
      .filter((entry) => entry.product)
    const topMax = top.length ? top[0].qty : 1

    // Ventas por franja.
    const chartData = SLOTS.map((_, slotIndex) =>
      branches.map((branch) =>
        sales
          .filter(
            (sale) =>
              sale.idSucursal === branch.idSucursal &&
              slotOf(new Date(sale.fechaVenta).getHours()) === slotIndex,
          )
          .reduce((acc, sale) => acc + sale.totalCents, 0),
      ),
    )

    // Resumen de caja por sucursal.
    const cash = branches.map((branch) => {
      const session = data.sesiones.find(
        (entry) => entry.idSucursal === branch.idSucursal && entry.estado === 'ABIERTA',
      )
      const movements = session
        ? data.movimientos.filter((movement) => movement.idSesion === session.idSesion)
        : []
      const branchSales = sales.filter(
        (sale) =>
          sale.idSucursal === branch.idSucursal &&
          (!session || sale.fechaVenta >= session.fechaApertura),
      )
      let cashSales = 0
      let cashCount = 0
      for (const sale of branchSales) {
        const cashPayments = (paymentsBySale.get(sale.idVenta) ?? []).filter(
          (payment) => payment.metodo === 'EFECTIVO',
        )
        if (cashPayments.length) {
          cashCount += 1
          cashSales += cashPayments.reduce((acc, payment) => acc + payment.montoCents, 0)
        }
      }
      return { branch, session, movements, cashSales, cashCount }
    })

    return {
      branches,
      sales,
      total,
      average,
      margin,
      byBranch,
      openTransfers,
      alerts,
      critical,
      top,
      topMax,
      chartData,
      cash,
    }
  }, [data, branchId])

  if (!view) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Panel de control</h1>
            <p className="page-head__sub">{greetingDate()}</p>
          </div>
        </div>
        <div className="grid grid--4">
          {[0, 1, 2, 3].map((key) => (
            <SkeletonCard key={key} />
          ))}
        </div>
      </>
    )
  }

  const branchLabel =
    branchId === 'all'
      ? 'Consolidado general'
      : `${view.branches[0]?.nombre ?? 'Sucursal'} · ${view.branches[0]?.nombreCorto ?? ''}`

  const branchHint =
    view.byBranch.length > 1
      ? view.byBranch
          .map((entry) => `${entry.branch.nombreCorto ?? entry.branch.nombre}: ${moneyShort(entry.total)}`)
          .join(' · ')
      : `${view.sales.length} operaciones`

  return (
    <>
      <PageHeader
        title="Panel de control"
        subtitle={`${greetingDate()} · ${branchLabel}`}
        actions={
          <Button
            icon="download"
            onClick={() => exportSalesCsv(view.sales)}
            disabled={!view.sales.length}
          >
            Exportar ventas del día
          </Button>
        }
      />

      <div className="grid grid--4">
        <Kpi
          label="Ventas del día"
          value={moneyShort(view.total)}
          icon="cash"
          hint={`Ticket promedio ${money(view.average)} · ${branchHint}`}
          tone="pri"
        />
        <Kpi
          label="Margen del día"
          value={moneyShort(view.margin)}
          icon="arrowUp"
          hint={
            view.total
              ? `${((view.margin / view.total) * 100).toFixed(1).replace('.', ',')} % sobre ventas`
              : 'Precio de venta menos costo'
          }
        />
        <Kpi
          label="Transferencias abiertas"
          value={String(view.openTransfers)}
          icon="swap"
          hint="Pendientes de despacho o en tránsito"
        />
        <Kpi
          label="Alertas de stock"
          value={String(view.alerts.length)}
          icon="alert"
          tone="crit"
          hint={
            view.critical
              ? `${view.critical} en estado crítico`
              : 'Artículos por debajo del mínimo'
          }
        />
      </div>

      <div className="grid grid--2" style={{ marginTop: 16 }}>
        {view.cash.map((entry) => (
          <CashSummary
            key={entry.branch.idSucursal}
            branch={entry.branch}
            session={entry.session}
            movements={entry.movements}
            cashSales={entry.cashSales}
            cashCount={entry.cashCount}
          />
        ))}
      </div>

      <div className="grid grid--main" style={{ marginTop: 16 }}>
        <Card>
          <CardHead
            title="Ventas por franja horaria"
            subtitle="Ingresos cada dos horas"
            actions={
              <div className="legend">
                {view.branches.map((branch, index) => (
                  <span key={branch.idSucursal}>
                    <i style={{ background: index === 0 ? 'var(--pri)' : 'var(--s2)' }} />
                    {branch.nombreCorto ?? branch.nombre}
                  </span>
                ))}
              </div>
            }
          />
          {view.sales.length ? (
            <SlotChart data={view.chartData} branches={view.branches} />
          ) : (
            <EmptyState
              compact
              title="Todavía no hay ventas hoy"
              description="En cuanto cobres la primera venta, el gráfico se llena solo."
            />
          )}
        </Card>

        <Card>
          <CardHead title="Más vendidos hoy" subtitle="Por unidades" />
          {view.top.length ? (
            <div className="rank">
              {view.top.map((entry) => (
                <div className="rank__row" key={entry.product.idProducto}>
                  <div className="rank__label">
                    <span>{entry.product.nombre}</span>
                    <b>{entry.qty} u.</b>
                  </div>
                  <div className="rank__track">
                    <div
                      className="rank__fill"
                      style={{ width: `${(entry.qty / view.topMax) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState compact title="Sin ventas todavía" description="Hoy no se registró ninguna venta." />
          )}
        </Card>
      </div>

      <Card style={{ marginTop: 16 }}>
        <CardHead
          title="Alertas de stock"
          subtitle="Artículos por debajo del mínimo definido"
          actions={<Badge tone="crit" icon="alert">{view.alerts.length} para revisar</Badge>}
        />

        {view.alerts.length === 0 ? (
          <EmptyState
            compact
            title="Todo en orden"
            description="No hay artículos por debajo del mínimo en este momento."
          />
        ) : (
          <div className="list">
            {view.alerts.slice(0, 6).map((alert) => {
              const other = view.branches.find(
                (branch) => branch.idSucursal !== alert.branch.idSucursal,
              )
              const otherQty = other
                ? data.inventarios.find(
                    (row) =>
                      row.idProducto === alert.product.idProducto &&
                      row.idSucursal === other.idSucursal,
                  )?.stockActual ?? 0
                : 0
              const canAsk = Boolean(other) && otherQty > 0

              return (
                <div
                  className="list__row"
                  key={`${alert.product.idProducto}-${alert.branch.idSucursal}`}
                >
                  <div style={{ minWidth: 0 }}>
                    <div className="list__title">{alert.product.nombre}</div>
                    <div className="list__sub">
                      {alert.branch.nombre} · hay {alert.qty} · mínimo {alert.min}
                      {other
                        ? ` · ${other.nombreCorto ?? other.nombre}: ${otherQty}`
                        : ''}
                    </div>
                  </div>
                  <div className="spacer" />
                  {canAsk ? (
                    <Button
                      size="sm"
                      icon="swap"
                      onClick={() =>
                        navigate(
                          `/transferencias?nuevo=1&producto=${alert.product.idProducto}&destino=${alert.branch.idSucursal}`,
                        )
                      }
                    >
                      Pedir traslado
                    </Button>
                  ) : (
                    <StockBadge status={alert.status} />
                  )}
                </div>
              )
            })}
          </div>
        )}
      </Card>

      <ReportsCard branchId={branchId} />

      <p className="muted" style={{ marginTop: 14, fontSize: 12 }}>
        <Icon name="clock" size={13} /> Datos sincronizados de todas las sucursales. Última venta:{' '}
        {view.sales.length
          ? fmtDateTime(Math.max(...view.sales.map((sale) => sale.fechaVenta)))
          : 'sin ventas hoy'}
        .
      </p>
    </>
  )
}
