import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'

import PageHeader from '../../components/PageHeader.jsx'
import Icon from '../../components/Icon.jsx'
import Button from '../../components/ui/Button.jsx'
import { Card } from '../../components/ui/Card.jsx'
import { SaleBadge } from '../../components/ui/Badge.jsx'
import Kpi from '../../components/ui/Kpi.jsx'
import EmptyState from '../../components/ui/EmptyState.jsx'
import Modal from '../../components/ui/Modal.jsx'
import { Select, SearchInput } from '../../components/ui/Field.jsx'
import { SkeletonCard } from '../../components/ui/Skeleton.jsx'
import { db } from '../../lib/db.js'
import { money, moneyShort, fmtDateTime, fmtDate } from '../../lib/format.js'
import { PAY_METHODS, paymentLabel, can } from '../../lib/constants.js'
import { cancelSale } from '../../lib/actions.js'
import { exportSalesCsv } from '../../lib/backup.js'
import { useAuth } from '../../state/AuthContext.jsx'
import { useToast } from '../../state/ToastContext.jsx'
import { useConfirm } from '../../state/ConfirmContext.jsx'

const DAY = 86_400_000

const RANGES = [
  { value: 'hoy', label: 'Hoy' },
  { value: '7d', label: 'Últimos 7 días' },
  { value: '30d', label: 'Últimos 30 días' },
  { value: 'todo', label: 'Todo el historial' },
]

function startOfToday() {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

function rangeStart(range) {
  const start = startOfToday()
  if (range === 'hoy') return start
  if (range === '7d') return start - 6 * DAY
  if (range === '30d') return start - 29 * DAY
  return 0
}

export default function HistoryPage() {
  const { user, branchId } = useAuth()
  const { toast } = useToast()
  const confirm = useConfirm()

  const data = useLiveQuery(async () => {
    const [sucursales, ventas, detalles, pagos, usuarios] = await Promise.all([
      db.sucursales.toArray(),
      db.ventas.toArray(),
      db.detalleVentas.toArray(),
      db.pagosVenta.toArray(),
      db.usuarios.toArray(),
    ])
    return { sucursales, ventas, detalles, pagos, usuarios }
  }, [])

  const [range, setRange] = useState('hoy')
  const [branch, setBranch] = useState(branchId ?? 'all')
  const [status, setStatus] = useState('all')
  const [method, setMethod] = useState('all')
  const [search, setSearch] = useState('')
  const [visibleCount, setVisibleCount] = useState(50)
  const [selectedId, setSelectedId] = useState(null)

  const view = useMemo(() => {
    if (!data) return null

    const branchesById = new Map(data.sucursales.map((entry) => [entry.idSucursal, entry]))
    const usersById = new Map(data.usuarios.map((entry) => [entry.idUsuario, entry]))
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

    const from = rangeStart(range)
    const query = search.trim().toLowerCase()

    const sales = data.ventas
      .filter((sale) => {
        if (sale.fechaVenta < from) return false
        if (branch !== 'all' && sale.idSucursal !== branch) return false
        if (status !== 'all' && sale.estado !== status) return false
        if (method !== 'all') {
          const rows = paymentsBySale.get(sale.idVenta) ?? []
          if (!rows.some((payment) => payment.metodo === method)) return false
        }
        if (query) {
          const nombreUsuario = usersById.get(sale.idUsuario)?.nombre ?? ''
          const haystack = `${sale.codigo} ${nombreUsuario}`.toLowerCase()
          const matchesItems = (itemsBySale.get(sale.idVenta) ?? []).some((item) =>
            (item.nombreProducto ?? '').toLowerCase().includes(query),
          )
          if (!haystack.includes(query) && !matchesItems) return false
        }
        return true
      })
      .sort((a, b) => b.fechaVenta - a.fechaVenta)
      .map((sale) => ({
        ...sale,
        branch: branchesById.get(sale.idSucursal),
        nombreUsuario: usersById.get(sale.idUsuario)?.nombre ?? 'Usuario',
        items: itemsBySale.get(sale.idVenta) ?? [],
        payments: paymentsBySale.get(sale.idVenta) ?? [],
      }))

    const completed = sales.filter((sale) => sale.estado === 'COMPLETADA')
    const total = completed.reduce((acc, sale) => acc + sale.totalCents, 0)
    const cash = completed.reduce(
      (acc, sale) =>
        acc +
        sale.payments
          .filter((payment) => payment.metodo === 'EFECTIVO')
          .reduce((sum, payment) => sum + payment.montoCents, 0),
      0,
    )
    const cancelled = sales.length - completed.length
    const average = completed.length ? Math.round(total / completed.length) : 0

    return { sales, total, cash, average, cancelled, completed }
  }, [data, range, branch, status, method, search])

  const selected = view?.sales.find((sale) => sale.idVenta === selectedId) ?? null

  async function handleCancel(sale) {
    const ok = await confirm({
      title: `¿Cancelar la venta ${sale.codigo}?`,
      description: `Se devuelven ${sale.items.reduce(
        (acc, item) => acc + item.cantidad,
        0,
      )} unidades al stock de ${sale.branch?.nombre ?? 'la sucursal'} y el comprobante queda marcado como cancelado. La venta no se borra: sigue visible en el historial y en auditoría.`,
      confirmLabel: 'Cancelar venta',
      cancelLabel: 'Volver',
      tone: 'danger',
      requireText: sale.codigo,
    })
    if (!ok) return

    try {
      await cancelSale({
        user,
        saleId: sale.idVenta,
        reason: `Anulada por ${user.fullName} desde el historial`,
      })
      toast({
        kind: 'ok',
        title: `Venta ${sale.codigo} cancelada`,
        message: 'El stock volvió a la sucursal.',
      })
    } catch (error) {
      toast({ kind: 'error', title: 'No se pudo cancelar', message: error.message })
    }
  }

  if (!view) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Historial de ventas</h1>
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

  const shown = view.sales.slice(0, visibleCount)

  return (
    <>
      <PageHeader
        title="Historial de ventas"
        subtitle="Cada venta con su comprobante, su forma de pago y quién la atendió. Las ventas canceladas no se borran: quedan marcadas para poder auditar."
        actions={
          <Button
            icon="download"
            onClick={() => exportSalesCsv(view.sales)}
            disabled={!view.sales.length}
          >
            Exportar CSV
          </Button>
        }
      />

      <div className="grid grid--4" style={{ marginBottom: 16 }}>
        <Kpi
          label="Vendido en el período"
          value={moneyShort(view.total)}
          icon="cash"
          hint={`${view.completed.length} ${
            view.completed.length === 1 ? 'venta completada' : 'ventas completadas'
          }`}
          tone="pri"
        />
        <Kpi
          label="Ticket promedio"
          value={moneyShort(view.average)}
          icon="receipt"
          hint="Sobre las ventas completadas"
        />
        <Kpi
          label="Cobrado en efectivo"
          value={moneyShort(view.cash)}
          icon="cash"
          hint="Tiene que coincidir con el conteo de caja"
        />
        <Kpi
          label="Ventas canceladas"
          value={String(view.cancelled)}
          icon="x"
          tone={view.cancelled ? 'crit' : 'default'}
          hint="El stock se devuelve al cancelar"
        />
      </div>

      <div className="toolbar">
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value)
            setVisibleCount(50)
          }}
          placeholder="Buscar por N.º de venta, persona o producto…"
          label="Buscar venta"
        />

        <Select
          aria-label="Rango de fechas"
          value={range}
          onChange={(event) => {
            setRange(event.target.value)
            setVisibleCount(50)
          }}
          style={{ width: 'auto' }}
        >
          {RANGES.map((entry) => (
            <option key={entry.value} value={entry.value}>
              {entry.label}
            </option>
          ))}
        </Select>

        {user?.role === 'dueno' ? (
          <Select
            aria-label="Filtrar por sucursal"
            value={branch}
            onChange={(event) => {
              setBranch(event.target.value)
              setVisibleCount(50)
            }}
            style={{ width: 'auto' }}
          >
            <option value="all">Todas las sucursales</option>
            {(data?.sucursales ?? []).map((entry) => (
              <option key={entry.idSucursal} value={entry.idSucursal}>
                {entry.nombre}
              </option>
            ))}
          </Select>
        ) : null}

        <Select
          aria-label="Filtrar por estado"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          style={{ width: 'auto' }}
        >
          <option value="all">Todos los estados</option>
          <option value="COMPLETADA">Completadas</option>
          <option value="CANCELADA">Canceladas</option>
        </Select>

        <Select
          aria-label="Filtrar por forma de pago"
          value={method}
          onChange={(event) => setMethod(event.target.value)}
          style={{ width: 'auto' }}
        >
          <option value="all">Todas las formas de pago</option>
          {PAY_METHODS.map((entry) => (
            <option key={entry.value} value={entry.value}>
              {entry.label}
            </option>
          ))}
        </Select>
      </div>

      {view.sales.length === 0 ? (
        <Card>
          <EmptyState
            title="Sin ventas con esos filtros"
            description="Probá con otro rango de fechas, otra sucursal o limpiá la búsqueda."
            suggestions={[
              {
                label: 'Ver todo el historial',
                onClick: () => {
                  setRange('todo')
                  setBranch('all')
                  setStatus('all')
                  setMethod('all')
                  setSearch('')
                },
              },
            ]}
          />
        </Card>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 760 }}>
              <caption className="sr-only">
                Ventas del período con sucursal, persona, forma de pago, total y estado
              </caption>
              <thead>
                <tr>
                  <th scope="col">N.º</th>
                  <th scope="col">Fecha y hora</th>
                  <th scope="col">Sucursal</th>
                  <th scope="col">Atendió</th>
                  <th scope="col">Pago</th>
                  <th scope="col" className="r">
                    Total
                  </th>
                  <th scope="col" className="c">
                    Estado
                  </th>
                  <th scope="col">
                    <span className="sr-only">Comprobante</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((sale) => (
                  <tr
                    key={sale.idVenta}
                    className="is-clickable"
                    tabIndex={0}
                    onClick={() => setSelectedId(sale.idVenta)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        setSelectedId(sale.idVenta)
                      }
                    }}
                  >
                    <td>
                      <span className="cell-title">{sale.codigo}</span>
                    </td>
                    <td>
                      {fmtDateTime(sale.fechaVenta)}
                      <div className="cell-sub">{fmtDate(sale.fechaVenta)}</div>
                    </td>
                    <td>{sale.branch?.nombreCorto ?? sale.branch?.nombre ?? '—'}</td>
                    <td>{sale.nombreUsuario}</td>
                    <td>
                      {sale.payments.map((payment) => paymentLabel(payment.metodo)).join(' + ') ||
                        '—'}
                    </td>
                    <td className="r">
                      <b>{money(sale.totalCents)}</b>
                    </td>
                    <td className="c">
                      <SaleBadge status={sale.estado} />
                    </td>
                    <td className="r muted" style={{ whiteSpace: 'nowrap' }}>
                      Ver comprobante
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {shown.length < view.sales.length ? (
            <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
              <Button
                variant="secondary"
                icon="chevronDown"
                onClick={() => setVisibleCount((current) => current + 50)}
              >
                Mostrar {Math.min(50, view.sales.length - shown.length)} ventas más
              </Button>
            </div>
          ) : null}

          <p className="muted" style={{ marginTop: 10, fontSize: 12 }}>
            Mostrando {shown.length} de {view.sales.length} ventas · los importes incluyen
            descuentos y recargos.
          </p>
        </>
      )}

      <TicketModal
        sale={selected}
        canCancel={can(user, 'sales.cancel')}
        onClose={() => setSelectedId(null)}
        onCancel={() => handleCancel(selected)}
      />
    </>
  )
}

/* -------------------------------------------------------------------------
   Comprobante
   ------------------------------------------------------------------------- */
function TicketModal({ sale, canCancel, onClose, onCancel }) {
  if (!sale) return null

  const totalUnits = sale.items.reduce((acc, item) => acc + item.cantidad, 0)
  const adjustment = sale.subtotalCents - sale.totalCents

  return (
    <Modal
      open
      title={`Venta ${sale.codigo}`}
      subtitle={`${fmtDateTime(sale.fechaVenta)} · ${sale.branch?.nombre ?? 'Sucursal'}`}
      onClose={onClose}
      footer={
        <>
          {canCancel && sale.estado === 'COMPLETADA' ? (
            <Button variant="danger" icon="x" onClick={onCancel}>
              Cancelar venta
            </Button>
          ) : null}
          <span style={{ flex: 1 }} />
          <Button variant="secondary" icon="print" onClick={() => window.print()}>
            Imprimir
          </Button>
          <Button variant="primary" onClick={onClose}>
            Cerrar
          </Button>
        </>
      }
    >
      <div className="ticket print-area">
        <h3>Che Salame · {sale.branch?.nombre ?? 'Sucursal'}</h3>
        <p className="ticket__center">{sale.branch?.direccion ?? 'Córdoba, Argentina'}</p>

        <hr />

        <div className="ticket__row">
          <span>Comprobante</span>
          <b>{sale.codigo}</b>
        </div>
        <div className="ticket__row">
          <span>Fecha</span>
          <span>{fmtDateTime(sale.fechaVenta)}</span>
        </div>
        <div className="ticket__row">
          <span>Atendió</span>
          <span>{sale.nombreUsuario}</span>
        </div>

        <hr />

        {sale.items.map((item) => (
          <div className="ticket__row" key={item.idDetalle}>
            <span>
              {item.cantidad} × {item.nombreProducto ?? 'Producto'}
              <br />
              <small className="muted">{money(item.precioUnitarioCents)} c/u</small>
            </span>
            <b>{money(item.cantidad * item.precioUnitarioCents)}</b>
          </div>
        ))}

        <hr />

        {adjustment !== 0 ? (
          <>
            <div className="ticket__row">
              <span>Subtotal</span>
              <span>{money(sale.subtotalCents)}</span>
            </div>
            <div className="ticket__row">
              <span>{adjustment > 0 ? 'Descuento' : 'Recargo'}</span>
              <span>{money(Math.abs(adjustment))}</span>
            </div>
          </>
        ) : null}

        <div className="ticket__row ticket__total">
          <span>TOTAL</span>
          <span>{money(sale.totalCents)}</span>
        </div>

        {sale.payments.length > 1
          ? sale.payments.map((payment) => (
              <div className="ticket__row" key={payment.idPago}>
                <span className="muted">{paymentLabel(payment.metodo)}</span>
                <span>{money(payment.montoCents)}</span>
              </div>
            ))
          : null}

        <p className="ticket__center" style={{ marginTop: 10 }}>
          <SaleBadge status={sale.estado} />
        </p>

        <p className="ticket__foot">
          {totalUnits} {totalUnits === 1 ? 'artículo' : 'artículos'} · Comprobante interno,
          no válido como factura.
        </p>
      </div>

      {sale.estado === 'CANCELADA' ? (
        <div className="banner banner--crit" style={{ marginTop: 14 }}>
          <Icon name="alert" size={18} />
          <div>
            <b>Esta venta está cancelada.</b> El stock de cada artículo volvió a la
            sucursal. Si necesitás registrar la operación de nuevo, hacela desde el punto
            de venta.
          </div>
        </div>
      ) : null}
    </Modal>
  )
}
