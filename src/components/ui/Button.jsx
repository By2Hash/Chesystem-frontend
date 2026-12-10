import Icon from '../Icon.jsx'

/**
 * Botón base. Altura mínima 44px para cumplir el objetivo táctil.
 * variant: primary | secondary | ghost | danger | success
 */
export default function Button({
  children,
  variant = 'secondary',
  size,
  block = false,
  icon,
  iconRight,
  className = '',
  type = 'button',
  ...rest
}) {
  const classes = [
    'btn',
    `btn--${variant}`,
    size ? `btn--${size}` : '',
    block ? 'btn--block' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <button type={type} className={classes} {...rest}>
      {icon ? <Icon name={icon} size={18} /> : null}
      {children ? <span>{children}</span> : null}
      {iconRight ? <Icon name={iconRight} size={18} /> : null}
    </button>
  )
}

/** Botón cuadrado solo-icono. Requiere `label` para accesibilidad. */
export function IconButton({ icon, label, variant = 'ghost', size = 20, className = '', ...rest }) {
  return (
    <button
      type="button"
      className={`btn btn--${variant} btn--icon ${className}`.trim()}
      aria-label={label}
      title={label}
      {...rest}
    >
      <Icon name={icon} size={size} />
    </button>
  )
}
