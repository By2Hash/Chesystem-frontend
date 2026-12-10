import { useId } from 'react'

export function Field({ label, hint, error, children, htmlFor, className = '' }) {
  return (
    <div className={`field ${error ? 'field--error' : ''} ${className}`.trim()}>
      {label ? (
        <label className="field__label" htmlFor={htmlFor}>
          {label}
        </label>
      ) : null}
      {children}
      {hint && !error ? <p className="field__hint">{hint}</p> : null}
      {error ? (
        <p className="field__error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function Input({ className = '', ...rest }) {
  return <input className={`input ${className}`.trim()} {...rest} />
}

export function Select({ className = '', children, ...rest }) {
  return (
    <select className={`input input--select ${className}`.trim()} {...rest}>
      {children}
    </select>
  )
}

export function Textarea({ className = '', rows = 3, ...rest }) {
  return <textarea className={`input input--area ${className}`.trim()} rows={rows} {...rest} />
}

export function SearchInput({ value, onChange, placeholder = 'Buscar…', label, ...rest }) {
  const id = useId()
  return (
    <label className="searchbar" htmlFor={id}>
      <svg viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="8" cy="8" r="5.5" />
        <path d="M12.2 12.2 16 16" />
      </svg>
      <span className="sr-only">{label ?? placeholder}</span>
      <input
        id={id}
        type="search"
        className="searchbar__input"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        {...rest}
      />
      {value ? (
        <button
          type="button"
          className="searchbar__clear"
          aria-label="Limpiar búsqueda"
          onClick={() => onChange('')}
        >
          <svg viewBox="0 0 14 14" aria-hidden="true">
            <path d="M3 3l8 8M11 3l-8 8" />
          </svg>
        </button>
      ) : null}
    </label>
  )
}
