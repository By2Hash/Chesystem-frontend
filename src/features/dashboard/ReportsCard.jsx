// ---------------------------------------------------------------------------
// Reportes por rango de fechas (solo el dueño).
//
// Se calculan en el SERVIDOR sobre todo el historial de las dos sucursales:
// el dispositivo solo guarda los últimos meses. Necesita conexión.
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useState } from 'react'

import Icon from '../../components/Icon.jsx'
import { Card, CardHead } from '../../components/ui/Card.jsx'
import EmptyState from '../../components/ui/EmptyState.jsx'
import { Select } from '../../components/ui/Field.jsx'
import { apiSalesReport } from '../../lib/api.js'
import { paymentLabel } from '../../lib/constants.js'
import { money, moneyShort } from '../../lib/format.js'
import { useSync } from '../../state/SyncContext.jsx'

const pad = (n) => String(n).padStart(2, '0')
const isoDay = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

const RANGES = [
  { value: '7', label: 'Últimos 7 días' },
  { value: '30', label: 'Últimos 30 días' },
  { value: '90', label: 'Últimos 90 días' },
  { value: 'month', label: 'Este mes' },
  { value: 'prev', label: 'Mes anterior' },
]

function rangeFor(value) {
  const today = new Date()
  if (value === 'month') {
    return { desde: isoDay(new Date(today.getFullYear(), today.getMonth(), 1)), hasta: isoDay(today) }
  }
  if (value === 'prev') {
    return {
      desde: isoDay(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
      hasta: isoDay(new Date(today.getFullYear(), today.getMonth(), 0)),
    }
  }
  const from = new Date(today)
  from.setDate(today.getDate() - (Number(value) - 1))
  return { desde: isoDay(from), hasta: isoDay(today) }
}

/** Todos los días del rango, con cero donde no hubo ventas. */
function fillDays(desde, hasta, rows) {
  const byDay = new Map(rows.map((row) => [row.dia, row]))
  const out = []
  const cursor = new Date(`${desde}T12:00:00`)
  const end = new Date(`${hasta}T12:00:00`)
  while (cursor <= end) {
    const dia = isoDay(cursor)
    out.push(byDay.get(dia) ?? { dia, ventas: 0, totalCents: 0 })
    cursor.setDate(cursor.getDate() + 1)
  }
  return out
}

const dayLabel = (dia) => {
  const [, m, d] = dia.split('-')
  return `${d}/${m}`
}

function DailyChart({ days }) {
  const [hover, setHover] = useState(null)
  const max = Math.max(1, ...days.map((day) => day.totalCents))
  const width = 640
  const height = 160
  const gap = 2
  const barWidth = Math.max(2, (width - gap * (days.length - 1)) / days.length)
  const active = hover === null ? null : days[hover]
  const labelEvery = Math.ceil(days.length / 8)

  return (
    <div className="report-chart">
      <div className="report-chart__tip" aria-live="polite">
        {active ? (
          <>
            <b>{dayLabel(active.dia)}</b> · {money(active.totalCents)} · {active.ventas}{' '}
            {active.ventas === 1 ? 'venta' : 'ventas'}
          </>
        ) : (
          <span className="muted">Pasá el mouse o tocá una barra para ver el detalle.</span>
        )}
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label="Total vendido por día"
        onMouseLeave={() => setHover(null)}
      >
        <line x1="0" x2={width} y1={height} y2={height} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {days.map((day, index) => {
          const x = index * (barWidth + gap)
          const h = day.totalCents ? Math.max(2, (day.totalCents / max) * (height - 8)) : 0
          return (
            <g key={day.dia}>
              {/* Zona de toque más grande que la barra. */}
              <rect
                x={x}
                y="0"
                width={barWidth + gap}
                height={height}
                fill="transparent"
                onMouseEnter={() => setHover(index)}
                onClick={() => setHover(index)}
              />
              {h ? (
                <rect
                  x={x}
                  y={height - h}
                  width={barWidth}
                  height={h}
                  rx={Math.min(3, barWidth / 2)}
                  fill="var(--pri)"
                  opacity={hover === null || hover === index ? 1 : 0.45}
                  pointerEvents="none"
                />
              ) : null}
            </g>
          )
        })}
      </svg>
      <div className="report-chart__axis" aria-hidden="true">
        {days.map((day, index) =>
          index % labelEvery === 0 ? (
            <span key={day.dia} style={{ left: `${((index + 0.5) / days.length) * 100}%` }}>
              {dayLabel(day.dia)}
            </span>
          ) : null,
        )}
      </div>
    </div>
  )
}

export default function ReportsCard({ branchId }) {
  const { online } = useSync()
  const [range, setRange] = useState('30')
  const [state, setState] = useState({ status: 'idle', data: null, error: '' })

  const { desde, hasta } = useMemo(() => rangeFor(range), [range])

  useEffect(() => {
    if (!online) return undefined
    let alive = true
    apiSalesReport({ desde, hasta, sucursal: branchId })
      .then((data) => alive && setState({ status: 'ok', data, error: '' }))
      .catch((error) => alive && setState({ status: 'error', data: null, error: error.message }))
    return () => {
      alive = false
    }
  }, [desde, hasta, branchId, online])

  const data = state.data
  const days = useMemo(() => (data ? fillDays(desde, hasta, data.porDia) : []), [data, desde, hasta])
  const total = data?.porSucursal.reduce((acc, row) => acc + row.totalCents, 0) ?? 0
  const count = data?.porSucursal.reduce((acc, row) => acc + row.ventas, 0) ?? 0
  const topMax = Math.max(1, ...(data?.topProductos ?? []).map((row) => row.totalCents))
  const payMax = Math.max(1, ...(data?.porMetodo ?? []).map((row) => row.totalCents))

  return (
    <Card style={{ marginTop: 16 }}>
      <CardHead
        title="Reportes"
        subtitle="Calculados en el servidor sobre todo el historial"
        actions={
          <Select aria-label="Rango del reporte" value={range} onChange={(event) => setRange(event.target.value)}>
            {RANGES.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </Select>
        }
      />

      {!online ? (
        <EmptyState compact title="Sin conexión" description="Los reportes se calculan en el servidor. Volvé a intentar con Internet." />
      ) : state.status === 'error' ? (
        <EmptyState compact title="No se pudo cargar el reporte" description={state.error} />
      ) : !data ? (
        <p className="muted" role="status">Calculando…</p>
      ) : (
        <>
          <div className="cash-grid">
            <div className="cash-box cash-box--hi">
              <span className="cash-box__label">Total vendido</span>
              <b>{moneyShort(total)}</b>
              <small>
                {count} {count === 1 ? 'venta' : 'ventas'} · ticket promedio {money(count ? Math.round(total / count) : 0)}
              </small>
            </div>
            {data.porSucursal.map((row) => (
              <div className="cash-box" key={row.idSucursal}>
                <span className="cash-box__label">{row.nombre}</span>
                <b>{moneyShort(row.totalCents)}</b>
                <small>
                  {total ? `${Math.round((row.totalCents / total) * 100)} % del total · ` : ''}
                  {row.ventas} {row.ventas === 1 ? 'venta' : 'ventas'}{row.canceladas ? ` · ${row.canceladas} anuladas` : ''}
                </small>
              </div>
            ))}
          </div>

          <p className="field__label" style={{ margin: '16px 0 6px' }}>Total vendido por día</p>
          <DailyChart days={days} />

          <div className="grid grid--2" style={{ marginTop: 16 }}>
            <div>
              <p className="field__label">Productos que más facturaron</p>
              {data.topProductos.length ? (
                <div className="rank">
                  {data.topProductos.slice(0, 8).map((row) => (
                    <div className="rank__row" key={row.idProducto ?? row.nombre}>
                      <div className="rank__label">
                        <span>{row.nombre}</span>
                        <b>{money(row.totalCents)}</b>
                      </div>
                      <div className="rank__track">
                        <div className="rank__fill" style={{ width: `${(row.totalCents / topMax) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">Sin ventas en el rango.</p>
              )}
            </div>

            <div>
              <p className="field__label">Formas de pago</p>
              {data.porMetodo.length ? (
                <div className="rank">
                  {data.porMetodo.map((row) => (
                    <div className="rank__row" key={row.metodo}>
                      <div className="rank__label">
                        <span>{paymentLabel(row.metodo)}</span>
                        <b>{money(row.totalCents)}</b>
                      </div>
                      <div className="rank__track">
                        <div className="rank__fill" style={{ width: `${(row.totalCents / payMax) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">Sin pagos en el rango.</p>
              )}
            </div>
          </div>

          <p className="field__label" style={{ marginTop: 16 }}>
            <Icon name="alert" size={14} /> Ventas perdidas por falta de stock
          </p>
          {data.ventasPerdidas.length ? (
            <div className="list">
              {data.ventasPerdidas.slice(0, 8).map((row) => (
                <div className="list__row" key={row.nombre}>
                  <div>
                    <div className="list__title">{row.nombre}</div>
                    <div className="list__sub">
                      Se pidió {row.veces} {row.veces === 1 ? 'vez' : 'veces'} sin stock · {row.cantidad} u. sin vender
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">No se registraron ventas perdidas en el rango.</p>
          )}
        </>
      )}
    </Card>
  )
}
