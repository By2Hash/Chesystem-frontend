import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import Icon from '../../components/Icon.jsx'
import { useAuth } from '../../state/AuthContext.jsx'
import { useToast } from '../../state/ToastContext.jsx'
import { homeFor } from '../../lib/constants.js'
import { isConfigured } from '../../lib/db.js'
import { apiSetup, fetchSetupStatus } from '../../lib/api.js'
import { hashPassword } from '../../lib/auth.js'

const emptyBranch = () => ({ nombre: '', nombreCorto: '', direccion: '' })

function SetupForm() {
  const { signInWithToken } = useAuth()
  const { toast } = useToast()
  const navigate = useNavigate()

  const [nombre, setNombre] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [branches, setBranches] = useState(() => [emptyBranch(), emptyBranch()])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function patchBranch(index, patch) {
    setBranches((current) =>
      current.map((branch, position) => (position === index ? { ...branch, ...patch } : branch)),
    )
  }

  async function submit(event) {
    event.preventDefault()
    setError('')

    if (nombre.trim().length < 3) return setError('Escribí el nombre y apellido del administrador.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setError('El correo no parece válido.')
    if (password.length < 8) return setError('La contraseña tiene que tener al menos 8 caracteres.')
    if (password !== confirm) return setError('Las contraseñas no coinciden.')

    const valid = branches.filter((branch) => branch.nombre.trim() && branch.direccion.trim())
    if (!valid.length) return setError('Cargá al menos una sucursal con nombre y dirección.')

    setBusy(true)
    try {
      const cleanEmail = email.trim().toLowerCase()
      const result = await apiSetup({
        sucursales: valid,
        admin: { nombre: nombre.trim(), email: cleanEmail, password },
      })
      const session = await signInWithToken({
        ...result,
        passwordHash: await hashPassword(password, cleanEmail),
      })
      toast({
        kind: 'ok',
        title: 'Sistema configurado',
        message: 'Ya podés cargar productos y empezar a vender.',
      })
      navigate(homeFor(session), { replace: true })
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login__box">
      <h2>Configuración inicial</h2>
      <p>
        El sistema todavía no tiene datos. Creá las sucursales y la cuenta del dueño:
        quedan guardadas en el servidor y se comparten con todos los dispositivos.
      </p>

      <form className="login__form" onSubmit={submit} noValidate>
        <p className="login__divider">Cuenta de administrador</p>

        <label className="field" htmlFor="setup-name">
          <span className="field__label">Nombre y apellido</span>
          <input
            id="setup-name"
            className="input"
            value={nombre}
            onChange={(event) => setNombre(event.target.value)}
            placeholder="Ej.: Ana Gómez"
            autoComplete="name"
            required
          />
        </label>

        <label className="field" htmlFor="setup-email">
          <span className="field__label">Correo electrónico</span>
          <input
            id="setup-email"
            className="input"
            type="email"
            inputMode="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="nombre@correo.com"
            autoComplete="username"
            required
          />
        </label>

        <div className="form-row">
          <label className="field" htmlFor="setup-password">
            <span className="field__label">Contraseña</span>
            <input
              id="setup-password"
              className="input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Mínimo 8 caracteres"
              autoComplete="new-password"
              required
            />
          </label>
          <label className="field" htmlFor="setup-confirm">
            <span className="field__label">Repetir contraseña</span>
            <input
              id="setup-confirm"
              className="input"
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="new-password"
              required
            />
          </label>
        </div>

        {branches.map((branch, index) => (
          <div key={index}>
            <p className="login__divider">
              {index === 0 ? 'Sucursal' : 'Segunda sucursal (opcional)'}
            </p>
            <div className="form-row">
              <label className="field" htmlFor={`setup-branch-${index}`}>
                <span className="field__label">Nombre</span>
                <input
                  id={`setup-branch-${index}`}
                  className="input"
                  value={branch.nombre}
                  onChange={(event) => patchBranch(index, { nombre: event.target.value })}
                  placeholder={index === 0 ? 'Sucursal centro' : 'Sucursal norte'}
                />
              </label>
              <label className="field" htmlFor={`setup-branch-short-${index}`}>
                <span className="field__label">Nombre corto</span>
                <input
                  id={`setup-branch-short-${index}`}
                  className="input"
                  value={branch.nombreCorto}
                  onChange={(event) => patchBranch(index, { nombreCorto: event.target.value })}
                  placeholder="Centro"
                />
              </label>
            </div>
            <label className="field" htmlFor={`setup-address-${index}`}>
              <span className="field__label">Dirección</span>
              <input
                id={`setup-address-${index}`}
                className="input"
                value={branch.direccion}
                onChange={(event) => patchBranch(index, { direccion: event.target.value })}
                placeholder="Calle y número, ciudad"
              />
            </label>
          </div>
        ))}

        {error ? (
          <p className="login__error" role="alert">
            {error}
          </p>
        ) : null}

        <button type="submit" className="btn btn--primary btn--lg btn--block" disabled={busy}>
          {busy ? 'Configurando…' : 'Crear sistema'}
        </button>
      </form>
    </div>
  )
}

/**
 * ¿Qué mostrar? Se le pregunta al servidor si el sistema ya está configurado:
 * si sí, el login; si no, la configuración inicial. Sin conexión, el login si
 * el dispositivo ya tiene datos.
 */
async function resolveMode() {
  try {
    // Manda el servidor: un dispositivo con datos de la versión anterior (sin
    // servidor) igual tiene que pasar por la configuración inicial.
    const { configurado } = await fetchSetupStatus()
    return configurado ? 'login' : 'setup'
  } catch {
    // Sin conexión: si ya hay datos en el dispositivo, se puede entrar igual.
    return (await isConfigured()) ? 'login' : 'offline'
  }
}

export default function LoginPage() {
  const { signIn, notice } = useAuth()
  const { toast } = useToast()
  const navigate = useNavigate()

  const [mode, setMode] = useState(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    resolveMode()
      .then((value) => alive && setMode(value))
      .catch(() => alive && setMode('login'))
    return () => {
      alive = false
    }
  }, [attempt])

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const user = await signIn(email, password)
      toast({
        kind: user.online ? 'ok' : 'warn',
        title: `Hola, ${user.fullName.split(' ')[0]}`,
        message: user.online
          ? 'Sesión iniciada. Los datos de todas las sucursales están al día.'
          : 'Entraste sin conexión: se trabaja con lo guardado en este dispositivo y se sincroniza al volver Internet (vas a tener que ingresar de nuevo).',
      })
      navigate(homeFor(user), { replace: true })
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <section className="login__brand" aria-labelledby="login-brand-title">
        <div className="login__brand-inner">
          <div className="login__logo-row">
            <span className="brand-logo" aria-hidden="true">
              CS
            </span>
            <span>CheSystem</span>
          </div>

          <h1 id="login-brand-title">
            Una sola base para las dos sucursales de Che Salame
          </h1>
          <p>
            Ventas, stock y traslados entre locales en el mismo lugar. Funciona
            sin conexión: todo se guarda en el dispositivo y se sincroniza
            cuando vuelve Internet.
          </p>
        </div>

        <p className="login__address">
          Dr. Agustín Garzón Agulla 105 · Rosario de Santa Fe 1160 · Córdoba
        </p>
      </section>

      <section className="login__panel">
        {mode === null ? (
          <div className="login__box" role="status" aria-live="polite">
            <p>Cargando…</p>
          </div>
        ) : mode === 'offline' ? (
          <div className="login__box">
            <h2>Sin conexión con el servidor</h2>
            <p>
              Es la primera vez que se usa CheSystem en este dispositivo: para descargar
              las sucursales, los productos y las cuentas hace falta Internet. Después
              funciona aunque se corte la conexión.
            </p>
            <button
              type="button"
              className="btn btn--primary btn--lg btn--block"
              onClick={() => {
                setMode(null)
                setAttempt((value) => value + 1)
              }}
            >
              Reintentar
            </button>
          </div>
        ) : mode === 'login' ? (
          <div className="login__box">
            <h2>Iniciar sesión</h2>
            <p>Cada persona entra con su cuenta y ve solo lo que su rol permite.</p>

            {notice ? (
              <p className="login__error" role="status">
                {notice}
              </p>
            ) : null}

            <form className="login__form" onSubmit={submit} noValidate>
              <label className="field" htmlFor="login-email">
                <span className="field__label">Correo electrónico</span>
                <input
                  id="login-email"
                  className="input"
                  type="email"
                  inputMode="email"
                  autoComplete="username"
                  placeholder="nombre@correo.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </label>

              <label className="field" htmlFor="login-password">
                <span className="field__label">Contraseña</span>
                <input
                  id="login-password"
                  className="input"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </label>

              {error ? (
                <p className="login__error" role="alert">
                  {error}
                </p>
              ) : null}

              <button
                type="submit"
                className="btn btn--primary btn--lg btn--block"
                disabled={busy}
              >
                {busy ? 'Ingresando…' : 'Ingresar'}
              </button>
            </form>

            <p className="login__note">
              <Icon name="help" size={14} /> ¿No podés entrar? Pedile al dueño que revise
              tu cuenta desde Usuarios.
            </p>
          </div>
        ) : (
          <SetupForm />
        )}
      </section>
    </div>
  )
}
