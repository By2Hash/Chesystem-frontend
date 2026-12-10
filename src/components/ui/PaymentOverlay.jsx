// ---------------------------------------------------------------------------
// Cobro exitoso.
// Portado de Lucian UX/UI #081 "Payment ring and check": el botón se
// convierte en un anillo que se completa, dibuja un check y sube el ticket.
// ---------------------------------------------------------------------------
import { useEffect, useRef, useState } from 'react'
import { money, fmtDateTime } from '../../lib/format.js'
import { paymentLabel } from '../../lib/constants.js'
import Icon from '../Icon.jsx'

export default function PaymentOverlay({ open, sale, onClose }) {
  const [phase, setPhase] = useState('run')
  const timers = useRef([])

  // Solo programa los tiempos de la animación. El estado inicial lo resuelve
  // el `key` del componente (cada venta monta un overlay nuevo).
  useEffect(() => {
    if (!open) return undefined

    timers.current.forEach(clearTimeout)
    timers.current = [
      setTimeout(() => setPhase('ok'), 2600),
      setTimeout(() => setPhase('rec'), 3600),
    ]

    return () => {
      timers.current.forEach(clearTimeout)
      timers.current = []
    }
  }, [open])

  if (!open || !sale) return null

  const items = sale.items ?? []
  const payments = sale.payments ?? []
  const totalUnits = items.reduce((acc, item) => acc + (Number(item.cantidad) || 0), 0)

  return (
    <div className={`lx-pay is-${phase}`} role="dialog" aria-modal="true" aria-labelledby="pay-title">
      <div className="lx-pay__box">
        <div className="lx-pay__summary">
          <div>
            <span>Venta</span>
            <span>{sale.codigo}</span>
          </div>
          <div>
            <span>Artículos</span>
            <span>{totalUnits} u.</span>
          </div>
          <div className="t">
            <span>Total</span>
            <span>{money(sale.totalCents)}</span>
          </div>
        </div>

        <div className="lx-pay__method">
          <Icon name="cash" size={18} />
          <span>
            {payments.map((payment) => paymentLabel(payment.metodo)).join(' + ') || 'Efectivo'}
          </span>
          <small>{payments.length > 1 ? 'Pago dividido' : 'Pago único'}</small>
        </div>

        <div className="lx-pay__steps" aria-hidden="true">
          <span className={phase !== 'run' ? 'on' : 'on'}>Solicitando</span>
          <span className={phase === 'ok' || phase === 'rec' ? 'on' : ''}>Registrando</span>
          <span className={phase === 'rec' ? 'on' : ''}>Listo</span>
        </div>

        <div className="lx-pay__stage">
          <button type="button" className="lx-pay__go" tabIndex={-1}>
            <span>Cobrando…</span>
          </button>
          <svg className="lx-pay__ring" viewBox="0 0 80 80" aria-hidden="true">
            <circle className="t" cx="40" cy="40" r="36" />
            <circle className="p" cx="40" cy="40" r="36" pathLength="100" />
          </svg>
          <svg className="lx-pay__check" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </div>

        <p className="sr-only" role="status" aria-live="polite">
          {phase === 'run' ? 'Procesando el cobro' : 'Pago registrado correctamente'}
        </p>

        <div className="lx-pay__receipt" aria-hidden={phase !== 'rec'}>
          <span className="lx-pay__receipt-icon" aria-hidden="true">
            <Icon name="check" size={26} />
          </span>
          <h2 id="pay-title">Venta registrada</h2>
          <p>{fmtDateTime(sale.fechaVenta)}</p>

          <dl>
            <dt>Comprobante</dt>
            <dd>{sale.codigo}</dd>
            <dt>Artículos</dt>
            <dd>{totalUnits} u.</dd>
            {sale.descuentoCents ? (
              <>
                <dt>Descuento</dt>
                <dd>− {money(sale.descuentoCents)}</dd>
              </>
            ) : null}
            <dt>Total</dt>
            <dd className="strong">{money(sale.totalCents)}</dd>
          </dl>

          <button
            type="button"
            className="btn btn--primary btn--block"
            onClick={onClose}
            tabIndex={phase === 'rec' ? 0 : -1}
          >
            Nueva venta
          </button>
        </div>
      </div>
    </div>
  )
}
