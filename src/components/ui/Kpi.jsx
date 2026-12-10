// ---------------------------------------------------------------------------
// KPI con dígitos que ruedan.
// Portado de Lucian UX/UI #098 "Live metric with rolling digits".
// ---------------------------------------------------------------------------
import Icon from '../Icon.jsx'

function RollingDigits({ text }) {
  const chars = String(text).split('')
  let digitIndex = 0

  return (
    <span className="lx-kpi__num" aria-hidden="true">
      {chars.map((char, index) => {
        if (!/\d/.test(char)) {
          return (
            <span key={`sym-${index}`} className={`lx-kpi__sym ${/[M%]/.test(char) ? 'is-sm' : ''}`}>
              {char}
            </span>
          )
        }
        const delay = digitIndex++
        return (
          <span className="lx-kpi__col" key={`d-${index}`} style={{ '--i': delay }}>
            <span className="lx-kpi__track" style={{ '--d': char }}>
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <span key={n}>{n}</span>
              ))}
            </span>
          </span>
        )
      })}
    </span>
  )
}

export default function Kpi({ label, value, hint, trend, tone = 'default', icon }) {
  const up = (trend ?? 0) >= 0
  return (
    <div className={`lx-kpi lx-kpi--${tone}`}>
      <div className="lx-kpi__label">
        {icon ? <Icon name={icon} size={16} /> : null}
        <span>{label}</span>
      </div>

      <div className="lx-kpi__value" role="group" aria-label={`${label}: ${value}`}>
        <RollingDigits text={value} />
        <span className="sr-only">{value}</span>
      </div>

      <div className="lx-kpi__foot">
        {typeof trend === 'number' ? (
          <span className={`lx-kpi__badge ${up ? '' : 'is-down'}`}>
            <Icon name={up ? 'arrowUp' : 'arrowDown'} size={12} />
            {Math.abs(trend).toFixed(1)}%
          </span>
        ) : null}
        {hint ? <span className="lx-kpi__hint">{hint}</span> : null}
      </div>
    </div>
  )
}
