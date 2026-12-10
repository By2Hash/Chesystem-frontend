// ---------------------------------------------------------------------------
// Sistema de notificaciones (toasts).
// Portado de Lucian UX/UI #070 "Stacking toasts": los toasts se apilan,
// el más nuevo queda al frente y los anteriores se esconden detrás.
// Adaptado a un contenedor global fijo.
// ---------------------------------------------------------------------------
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

const ToastContext = createContext(null)

const DURATION = 5000
const MAX = 3

const ICONS = {
  ok: (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <path d="M4 9.4l3.2 3.2L14 5.6" />
    </svg>
  ),
  error: (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <path d="M9 5v5M9 13h.01" />
    </svg>
  ),
  info: (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <path d="M9 8v5M9 5.2h.01" />
      <circle cx="9" cy="9" r="7" />
    </svg>
  ),
  warn: (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <path d="M9 3.5l6.5 11.5h-13zM9 7.5v3.2M9 13.2h.01" />
    </svg>
  ),
  loading: <span className="lx-toast__spinner" aria-hidden="true" />,
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const timers = useRef(new Map())
  const seq = useRef(0)

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
    const timer = timers.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.current.delete(id)
    }
  }, [])

  const push = useCallback(
    (options) => {
      const toast = typeof options === 'string' ? { title: options } : options
      const id = ++seq.current
      const item = {
        id,
        kind: toast.kind ?? 'info',
        title: toast.title ?? '',
        message: toast.message ?? '',
        action: toast.action ?? null,
        sticky: Boolean(toast.sticky),
      }

      setToasts((current) => [item, ...current].slice(0, MAX))

      if (!item.sticky) {
        const timer = setTimeout(() => dismiss(id), toast.duration ?? DURATION)
        timers.current.set(id, timer)
      }

      return id
    },
    [dismiss],
  )

  // Limpieza al desmontar.
  useEffect(() => {
    const map = timers.current
    return () => {
      map.forEach((timer) => clearTimeout(timer))
      map.clear()
    }
  }, [])

  const value = useMemo(() => ({ toast: push, dismiss }), [push, dismiss])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="lx-toasts" role="region" aria-label="Notificaciones">
        <div className="lx-toasts__live" aria-live="polite" />
        {toasts.length === 0 ? null : (
          <div className="lx-toasts__stack">
            {toasts.map((toast, index) => (
              <div
                key={toast.id}
                className={`lx-toast lx-toast--${toast.kind}`}
                style={{ '--i': index, zIndex: 50 - index }}
                role={toast.kind === 'error' ? 'alert' : 'status'}
              >
                <span className="lx-toast__icon">{ICONS[toast.kind] ?? ICONS.info}</span>
                <span className="lx-toast__text">
                  <b>{toast.title}</b>
                  {toast.message ? <small>{toast.message}</small> : null}
                </span>
                {toast.action ? (
                  <button
                    type="button"
                    className="lx-toast__action"
                    onClick={() => {
                      toast.action.onClick?.()
                      dismiss(toast.id)
                    }}
                  >
                    {toast.action.label}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="lx-toast__close"
                  aria-label="Cerrar notificación"
                  onClick={() => dismiss(toast.id)}
                >
                  <svg viewBox="0 0 14 14" aria-hidden="true">
                    <path d="M3.5 3.5l7 7M10.5 3.5l-7 7" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast debe usarse dentro de ToastProvider')
  return context
}
