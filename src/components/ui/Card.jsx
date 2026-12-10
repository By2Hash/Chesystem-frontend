export function Card({ children, className = '', as: Tag = 'section', ...rest }) {
  return (
    <Tag className={`card ${className}`.trim()} {...rest}>
      {children}
    </Tag>
  )
}

export function CardHead({ title, subtitle, actions, as: Tag = 'h2' }) {
  return (
    <div className="card__head">
      <div className="card__heading">
        <Tag className="card__title">{title}</Tag>
        {subtitle ? <p className="card__sub">{subtitle}</p> : null}
      </div>
      {actions ? <div className="card__actions">{actions}</div> : null}
    </div>
  )
}
