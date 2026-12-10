import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import App from './App.jsx'
import { db } from './lib/db.js'
import { requestPersistentStorage } from './lib/storage.js'
import { startServiceWorker } from './pwa/register.js'

import './styles/tokens.css'
import './styles/base.css'
import './styles/lucian.css'
import './styles/app.css'

/**
 * Arranque:
 *  1. Abrimos IndexedDB (el esquema se aplica solo con Dexie).
 *  2. Pedimos almacenamiento persistente para que el navegador no lo borre.
 *  3. Registramos el service worker (la app queda disponible sin conexión).
 *  4. Montamos React.
 *
 * No se cargan datos de ejemplo: la primera vez se configura desde la pantalla
 * de inicio de sesión (sucursales + cuenta de administrador).
 */
async function bootstrap() {
  try {
    await db.open()
    requestPersistentStorage().catch(() => {})
  } catch (error) {
    console.error('No se pudo inicializar la base local', error)
  }

  startServiceWorker()

  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

bootstrap()
