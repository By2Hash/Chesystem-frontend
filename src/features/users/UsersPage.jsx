import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'

import PageHeader from '../../components/PageHeader.jsx'
import Icon from '../../components/Icon.jsx'
import Button, { IconButton } from '../../components/ui/Button.jsx'
import { Card, CardHead } from '../../components/ui/Card.jsx'
import Badge from '../../components/ui/Badge.jsx'
import EmptyState from '../../components/ui/EmptyState.jsx'
import Modal from '../../components/ui/Modal.jsx'
import Switch from '../../components/ui/Switch.jsx'
import { Field, Input, Select } from '../../components/ui/Field.jsx'
import { SkeletonCard } from '../../components/ui/Skeleton.jsx'
import { db } from '../../lib/db.js'
import { initials, fmtDate } from '../../lib/format.js'
import {
  ROLES,
  ROLE_HELP,
  ASSIGNABLE_ROLES,
  roleLabel,
  can,
  isBranchRol,
  isOwnerRol,
} from '../../lib/constants.js'
import { saveUser, deleteUser } from '../../lib/actions.js'
import { apiListUsers } from '../../lib/api.js'
import { useAuth } from '../../state/AuthContext.jsx'
import { useToast } from '../../state/ToastContext.jsx'
import { useConfirm } from '../../state/ConfirmContext.jsx'

const PERMISSION_LABELS = {
  dashboard: 'Ver el panel de control y los reportes',
  pos: 'Registrar ventas en el punto de venta',
  caja: 'Abrir, mover y cerrar la caja',
  stock: 'Consultar el inventario de las dos sucursales',
  'stock.edit': 'Cargar productos, importar Excel, ajustar stock y precios',
  transfers: 'Solicitar, despachar y recibir transferencias',
  history: 'Ver el historial de ventas',
  'sales.cancel': 'Anular ventas',
  audit: 'Ver el registro de auditoría',
  users: 'Gestionar usuarios y roles',
  settings: 'Cambiar ajustes de este dispositivo',
}

const PERMISSION_ORDER = Object.keys(PERMISSION_LABELS)

/** Columnas de la matriz de permisos. */
const MATRIX_ROLES = ['EMPLEADO', 'DUEÑO']

export default function UsersPage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const confirm = useConfirm()

  const data = useLiveQuery(async () => {
    const [usuarios, sucursales] = await Promise.all([
      db.usuarios.toArray(),
      db.sucursales.toArray(),
    ])
    return { usuarios, sucursales }
  }, [])

  const [modal, setModal] = useState(null)

  // Al abrir la pantalla se trae la lista fresca del servidor (correos y
  // estados que haya cambiado otro dispositivo). Las cuentas que ya no
  // existen en la base también se borran de este dispositivo.
  useEffect(() => {
    let alive = true
    apiListUsers()
      .then(async ({ usuarios }) => {
        if (!alive) return
        const local = await db.usuarios.bulkGet(usuarios.map((row) => row.idUsuario))
        await db.usuarios.bulkPut(
          usuarios.map((row, index) => ({ ...row, passwordHash: local[index]?.passwordHash })),
        )
        if (!usuarios.length) return
        const vigentes = new Set(usuarios.map((row) => row.idUsuario))
        const sobran = (await db.usuarios.toArray())
          .filter((row) => !vigentes.has(row.idUsuario) && row.idUsuario !== user?.id)
          .map((row) => row.idUsuario)
        if (sobran.length) await db.usuarios.bulkDelete(sobran)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [user?.id])

  /** Solo el dueño puede borrar, y solo cuentas de empleado (nunca la propia). */
  const canDelete = (entry) =>
    can(user, 'users') && !isOwnerRol(entry.rol) && entry.idUsuario !== user?.id

  async function handleDelete(entry) {
    const ok = await confirm({
      title: `¿Eliminar la cuenta de ${entry.nombre}?`,
      description:
        'Se borra de la base de datos y la persona no va a poder volver a entrar. ' +
        'Si ya registró ventas, cajas o transferencias no se puede borrar sin perder ' +
        'el historial: en ese caso usá «Dar de baja» desde Editar.',
      confirmLabel: 'Eliminar cuenta',
      tone: 'danger',
      requireText: entry.email,
    })
    if (!ok) return
    try {
      await deleteUser({ idUsuario: entry.idUsuario })
      toast({
        kind: 'ok',
        title: 'Cuenta eliminada',
        message: `${entry.nombre} ya no existe en el sistema.`,
      })
    } catch (error) {
      toast({ kind: 'error', title: 'No se pudo eliminar', message: error.message })
    }
  }

  const view = useMemo(() => {
    if (!data) return null
    const branchesById = new Map(
      data.sucursales.map((branch) => [branch.idSucursal, branch]),
    )

    const users = data.usuarios
      .map((entry) => ({
        ...entry,
        branch: entry.idSucursalDefecto
          ? branchesById.get(entry.idSucursalDefecto)
          : null,
      }))
      .sort(
        (a, b) =>
          Number(b.activo) - Number(a.activo) ||
          a.nombre.localeCompare(b.nombre, 'es'),
      )

    const active = users.filter((entry) => entry.activo).length
    const owners = users.filter((entry) => isOwnerRol(entry.rol) && entry.activo).length

    return { users, active, owners }
  }, [data])

  if (!view) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Usuarios y sucursales</h1>
          </div>
        </div>
        <SkeletonCard />
      </>
    )
  }

  return (
    <>
      <PageHeader
        title="Usuarios y sucursales"
        subtitle="Cada persona entra con su propia cuenta y ve solo lo que su rol permite. Se terminó la cuenta compartida."
        actions={
          <Button variant="primary" icon="plus" onClick={() => setModal({ type: 'user' })}>
            Nuevo usuario
          </Button>
        }
      />

      <div className="grid grid--2" style={{ marginBottom: 16 }}>
        <Card>
          <CardHead title="Equipo" subtitle="Cuentas activas y desactivadas" />
          <div className="cash-grid">
            <div className="cash-box cash-box--hi">
              <span className="cash-box__label">Cuentas activas</span>
              <b>{view.active}</b>
              <small>{view.users.length} en total</small>
            </div>
            <div className="cash-box">
              <span className="cash-box__label">Dueños / admin</span>
              <b>{view.owners}</b>
              <small>Acceso a ambas sucursales</small>
            </div>
            <div className="cash-box">
              <span className="cash-box__label">Sucursales</span>
              <b>{data.sucursales.length}</b>
              <small>Una caja por local</small>
            </div>
          </div>
        </Card>

        <Card>
          <CardHead title="Cómo se organiza el acceso" subtitle="Reglas simples" />
          <div className="list">
            <div className="list__row">
              <Icon name="store" size={18} />
              <div>
                <div className="list__title">El empleado/a trabaja en su sucursal</div>
                <div className="list__sub">
                  Vende, cobra, carga stock y pide transferencias. Ve el stock de las dos
                  sucursales, pero no la caja de la otra.
                </div>
              </div>
            </div>
            <div className="list__row">
              <Icon name="shield" size={18} />
              <div>
                <div className="list__title">El dueño ve el consolidado</div>
                <div className="list__sub">
                  Cambia de sucursal desde la barra superior, revisa reportes y auditoría,
                  anula ventas y administra usuarios.
                </div>
              </div>
            </div>
            <div className="list__row">
              <Icon name="lock" size={18} />
              <div>
                <div className="list__title">Nadie borra su propio acceso</div>
                <div className="list__sub">
                  Solo un dueño puede dar de baja o eliminar cuentas de empleados, y el
                  cambio rige al instante en todos los dispositivos. Si la persona ya
                  vendió o movió caja, la cuenta se da de baja para conservar el historial.
                </div>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {view.users.length === 0 ? (
        <Card>
          <EmptyState
            title="Todavía no hay usuarios"
            description="Creá la primera cuenta para que el equipo pueda empezar a vender."
            action={
              <Button variant="primary" icon="plus" onClick={() => setModal({ type: 'user' })}>
                Crear usuario
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="table-wrap">
          <table className="table" style={{ minWidth: 700 }}>
            <caption className="sr-only">
              Usuarios con correo, rol, sucursal, estado y acciones
            </caption>
            <thead>
              <tr>
                <th scope="col">Persona</th>
                <th scope="col">Correo</th>
                <th scope="col">Rol</th>
                <th scope="col">Sucursal</th>
                <th scope="col" className="c">
                  Estado
                </th>
                <th scope="col">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {view.users.map((entry) => {
                const isSelf = entry.idUsuario === user?.id
                return (
                  <tr key={entry.idUsuario}>
                    <td>
                      <div className="row" style={{ gap: 9 }}>
                        <span className="avatar" aria-hidden="true">
                          {initials(entry.nombre)}
                        </span>
                        <div>
                          <span className="cell-title">{entry.nombre}</span>
                          {isSelf ? (
                            <div className="cell-sub">Vos · desde {fmtDate(entry.fechaCreacion)}</div>
                          ) : (
                            <div className="cell-sub">Desde {fmtDate(entry.fechaCreacion)}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="muted">{entry.email}</td>
                    <td>{roleLabel(entry.rol)}</td>
                    <td>{entry.branch?.nombre ?? 'Ambas sucursales'}</td>
                    <td className="c">
                      {entry.activo ? (
                        <Badge tone="ok" icon="check">
                          Activo
                        </Badge>
                      ) : (
                        <Badge tone="neutral" icon="lock">
                          Desactivado
                        </Badge>
                      )}
                    </td>
                    <td>
                      <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                        <IconButton
                          icon="edit"
                          label={`Editar ${entry.nombre}`}
                          onClick={() => setModal({ type: 'user', user: entry })}
                        />
                        {canDelete(entry) ? (
                          <IconButton
                            icon="trash"
                            label={`Eliminar ${entry.nombre}`}
                            onClick={() => handleDelete(entry)}
                          />
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <Card style={{ marginTop: 16 }}>
        <CardHead
          title="Permisos por rol"
          subtitle="Qué puede hacer cada rol dentro de CheSystem"
        />
        <div className="table-wrap" style={{ boxShadow: 'none' }}>
          <table className="table" style={{ minWidth: 420 }}>
            <caption className="sr-only">Matriz de permisos por rol</caption>
            <thead>
              <tr>
                <th scope="col">Función</th>
                {MATRIX_ROLES.map((rol) => (
                  <th scope="col" className="c" key={rol}>
                    {roleLabel(rol)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERMISSION_ORDER.map((key) => (
                <tr key={key}>
                  <td>{PERMISSION_LABELS[key]}</td>
                  {MATRIX_ROLES.map((rol) => (
                    <td className="c" key={rol}>
                      {can({ rol }, key) ? (
                        <span className="perm-yes">
                          <Icon name="check" size={14} /> Sí
                        </span>
                      ) : (
                        <span className="perm-no">No</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="field__hint" style={{ marginTop: 10 }}>
          Los permisos los valida el servidor en cada operación: aunque alguien modifique
          la app en su navegador, no puede hacer lo que su rol no permite.
        </p>
      </Card>

      {modal?.type === 'user' ? (
        <UserModal
          key={modal.user?.idUsuario ?? 'nuevo'}
          target={modal.user ?? null}
          branches={data.sucursales}
          currentUser={user}
          onClose={() => setModal(null)}
          onSubmit={async (payload) => {
            try {
              await saveUser({ data: payload })
              toast({
                kind: 'ok',
                title: payload.idUsuario ? 'Usuario actualizado' : 'Usuario creado',
                message: payload.idUsuario
                  ? `${payload.nombre} · ${roleLabel(payload.rol)}`
                  : `${payload.nombre} ya puede iniciar sesión con la contraseña elegida.`,
              })
              setModal(null)
            } catch (error) {
              toast({ kind: 'error', title: 'No se pudo guardar', message: error.message })
            }
          }}
        />
      ) : null}
    </>
  )
}

/* -------------------------------------------------------------------------
   Alta y edición de usuarios
   ------------------------------------------------------------------------- */
function UserModal({ target, branches, currentUser, onClose, onSubmit }) {
  const isNew = !target
  const isSelf = Boolean(target) && target.idUsuario === currentUser?.id

  const [nombre, setNombre] = useState(target?.nombre ?? '')
  const [email, setEmail] = useState(target?.email ?? '')
  const [rol, setRol] = useState(target?.rol ?? 'EMPLEADO')
  const [idSucursalDefecto, setIdSucursalDefecto] = useState(
    target?.idSucursalDefecto ?? branches[0]?.idSucursal ?? '',
  )
  const [password, setPassword] = useState('')
  const [active, setActive] = useState(target ? Boolean(target.activo) : true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const ownerRole = !isBranchRol(rol)

  async function submit() {
    const cleanName = nombre.trim()
    const cleanEmail = email.trim().toLowerCase()

    if (cleanName.length < 3) {
      setError('Escribí el nombre y apellido de la persona.')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setError('El correo no parece válido.')
      return
    }
    if (!ownerRole && !idSucursalDefecto) {
      setError('Elegí la sucursal donde trabaja.')
      return
    }
    if (isNew && password.length < 8) {
      setError('La contraseña tiene que tener al menos 8 caracteres.')
      return
    }
    if (!isNew && password && password.length < 8) {
      setError('Si cambiás la contraseña, tiene que tener al menos 8 caracteres.')
      return
    }

    // Correo único: el índice &email lo exige, mejor avisar antes.
    const duplicate = await db.usuarios.where('email').equals(cleanEmail).first()
    if (duplicate && duplicate.idUsuario !== target?.idUsuario) {
      setError('Ya existe una cuenta con ese correo electrónico.')
      return
    }

    setBusy(true)
    try {
      await onSubmit({
        idUsuario: target?.idUsuario,
        nombre: cleanName,
        email: cleanEmail,
        rol,
        idSucursalDefecto: ownerRole ? null : idSucursalDefecto,
        activo: isSelf ? true : active,
        password: password || undefined,
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      title={isNew ? 'Nuevo usuario' : `Editar ${target?.nombre ?? 'usuario'}`}
      subtitle={
        isNew
          ? 'La persona va a poder entrar con su correo y la contraseña que definas acá.'
          : 'Los cambios rigen al instante: el servidor valida el rol en cada operación.'
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" disabled={busy} onClick={submit}>
            {busy ? 'Guardando…' : isNew ? 'Crear usuario' : 'Guardar cambios'}
          </Button>
        </>
      }
    >
      <div className="form">
        <div className="form-row">
          <Field label="Nombre y apellido" htmlFor="user-name">
            <Input
              id="user-name"
              value={nombre}
              onChange={(event) => setNombre(event.target.value)}
              placeholder="Ej.: Ana Gómez"
              autoComplete="off"
            />
          </Field>
          <Field label="Correo electrónico" htmlFor="user-email">
            <Input
              id="user-email"
              type="email"
              inputMode="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="ana@correo.com"
              autoComplete="off"
            />
          </Field>
        </div>

        <div className="form-row">
          <Field
            label="Rol"
            htmlFor="user-role"
            hint={isSelf ? 'No podés cambiarte el rol a vos mismo.' : ROLE_HELP[rol]}
          >
            <Select
              id="user-role"
              value={rol}
              onChange={(event) => setRol(event.target.value)}
              disabled={isSelf}
            >
              {ASSIGNABLE_ROLES.map((value) => (
                <option key={value} value={value}>
                  {ROLES[value] ?? value}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="Sucursal"
            htmlFor="user-branch"
            hint={ownerRole ? 'El dueño trabaja sobre ambas sucursales.' : undefined}
          >
            <Select
              id="user-branch"
              value={ownerRole ? 'all' : idSucursalDefecto}
              onChange={(event) => setIdSucursalDefecto(event.target.value)}
              disabled={ownerRole || isSelf}
            >
              {ownerRole ? <option value="all">Ambas sucursales</option> : null}
              {branches.map((branch) => (
                <option key={branch.idSucursal} value={branch.idSucursal}>
                  {branch.nombre} · {branch.nombreCorto ?? ''}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field
          label={isNew ? 'Contraseña inicial' : 'Nueva contraseña'}
          hint={
            isNew
              ? 'Mínimo 8 caracteres. Compartila con la persona por un canal privado.'
              : 'Dejala vacía para conservar la contraseña actual.'
          }
          htmlFor="user-password"
        >
          <Input
            id="user-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={isNew ? '••••••••' : 'Sin cambios'}
          />
        </Field>

        {!isNew ? (
          <div className="setting-row">
            <div className="setting-row__text">
              <b>Cuenta activa</b>
              <small>
                {isSelf
                  ? 'No podés desactivar tu propia cuenta mientras la estás usando.'
                  : 'Al desactivarla no puede iniciar sesión, pero todo su historial se conserva.'}
              </small>
            </div>
            <Switch
              checked={isSelf ? true : active}
              onChange={setActive}
              disabled={isSelf}
              label={`Cuenta de ${target?.nombre ?? 'la persona'} activa`}
            />
          </div>
        ) : null}

        <div className="banner">
          <Icon name="help" size={18} />
          <div>
            La contraseña viaja cifrada (HTTPS) y el servidor la guarda con bcrypt: nadie,
            ni siquiera el dueño, puede leerla. Guardar requiere conexión a Internet.
          </div>
        </div>

        {error ? (
          <p className="field__error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  )
}
