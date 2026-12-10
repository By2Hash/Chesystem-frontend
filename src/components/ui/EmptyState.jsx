// ---------------------------------------------------------------------------
// Estado vacío.
// Portado de Lucian UX/UI #092 "Empty search that loosens filters": la lupa
// barre los estantes y se ofrecen sugerencias para salir del vacío.
// ---------------------------------------------------------------------------
export default function EmptyState({
  title = 'No hay nada por acá',
  description,
  suggestions = [],
  action,
  compact = false,
}) {
  return (
    <div className={`lx-empty ${compact ? 'is-compact' : ''}`.trim()}>
      <div className="lx-empty__art" aria-hidden="true">
        <svg viewBox="0 0 150 92">
          <path className="lx-empty__shelf" d="M8 30h134M8 56h134M8 82h134" />
          <g className="lx-empty__lens">
            <circle cx="34" cy="38" r="20" />
            <path className="lx-empty__glare" d="M24 30a12 12 0 0 1 8-5" />
            <path d="M48 52l14 14" />
          </g>
        </svg>
      </div>

      <p className="lx-empty__title">{title}</p>
      {description ? <p className="lx-empty__desc">{description}</p> : null}

      {suggestions.length ? (
        <div className="lx-empty__suggestions">
          {suggestions.map((suggestion, index) => (
            <button
              key={suggestion.label}
              type="button"
              className="lx-empty__suggestion"
              style={{ '--i': index }}
              onClick={suggestion.onClick}
            >
              <span>{suggestion.label}</span>
              <svg viewBox="0 0 15 15" aria-hidden="true">
                <path d="M3 7.5h9M8.5 4l3.5 3.5L8.5 11" />
              </svg>
            </button>
          ))}
        </div>
      ) : null}

      {action ? <div className="lx-empty__action">{action}</div> : null}
    </div>
  )
}
