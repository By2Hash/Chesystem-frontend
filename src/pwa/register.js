// ---------------------------------------------------------------------------
// Registro del service worker en modo "prompt".
// Guardamos la función de actualización para que la UI pueda dispararla.
// ---------------------------------------------------------------------------
import { registerSW } from 'virtual:pwa-register'

let updateServiceWorker = null

export function startServiceWorker() {
  updateServiceWorker = registerSW({
    immediate: true,
    onNeedRefresh() {
      window.dispatchEvent(new CustomEvent('cs:sw-update'))
    },
    onOfflineReady() {
      window.dispatchEvent(new CustomEvent('cs:sw-offline-ready'))
    },
    onRegisteredSW(_url, registration) {
      // Revisa si hay una versión nueva cada 30 minutos.
      if (registration) {
        setInterval(() => registration.update().catch(() => {}), 30 * 60 * 1000)
      }
    },
  })
  return updateServiceWorker
}

export function applyUpdate() {
  updateServiceWorker?.(true)
}
