export default function Switch({ checked, onChange, label, id, disabled = false }) {
  return (
    <button
      type="button"
      id={id}
      className={`switch ${checked ? 'is-on' : ''}`.trim()}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="switch__knob" aria-hidden="true" />
    </button>
  )
}
