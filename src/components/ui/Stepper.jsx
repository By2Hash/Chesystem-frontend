// ---------------------------------------------------------------------------
// Stepper de cantidad.
// Portado de Lucian UX/UI #018 "Rolling quantity stepper": el número rueda
// como un cuentakilómetros y el stepper "niega con la cabeza" en los límites.
// ---------------------------------------------------------------------------
import { useRef, useState } from 'react'
import Icon from '../Icon.jsx'

function DigitColumn({ digit, visible }) {
  return (
    <span
      className="lx-step__col"
      aria-hidden="true"
      style={{ width: visible ? '0.62em' : 0, opacity: visible ? 1 : 0 }}
    >
      <span className="lx-step__track" style={{ '--d': digit }}>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
          <span key={n}>{n}</span>
        ))}
      </span>
    </span>
  )
}

export default function Stepper({ value, min = 1, max = 99, onChange, label = 'Cantidad', disabled = false }) {
  const boxRef = useRef(null)
  const [shaking, setShaking] = useState(false)

  const bump = (delta) => {
    const next = value + delta
    if (next < min || next > max) {
      setShaking(true)
      window.setTimeout(() => setShaking(false), 430)
      return
    }
    onChange(next)
  }

  const tens = Math.floor(value / 10)
  const ones = value % 10

  return (
    <div
      ref={boxRef}
      className={`lx-step ${shaking ? 'is-shake' : ''}`.trim()}
      role="group"
      aria-label={label}
    >
      <button
        type="button"
        className="lx-step__btn"
        aria-label="Restar uno"
        aria-disabled={value <= min || disabled}
        disabled={disabled}
        onClick={() => bump(-1)}
      >
        <Icon name="minus" size={18} />
      </button>

      <span className="lx-step__num" aria-live="polite" aria-atomic="true">
        <span className="sr-only">{value}</span>
        <DigitColumn digit={tens} visible={tens > 0} />
        <DigitColumn digit={ones} visible />
      </span>

      <button
        type="button"
        className="lx-step__btn lx-step__btn--plus"
        aria-label="Sumar uno"
        aria-disabled={value >= max || disabled}
        disabled={disabled}
        onClick={() => bump(1)}
      >
        <Icon name="plus" size={18} />
      </button>
    </div>
  )
}
