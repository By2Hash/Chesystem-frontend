import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { IconButton } from './Button.jsx'

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'

/**
 * Diálogo accesible: portal, foco atrapado dentro, Escape para cerrar,
 * scroll del body bloqueado y aria-modal.
 */
export default function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide = false,
  labelledBy = 'modal-title',
}) {
  const boxRef = useRef(null)
  const lastFocus = useRef(null)

  useEffect(() => {
    if (!open) return undefined

    lastFocus.current = document.activeElement
    const box = boxRef.current
    const first = box?.querySelector(FOCUSABLE)
    const timer = setTimeout(() => first?.focus({ preventScroll: true }), 30)

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose?.()
        return
      }
      if (event.key !== 'Tab' || !box) return

      const items = [...box.querySelectorAll(FOCUSABLE)].filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      )
      if (!items.length) return

      const firstEl = items[0]
      const lastEl = items[items.length - 1]
      if (event.shiftKey && document.activeElement === firstEl) {
        event.preventDefault()
        lastEl.focus()
      } else if (!event.shiftKey && document.activeElement === lastEl) {
        event.preventDefault()
        firstEl.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      clearTimeout(timer)
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      lastFocus.current?.focus?.({ preventScroll: true })
    }
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div className="modal-overlay" role="presentation">
      <div className="modal-overlay__dim" onClick={onClose} aria-hidden="true" />
      <div
        ref={boxRef}
        className={`modal ${wide ? 'modal--wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
      >
        <div className="modal__head">
          <div>
            <h2 className="modal__title" id={labelledBy}>
              {title}
            </h2>
            {subtitle ? <p className="modal__sub">{subtitle}</p> : null}
          </div>
          <IconButton icon="x" label="Cerrar" onClick={onClose} />
        </div>

        <div className="modal__body">{children}</div>

        {footer ? <div className="modal__foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}
