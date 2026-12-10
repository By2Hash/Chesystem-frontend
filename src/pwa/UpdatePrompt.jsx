import { useEffect, useState } from 'react'
import { applyUpdate } from './register.js'
import { useToast } from '../state/ToastContext.jsx'

/**
 * Aviso de nueva versión disponible.
 * El service worker queda esperando hasta que el usuario pulsa "Actualizar".
 */
export default function UpdatePrompt() {
  const [visible, setVisible] = useState(false)
  const { toast } = useToast()

  useEffect(() => {
    const onUpdate = () => setVisible(true)
    const onReady = () =>
      toast({
        kind: 'ok',
        title: 'Listo para usar sin conexión',
        message: 'La app ya quedó guardada en este dispositivo.',
      })

    window.addEventListener('cs:sw-update', onUpdate)
    window.addEventListener('cs:sw-offline-ready', onReady)
    return () => {
      window.removeEventListener('cs:sw-update', onUpdate)
      window.removeEventListener('cs:sw-offline-ready', onReady)
    }
  }, [toast])

  if (!visible) return null

  return (
    <div className="update-bar" role="status">
      <span className="update-bar__text">
        <b>Hay una versión nueva de CheSystem</b>
        <small>Actualizá para recibir las últimas mejoras.</small>
      </span>
      <button type="button" className="btn btn--primary btn--sm" onClick={() => applyUpdate()}>
        Actualizar
      </button>
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        onClick={() => setVisible(false)}
        aria-label="Descartar aviso"
      >
        Después
      </button>
    </div>
  )
}
