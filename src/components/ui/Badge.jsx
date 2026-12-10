// ---------------------------------------------------------------------------
// Etiquetas de estado.
// El estado nunca se comunica SOLO con color: cada badge lleva icono y texto.
// ---------------------------------------------------------------------------
import Icon from '../Icon.jsx'

const TONES = {
  neutral: { icon: null },
  ok: { icon: 'check' },
  warn: { icon: 'alert' },
  crit: { icon: 'alert' },
  info: { icon: 'clock' },
  pri: { icon: null },
}

export default function Badge({ tone = 'neutral', icon, children, className = '', ...rest }) {
  const fallback = TONES[tone]?.icon
  const iconName = icon ?? fallback
  return (
    <span className={`badge badge--${tone} ${className}`.trim()} {...rest}>
      {iconName ? <Icon name={iconName} size={13} /> : null}
      <span>{children}</span>
    </span>
  )
}

export function StockBadge({ status }) {
  if (status === 'crit') {
    return (
      <Badge tone="crit" icon="alert">
        Crítico
      </Badge>
    )
  }
  if (status === 'low') {
    return (
      <Badge tone="warn" icon="alert">
        Umbral mínimo
      </Badge>
    )
  }
  return (
    <Badge tone="ok" icon="check">
      Óptimo
    </Badge>
  )
}

export function SaleBadge({ status }) {
  return status === 'CANCELADA' ? (
    <Badge tone="crit" icon="x">
      Cancelada
    </Badge>
  ) : (
    <Badge tone="ok" icon="check">
      Completada
    </Badge>
  )
}

export function TransferBadge({ status }) {
  const map = {
    PENDIENTE: { tone: 'warn', icon: 'clock', label: 'Pendiente' },
    EN_TRANSITO: { tone: 'info', icon: 'swap', label: 'En tránsito' },
    COMPLETADA: { tone: 'ok', icon: 'check', label: 'Completada' },
    CANCELADA: { tone: 'crit', icon: 'x', label: 'Cancelada' },
  }
  const item = map[status] ?? map.PENDIENTE
  return (
    <Badge tone={item.tone} icon={item.icon}>
      {item.label}
    </Badge>
  )
}
