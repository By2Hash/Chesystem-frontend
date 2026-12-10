// ---------------------------------------------------------------------------
// Confirmaciones.
// Portado de Lucian UX/UI #269 "Type-the-name delete confirmation":
// para acciones muy destructivas se pide escribir el nombre exacto.
// Adaptado a un diálogo global reutilizable.
// ---------------------------------------------------------------------------
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

const ConfirmContext = createContext(null)

export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null)
  const [typed, setTyped] = useState('')
  const inputRef = useRef(null)
  const cancelRef = useRef(null)

  const confirm = useCallback((options) => {
    return new Promise((resolve) => {
      setTyped('')
      setRequest({ ...options, resolve })
    })
  }, [])

  const close = useCallback(
    (result) => {
      setRequest((current) => {
        current?.resolve?.(result)
        return null
      })
    },
    [],
  )

  useEffect(() => {
    if (!request) return undefined

    const target = request.requireText ? inputRef.current : cancelRef.current
    const timer = setTimeout(() => target?.focus({ preventScroll: true }), 30)

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.body.style.overflow = 'hidden'

    return () => {
      clearTimeout(timer)
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = ''
    }
  }, [request, close])

  const ready = request && (!request.requireText || typed === request.requireText)

  const value = useMemo(() => ({ confirm }), [confirm])

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      {request ? (
        <div className="lx-confirm" role="presentation">
          <div
            className="lx-confirm__dim"
            onClick={() => close(false)}
            aria-hidden="true"
          />
          <div
            className={`lx-confirm__box ${request.tone === 'danger' ? 'is-danger' : ''}`}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            aria-describedby="confirm-desc"
          >
            <h2 className="lx-confirm__title" id="confirm-title">
              <span className="lx-confirm__mark" aria-hidden="true">
                !
              </span>
              {request.title}
            </h2>

            {request.description ? (
              <p className="lx-confirm__desc" id="confirm-desc">
                {request.description}
              </p>
            ) : null}

            {request.requireText ? (
              <>
                <p className="lx-confirm__hint">
                  Escribí <b>{request.requireText}</b> para confirmar:
                </p>
                <input
                  ref={inputRef}
                  className="lx-confirm__input"
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && ready) close(true)
                  }}
                  aria-label={`Escribí ${request.requireText} para confirmar`}
                  autoComplete="off"
                  spellCheck="false"
                />
              </>
            ) : null}

            <div className="lx-confirm__actions">
              <button
                ref={cancelRef}
                type="button"
                className="btn btn--secondary"
                onClick={() => close(false)}
              >
                {request.cancelLabel ?? 'Cancelar'}
              </button>
              <button
                type="button"
                className={`btn ${request.tone === 'danger' ? 'btn--danger' : 'btn--primary'}`}
                disabled={!ready}
                onClick={() => close(true)}
              >
                {request.confirmLabel ?? 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </ConfirmContext.Provider>
  )
}

export function useConfirm() {
  const context = useContext(ConfirmContext)
  if (!context) throw new Error('useConfirm debe usarse dentro de ConfirmProvider')
  return context.confirm
}
