import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'

import PageHeader from '../../components/PageHeader.jsx'
import Icon from '../../components/Icon.jsx'
import Button from '../../components/ui/Button.jsx'
import { Card, CardHead } from '../../components/ui/Card.jsx'
import Badge from '../../components/ui/Badge.jsx'
import { SkeletonCard } from '../../components/ui/Skeleton.jsx'
import { db, getSetting, setSetting } from '../../lib/db.js'
import { apiChangePassword, pushInventorySnapshot } from '../../lib/api.js'
import { can } from '../../lib/constants.js'
import { Field, Input } from '../../components/ui/Field.jsx'
import {
  exportJson,
  exportProductsCsv,
  exportSalesCsv,
  importJson,
} from '../../lib/backup.js'
import {
  formatBytes,
  requestPersistentStorage,
  storageInfo,
} from '../../lib/storage.js'
import { useAuth } from '../../state/AuthContext.jsx'
import { useToast } from '../../state/ToastContext.jsx'
import { useConfirm } from '../../state/ConfirmContext.jsx'
import { useTheme } from '../../state/ThemeContext.jsx'
import { useSync } from '../../state/SyncContext.jsx'
import { useInstallPrompt } from '../../pwa/useInstallPrompt.js'

const APP_VERSION = '1.0.0'
const SCHEMA_VERSION = db.verno

const THEMES = [
  { value: 'auto', label: 'Automático', icon: 'refresh' },
  { value: 'light', label: 'Claro', icon: 'sun' },
  { value: 'dark', label: 'Oscuro', icon: 'moon' },
]

const INSTALL_STEPS = [
  'En Chrome o Edge de escritorio: menú ⋮ → “Instalar CheSystem”.',
  'En Android: menú ⋮ del navegador → “Instalar aplicación” o “Agregar a pantalla principal”.',
  'En iPhone o iPad (Safari): botón Compartir → “Agregar a pantalla de inicio”.',
]

export default function SettingsPage() {
  const { user, signOut } = useAuth()
  const { theme, resolved, setTheme } = useTheme()
  const { toast } = useToast()
  const confirm = useConfirm()
  const { online, pending, rejected, lastSync, lastError, syncing, flush, resyncAll } = useSync()
  const isOwner = can(user, 'users')
  const migrationPending = useLiveQuery(() => getSetting('migracionPendiente', false), [], false)
  const [migrating, setMigrating] = useState(false)

  async function handleMigrate() {
    const ok = await confirm({
      title: '¿Subir el inventario de este dispositivo al servidor?',
      description:
        'Se suben los productos, categorías y el stock que se cargaron en este dispositivo antes de conectar el servidor. El stock del servidor se reemplaza por el de este dispositivo. Hacelo una sola vez, desde el dispositivo que tenga el inventario más completo.',
      confirmLabel: 'Subir inventario',
      tone: 'danger',
      requireText: 'MIGRAR',
    })
    if (!ok) return
    setMigrating(true)
    try {
      const result = await pushInventorySnapshot()
      await setSetting('migracionPendiente', false)
      toast({
        kind: 'ok',
        title: 'Inventario migrado',
        message: `${result.productos} productos y ${result.inventarios} filas de stock en el servidor.`,
      })
      await resyncAll()
    } catch (error) {
      toast({ kind: 'error', title: 'No se pudo migrar', message: error.message })
    } finally {
      setMigrating(false)
    }
  }
  const { canInstall, installed, promptInstall } = useInstallPrompt()

  const counts = useLiveQuery(async () => {
    const [productos, ventas, transferencias, usuarios, movimientos, sinSincronizar] =
      await Promise.all([
        db.productos.filter((product) => product.activo === 1).count(),
        db.ventas.count(),
        db.transferencias.count(),
        db.usuarios.count(),
        db.auditoria.count(),
        db.sincronizacion.where('sincronizado').equals(0).count(),
      ])
    return {
      productos,
      ventas,
      transferencias,
      usuarios,
      movimientos,
      sinSincronizar,
    }
  }, [])

  const [storage, setStorage] = useState(null)
  const [storageBusy, setStorageBusy] = useState(false)
  const [deviceId, setDeviceId] = useState('')
  const [importing, setImporting] = useState(false)
  const [wiping, setWiping] = useState(false)
  const fileRef = useRef(null)

  async function refreshStorage() {
    try {
      setStorage(await storageInfo())
    } catch {
      setStorage(null)
    }
  }

  useEffect(() => {
    let alive = true
    storageInfo()
      .then((info) => alive && setStorage(info))
      .catch(() => alive && setStorage(null))
    getSetting('deviceId').then((value) => alive && setDeviceId(value ?? '—'))
    return () => {
      alive = false
    }
  }, [])

  async function handlePersist() {
    setStorageBusy(true)
    try {
      const result = await requestPersistentStorage()
      await refreshStorage()
      if (result.persisted) {
        toast({
          kind: 'ok',
          title: 'Almacenamiento persistente concedido',
          message: 'El navegador ya no debería borrar los datos por falta de espacio.',
        })
      } else {
        toast({
          kind: 'warn',
          title: 'El navegador no lo concedió',
          message:
            'Podés seguir usando la app. Instalala como PWA y volvé a intentarlo para mejorar las chances.',
        })
      }
    } catch (error) {
      toast({ kind: 'error', title: 'No se pudo solicitar', message: error.message })
    } finally {
      setStorageBusy(false)
    }
  }

  async function handleExportJson() {
    try {
      const backup = await exportJson()
      toast({
        kind: 'ok',
        title: 'Respaldo descargado',
        message: `${Object.values(backup.counts).reduce((acc, value) => acc + value, 0)} registros en un archivo JSON.`,
      })
    } catch (error) {
      toast({ kind: 'error', title: 'No se pudo exportar', message: error.message })
    }
  }

  async function handleImport(file) {
    if (!file) return
    const ok = await confirm({
      title: '¿Reemplazar los datos locales?',
      description: `Vas a importar “${file.name}”. Todo lo que hay hoy en este dispositivo se reemplaza por el contenido del archivo. Conviene exportar un respaldo antes.`,
      confirmLabel: 'Importar respaldo',
      tone: 'danger',
      requireText: 'IMPORTAR',
    })
    if (!ok) return

    setImporting(true)
    try {
      const summary = await importJson(file)
      const total = Object.values(summary).reduce((acc, value) => acc + value, 0)
      toast({
        kind: 'ok',
        title: 'Respaldo importado',
        message: `${total} registros restaurados desde ${file.name}.`,
      })

      // Si la cuenta activa no vino en el respaldo, cerramos la sesión.
      const stillThere = user ? await db.usuarios.get(user.id) : null
      if (!stillThere) signOut()
      await refreshStorage()
    } catch (error) {
      toast({ kind: 'error', title: 'No se pudo importar', message: error.message })
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function handleWipe() {
    const ok = await confirm({
      title: '¿Vaciar los datos de este dispositivo?',
      description:
        'Se borra la copia local de este dispositivo (los datos del servidor no se tocan). Lo que todavía no se sincronizó se pierde. Al volver a ingresar, se descarga todo de nuevo.',
      confirmLabel: 'Vaciar dispositivo',
      cancelLabel: 'Volver',
      tone: 'danger',
      requireText: 'VACIAR',
    })
    if (!ok) return

    setWiping(true)
    try {
      await db.transaction('rw', db.tables, async () => {
        for (const table of db.tables) {
          await table.clear()
        }
      })
      toast({
        kind: 'ok',
        title: 'Datos locales borrados',
        message: 'La app vuelve a la configuración inicial.',
      })
      signOut()
    } catch (error) {
      toast({ kind: 'error', title: 'No se pudo vaciar', message: error.message })
    } finally {
      setWiping(false)
    }
  }

  const storagePercent = storage?.percent ?? 0
  const countsList = useMemo(
    () =>
      counts
        ? [
            { label: 'Productos activos', value: counts.productos },
            { label: 'Ventas', value: counts.ventas },
            { label: 'Transferencias', value: counts.transferencias },
            { label: 'Usuarios', value: counts.usuarios },
            { label: 'Movimientos de auditoría', value: counts.movimientos },
            { label: 'Cambios sin sincronizar', value: counts.sinSincronizar },
          ]
        : [],
    [counts],
  )

  return (
    <>
      <PageHeader
        title="Ajustes"
        subtitle="Tema, almacenamiento, respaldos y estado de la sincronización. Todo lo de esta pantalla se aplica solo a este dispositivo."
      />

      <div className="grid grid--2">
        {/* ---- Apariencia ---- */}
        <Card>
          <CardHead
            title="Apariencia"
            subtitle={`Tema activo: ${
              resolved === 'dark' ? 'oscuro' : 'claro'
            } · preferencia ${THEMES.find((entry) => entry.value === theme)?.label.toLowerCase()}`}
          />
          <div className="segmented" role="group" aria-label="Elegir tema">
            {THEMES.map((entry) => (
              <button
                key={entry.value}
                type="button"
                aria-pressed={theme === entry.value}
                onClick={() => setTheme(entry.value)}
              >
                <Icon name={entry.icon} size={15} />
                {entry.label}
              </button>
            ))}
          </div>
          <p className="field__hint" style={{ marginTop: 10 }}>
            “Automático” sigue la preferencia de tu sistema operativo. La elección se
            guarda en el dispositivo y se aplica antes de mostrar la app.
          </p>
        </Card>

        {/* ---- Conexión y cola ---- */}
        <Card>
          <CardHead
            title="Conexión y sincronización"
            subtitle="La app funciona completa sin Internet"
            actions={
              <Badge tone={online ? 'ok' : 'warn'} icon={online ? 'wifi' : 'wifiOff'}>
                {online ? 'En línea' : 'Sin conexión'}
              </Badge>
            }
          />

          <div className="cash-grid">
            <div className="cash-box cash-box--hi">
              <span className="cash-box__label">Cambios pendientes</span>
              <b>{pending}</b>
              <small>Guardados en este dispositivo</small>
            </div>
            <div className="cash-box">
              <span className="cash-box__label">Última sincronización</span>
              <b style={{ fontSize: 15 }}>
                {lastSync
                  ? new Date(lastSync).toLocaleString('es-AR', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Todavía no'}
              </b>
              <small>Se guarda entre sesiones</small>
            </div>
          </div>

          <div className="row wrap" style={{ marginTop: 14 }}>
            <Button
              variant="primary"
              icon="refresh"
              onClick={flush}
              disabled={syncing || !online}
            >
              {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
            </Button>
            <Button variant="ghost" icon="download" onClick={resyncAll} disabled={syncing || !online}>
              Volver a bajar todo
            </Button>
            <span className="muted" style={{ fontSize: 12 }}>
              {pending === 0
                ? 'No hay cambios locales pendientes.'
                : `${pending} ${pending === 1 ? 'operación espera' : 'operaciones esperan'} conexión.`}
            </span>
          </div>

          {lastError ? (
            <div className="banner banner--warn" style={{ marginTop: 12 }}>
              <Icon name="alert" size={18} />
              <div>
                <b>Último intento sin éxito:</b> {lastError}
              </div>
            </div>
          ) : null}

          {rejected.length ? (
            <div style={{ marginTop: 12 }}>
              <p className="field__label">Cambios que el servidor rechazó</p>
              <ul className="list">
                {rejected.slice(0, 5).map((row) => (
                  <li className="list__row" key={row.idSincronizacion}>
                    <Icon name="alert" size={16} />
                    <div>
                      <div className="list__title">
                        {row.entidad} · {row.operacion}
                      </div>
                      <div className="list__sub">
                        {row.error} ·{' '}
                        {new Date(row.fechaCreacion).toLocaleString('es-AR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="field__hint">
                Pasa, por ejemplo, si otra sucursal despachó una transferencia antes. Este
                dispositivo ya se corrigió con los datos del servidor.
              </p>
            </div>
          ) : null}

          {isOwner && migrationPending ? (
            <div className="banner banner--warn" style={{ marginTop: 12 }}>
              <Icon name="upload" size={18} />
              <div>
                <b>Este dispositivo tiene inventario cargado antes de conectar el servidor.</b>{' '}
                El servidor todavía no tiene productos. Subilo una sola vez para que lo vean
                todas las sucursales.
                <div style={{ marginTop: 8 }}>
                  <Button size="sm" icon="upload" onClick={handleMigrate} disabled={migrating || !online}>
                    {migrating ? 'Subiendo…' : 'Migrar inventario al servidor'}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          <div className="banner" style={{ marginTop: 12 }}>
            <Icon name="help" size={18} />
            <div>
              Cada venta, ajuste, caja o transferencia se guarda primero en este dispositivo y
              se sube sola al servidor (Neon Postgres) en cuanto hay conexión. El servidor
              calcula el stock y lo comparte con todas las sucursales; nada se duplica aunque
              se reenvíe.
            </div>
          </div>
        </Card>

        <PasswordCard />

        {/* ---- Almacenamiento ---- */}
        <Card>
          <CardHead
            title="Almacenamiento del dispositivo"
            subtitle="Cuánto espacio usan los datos locales"
            actions={
              <Badge tone={storage?.persisted ? 'ok' : 'warn'} icon={storage?.persisted ? 'check' : 'alert'}>
                {storage?.persisted ? 'Persistente' : 'No persistente'}
              </Badge>
            }
          />

          {storage ? (
            <>
              <div className="rank__label" style={{ marginBottom: 6 }}>
                <span>
                  {formatBytes(storage.usage)} usados de {formatBytes(storage.quota)}
                </span>
                <b>{storagePercent} %</b>
              </div>
              <div
                className="rank__track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={storagePercent}
                aria-label="Uso de almacenamiento"
              >
                <div
                  className="rank__fill"
                  style={{ width: `${Math.max(2, Math.min(100, storagePercent))}%` }}
                />
              </div>
              <p className="field__hint" style={{ marginTop: 10 }}>
                IndexedDB guarda las ventas, el stock, la caja y la cola de sincronización.
                Si el navegador no concede persistencia, puede borrar los datos cuando le
                falte espacio.
              </p>
            </>
          ) : (
            <p className="field__hint">
              Este navegador no informa el uso de almacenamiento.
            </p>
          )}

          <div className="row wrap" style={{ marginTop: 12 }}>
            <Button icon="lock" onClick={handlePersist} disabled={storageBusy}>
              {storageBusy ? 'Solicitando…' : 'Pedir almacenamiento persistente'}
            </Button>
            <Button variant="ghost" icon="refresh" onClick={refreshStorage}>
              Actualizar datos
            </Button>
          </div>
        </Card>

        {/* ---- Respaldo ---- */}
        <Card>
          <CardHead
            title="Respaldo y exportación"
            subtitle="Para mover los datos a otro dispositivo o guardar una copia"
          />

          <div className="setting-row">
            <div className="setting-row__text">
              <b>Respaldo completo (JSON)</b>
              <small>
                Incluye todas las tablas. Sirve para restaurar la app tal como está hoy.
              </small>
            </div>
            <Button icon="download" onClick={handleExportJson}>
              Exportar JSON
            </Button>
          </div>

          {isOwner ? (
          <div className="setting-row">
            <div className="setting-row__text">
              <b>Importar respaldo</b>
              <small>
                Reemplaza la copia local (no el servidor). Sirve para recuperar datos de la
                versión sin servidor y después migrarlos. Se pide escribir “IMPORTAR”.
              </small>
            </div>
            <Button
              icon="upload"
              disabled={importing}
              onClick={() => fileRef.current?.click()}
            >
              {importing ? 'Importando…' : 'Elegir archivo'}
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              onChange={(event) => handleImport(event.target.files?.[0])}
              style={{ display: 'none' }}
              aria-label="Archivo de respaldo JSON"
            />
          </div>
          ) : null}

          <div className="setting-row">
            <div className="setting-row__text">
              <b>Productos en CSV</b>
              <small>
                Se puede abrir en Excel o usar como plantilla para la carga masiva.
              </small>
            </div>
            <Button
              icon="download"
              onClick={async () => {
                const [products, categories] = await Promise.all([
                  db.productos.filter((product) => product.activo === 1).toArray(),
                  db.categorias.toArray(),
                ])
                exportProductsCsv(products, categories)
                toast({
                  kind: 'ok',
                  title: 'CSV de productos descargado',
                  message: `${products.length} productos exportados.`,
                })
              }}
            >
              Exportar CSV
            </Button>
          </div>

          <div className="setting-row">
            <div className="setting-row__text">
              <b>Ventas en CSV</b>
              <small>Una fila por venta con fecha, sucursal, medio de pago y total.</small>
            </div>
            <Button
              icon="download"
              onClick={async () => {
                const [sales, users] = await Promise.all([
                  db.ventas.toArray(),
                  db.usuarios.toArray(),
                ])
                const byId = new Map(users.map((entry) => [entry.idUsuario, entry.nombre]))
                exportSalesCsv(
                  sales.map((sale) => ({
                    ...sale,
                    nombreUsuario: byId.get(sale.idUsuario) ?? sale.idUsuario,
                  })),
                )
                toast({
                  kind: 'ok',
                  title: 'CSV de ventas descargado',
                  message: `${sales.length} ventas exportadas.`,
                })
              }}
            >
              Exportar CSV
            </Button>
          </div>
        </Card>

        {/* ---- Instalación ---- */}
        <Card>
          <CardHead
            title="Instalar CheSystem"
            subtitle="Como aplicación en el celular o la computadora"
            actions={
              installed ? (
                <Badge tone="ok" icon="check">
                  Instalada
                </Badge>
              ) : null
            }
          />

          {canInstall ? (
            <div className="banner banner--warn" style={{ marginBottom: 12 }}>
              <Icon name="install" size={18} />
              <div>
                <b>Este navegador permite instalarla ahora.</b> Queda con su propio ícono,
                pantalla completa y funciona sin conexión.
              </div>
            </div>
          ) : null}

          <div className="row wrap" style={{ marginBottom: 12 }}>
            <Button
              variant="primary"
              icon="install"
              disabled={!canInstall}
              onClick={async () => {
                const accepted = await promptInstall()
                toast(
                  accepted
                    ? {
                        kind: 'ok',
                        title: 'Instalación iniciada',
                        message: 'Seguí los pasos del navegador.',
                      }
                    : {
                        kind: 'info',
                        title: 'Instalación no completada',
                        message: 'Podés intentarlo de nuevo desde el menú del navegador.',
                      },
                )
              }}
            >
              Instalar app
            </Button>
            {!canInstall && !installed ? (
              <span className="muted" style={{ fontSize: 12 }}>
                El navegador todavía no ofreció la instalación automática.
              </span>
            ) : null}
          </div>

          <ol className="install-steps">
            {INSTALL_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>

          <p className="field__hint" style={{ marginTop: 8 }}>
            Requisito: abrir la app por HTTPS (o en localhost durante el desarrollo).
          </p>
        </Card>

        {/* ---- Datos ---- */}
        <Card>
          <CardHead
            title="Datos en este dispositivo"
            subtitle="Conteo rápido de lo que hay guardado"
          />

          {counts ? (
            <div className="table-wrap" style={{ boxShadow: 'none' }}>
              <table className="table">
                <caption className="sr-only">Cantidad de registros guardados localmente</caption>
                <tbody>
                  {countsList.map((row) => (
                    <tr key={row.label}>
                      <td>{row.label}</td>
                      <td className="r">
                        <b>{row.value}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <SkeletonCard />
          )}

          <div className="danger-zone" style={{ marginTop: 16 }}>
            <h3>Zona de riesgo</h3>
            <p>
              Vaciar el dispositivo borra todo lo cargado acá y obliga a configurar el
              sistema de nuevo. Exportá un respaldo JSON antes si querés conservarlo.
            </p>
            <Button
              variant="danger"
              icon="trash"
              onClick={handleWipe}
              disabled={wiping}
            >
              {wiping ? 'Vaciando…' : 'Vaciar datos locales'}
            </Button>
          </div>
        </Card>
      </div>

      {/* ---- Información de la app ---- */}
      <Card style={{ marginTop: 16 }}>
        <CardHead
          title="Acerca de CheSystem"
          subtitle="Sistema de ventas para las dos sucursales de Che Salame"
        />
        <div className="grid grid--2">
          <div className="list">
            <div className="list__row">
              <Icon name="store" size={18} />
              <div>
                <div className="list__title">Versión {APP_VERSION}</div>
                <div className="list__sub">
                  Esquema local IndexedDB v{SCHEMA_VERSION} · espejo de Postgres
                </div>
              </div>
            </div>
            <div className="list__row">
              <Icon name="package" size={18} />
              <div>
                <div className="list__title">Identificador del dispositivo</div>
                <div className="list__sub" style={{ fontFamily: 'monospace' }}>
                  {deviceId}
                </div>
              </div>
            </div>
            <div className="list__row">
              <Icon name="shield" size={18} />
              <div>
                <div className="list__title">Privacidad</div>
                <div className="list__sub">
                  Los datos quedan en este navegador. No se envía nada a un servidor
                  todavía.
                </div>
              </div>
            </div>
          </div>

          <div className="list">
            <div className="list__row">
              <Icon name="receipt" size={18} />
              <div>
                <div className="list__title">Formato del dinero</div>
                <div className="list__sub">
                  Todos los importes se guardan en centavos (enteros) y se muestran en
                  pesos argentinos con dos decimales.
                </div>
              </div>
            </div>
            <div className="list__row">
              <Icon name="clock" size={18} />
              <div>
                <div className="list__title">Fechas</div>
                <div className="list__sub">
                  Se guardan como epoch en milisegundos para poder ordenar e indexar sin
                  ambigüedades.
                </div>
              </div>
            </div>
            <div className="list__row">
              <Icon name="help" size={18} />
              <div>
                <div className="list__title">¿Algo no coincide?</div>
                <div className="list__sub">
                  Los totales de caja se recalculan desde las ventas y los movimientos
                  guardados. Si una diferencia no cierra, revisá el historial y la
                  auditoría antes de tocar los datos.
                </div>
              </div>
            </div>
          </div>
        </div>
      </Card>
    </>
  )
}

/* -------------------------------------------------------------------------
   Cambio de la propia contraseña (requiere conexión)
   ------------------------------------------------------------------------- */
function PasswordCard() {
  const { toast } = useToast()
  const { online } = useSync()
  const [actual, setActual] = useState('')
  const [nueva, setNueva] = useState('')
  const [repetir, setRepetir] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    if (nueva.length < 8) return setError('La nueva contraseña tiene que tener al menos 8 caracteres.')
    if (nueva !== repetir) return setError('Las contraseñas nuevas no coinciden.')
    setBusy(true)
    try {
      await apiChangePassword(actual, nueva)
      setActual('')
      setNueva('')
      setRepetir('')
      toast({
        kind: 'ok',
        title: 'Contraseña cambiada',
        message: 'La próxima vez que ingreses usá la nueva.',
      })
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHead title="Mi contraseña" subtitle="Cambiala si creés que alguien más la conoce" />
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Contraseña actual" htmlFor="pw-actual">
          <Input
            id="pw-actual"
            type="password"
            autoComplete="current-password"
            value={actual}
            onChange={(event) => setActual(event.target.value)}
          />
        </Field>
        <div className="form-row">
          <Field label="Nueva contraseña" htmlFor="pw-nueva" hint="Mínimo 8 caracteres.">
            <Input
              id="pw-nueva"
              type="password"
              autoComplete="new-password"
              value={nueva}
              onChange={(event) => setNueva(event.target.value)}
            />
          </Field>
          <Field label="Repetir nueva" htmlFor="pw-repetir">
            <Input
              id="pw-repetir"
              type="password"
              autoComplete="new-password"
              value={repetir}
              onChange={(event) => setRepetir(event.target.value)}
            />
          </Field>
        </div>
        {error ? (
          <p className="field__error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="row wrap">
          <Button type="submit" variant="primary" icon="lock" disabled={busy || !online}>
            {busy ? 'Guardando…' : 'Cambiar contraseña'}
          </Button>
          {!online ? <span className="muted">Necesita conexión a Internet.</span> : null}
        </div>
      </form>
    </Card>
  )
}
