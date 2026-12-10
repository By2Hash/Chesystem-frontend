import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * Configuración de Vite + PWA.
 * - `registerType: 'prompt'` hace que el service worker espere a que el usuario
 *   pulse "Actualizar" en vez de recargar la app por su cuenta.
 * - El manifest se genera en tiempo de build a partir del objeto de abajo.
 */
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png'],
      manifest: {
        name: 'CheSystem · Che Salame',
        short_name: 'CheSystem',
        description: 'Gestión de ventas, stock y caja para las sucursales de Che Salame.',
        lang: 'es-AR',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#F8FAFC',
        theme_color: '#881337',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Precarga de todos los assets: la app abre sin red.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
      },
      devOptions: {
        // Permite probar el service worker también con `npm run dev`.
        enabled: true,
        type: 'module',
      },
    }),
  ],
})
