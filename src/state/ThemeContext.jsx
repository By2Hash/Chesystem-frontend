import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { getSetting, setSetting } from '../lib/db.js'

const ThemeContext = createContext(null)

const STORAGE_KEY = 'cs.theme'
const VALID = ['auto', 'light', 'dark']

function readInitialTheme() {
  const stored = localStorage.getItem(STORAGE_KEY)
  return VALID.includes(stored) ? stored : 'auto'
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(readInitialTheme)
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false,
  )

  // Aplica el tema al documento (los tokens CSS hacen el resto).
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem(STORAGE_KEY, theme)
  }, [theme])

  // Lee la preferencia guardada en IndexedDB la primera vez.
  useEffect(() => {
    let alive = true
    getSetting('theme').then((saved) => {
      if (alive && VALID.includes(saved) && saved !== theme) setThemeState(saved)
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Escucha cambios del sistema para el modo "auto".
  useEffect(() => {
    if (!window.matchMedia) return undefined
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = (event) => setSystemDark(event.matches)
    media.addEventListener('change', handler)
    return () => media.removeEventListener('change', handler)
  }, [])

  const setTheme = useCallback((next) => {
    if (!VALID.includes(next)) return
    setThemeState(next)
    setSetting('theme', next).catch(() => {})
  }, [])

  const cycleTheme = useCallback(() => {
    setTheme(theme === 'auto' ? 'light' : theme === 'light' ? 'dark' : 'auto')
  }, [theme, setTheme])

  const resolved = theme === 'auto' ? (systemDark ? 'dark' : 'light') : theme

  const value = useMemo(
    () => ({ theme, resolved, setTheme, cycleTheme }),
    [theme, resolved, setTheme, cycleTheme],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme debe usarse dentro de ThemeProvider')
  return context
}
