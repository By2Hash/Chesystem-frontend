import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // `dev-dist` lo genera el service worker en modo dev (vite-plugin-pwa).
  globalIgnores(['dist', 'dev-dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  {
    // Los contextos exportan el Provider y su hook juntos a propósito:
    // separarlos obligaría a crear un archivo por cada tres líneas y romper
    // el import habitual `useAuth` desde './state/AuthContext.jsx'.
    files: ['src/state/**/*.jsx'],
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
])
