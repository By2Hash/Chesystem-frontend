import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'

import PageHeader from '../../components/PageHeader.jsx'
import Icon from '../../components/Icon.jsx'
import Button from '../../components/ui/Button.jsx'
import { Card } from '../../components/ui/Card.jsx'
import { TransferBadge } from '../../components/ui/Badge.jsx'
import EmptyState from '../../components/ui/EmptyState.jsx'
import Modal from '../../components/ui/Modal.jsx'
import { Field, Input, Select } from '../../components/ui/Field.jsx'
import { SkeletonCard } from '../../components/ui/Skeleton.jsx'
import { db } from '../../lib/db.js'
import { money, fmtDateTime } from '../../lib/format.js'
import { TRANSFER_STATUS } from '../../lib/constants.js'
import {
  createTransfer,
  dispatchTransfer,
  receiveTransfer,
  rejectTransfer,
} from '../../lib/actions.js'
import { useAuth } from '../../state/AuthContext.jsx'
import { useToast } from '../../state/ToastContext.jsx'
import { useConfirm } from '../../state/ConfirmContext.jsx'

const STEPS = ['PENDIENTE', 'EN_TRANSITO', 'COMPLETADA']

export default function TransfersPage() {
  const { user, branchId } = useAuth()
  const { toast } = useToast()
  const confirm = useConfirm()
  const [searchParams, setSearchParams] = useSearchParams()

  const data = useLiveQuery(async () => {
    const [transferencias, detalles, eventos, productos, sucursales, usuarios] =
      await Promise.all([
        db.transferencias.toArray(),
        db.detalleTransferencias.toArray(),
        db.transferenciasEventos.toArray(),
        db.productos.toArray(),
        db.sucursales.toArray(),
        db.usuarios.toArray(),
      ])
    return { transferencias, detalles, eventos, productos, sucursales, usuarios }
  }, [])

  const [selectedId, setSelectedId] = useState(null)
  const wantsNew = searchParams.get('nuevo') === '1'
  const [creating, setCreating] = useState(wantsNew)
  const [initialProduct] = useState(() => searchParams.get('producto'))
  const [initialDestination] = useState(() => searchParams.get('destino'))

  const myBranch = user?.branchId ?? (branchId === 'all' ? null : branchId)

  // Limpia la URL: los datos iniciales ya quedaron en el estado del formulario.
  useEffect(() => {
    if (wantsNew) setSearchParams({}, { replace: true })
  }, [wantsNew, setSearchParams])

  const view = useMemo(() => {
    if (!data) return null

    const productsById = new Map(data.productos.map((product) => [product.idProducto, product]))
    const branchesById = new Map(data.sucursales.map((branch) => [branch.idSucursal, branch]))
    const detailByTransfer = new Map(
      data.detalles.map((detail) => [detail.idTransferencia, detail]),
    )

    const transfers = data.transferencias
      .map((transfer) => {
        const detail = detailByTransfer.get(transfer.idTransferencia) ?? null
        return {
          ...transfer,
          detail,
          product: detail ? productsById.get(detail.idProducto) : null,
          from: branchesById.get(transfer.idSucursalOrigen),
          to: branchesById.get(transfer.idSucursalDestino),
          qty: detail?.cantidad ?? 0,
          receivedQty: detail?.cantidadRecibida ?? null,
          events: data.eventos
            .filter((event) => event.idTransferencia === transfer.idTransferencia)
            .sort((a, b) => a.fechaCreacion - b.fechaCreacion),
        }
      })
      .sort((a, b) => b.fechaEnvio - a.fechaEnvio)

    const needsAction = transfers.filter((transfer) => {
      if (transfer.estado === 'PENDIENTE') {
        return !myBranch || transfer.idSucursalOrigen === myBranch
      }
      if (transfer.estado === 'EN_TRANSITO') {
        return !myBranch || transfer.idSucursalDestino === myBranch
      }
      return false
    })

    return { transfers, needsAction, productsById, branchesById }
  }, [data, myBranch])

  if (!view) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Transferencias</h1>
          </div>
        </div>
        <SkeletonCard />
      </>
    )
  }

  const selected =
    view.transfers.find((transfer) => transfer.idTransferencia === selectedId) ?? null

  const canDispatch = (transfer) =>
    Boolean(user) && (user.role === 'dueno' || myBranch === transfer.idSucursalOrigen)
  const canReceive = (transfer) =>
    Boolean(user) && (user.role === 'dueno' || myBranch === transfer.idSucursalDestino)

  return (
    <>
      <PageHeader
        title="Transferencias entre sucursales"
        subtitle="Cada traslado queda registrado: quién lo pidió, quién lo despachó, quién lo recibió y cuándo."
        actions={
          <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
            Nueva solicitud
          </Button>
        }
      />

      {view.needsAction.length ? (
        <div className="banner banner--warn" style={{ marginBottom: 14 }}>
          <Icon name="bell" size={18} />
          <div>
            <b>
              {view.needsAction.length}{' '}
              {view.needsAction.length === 1 ? 'pedido espera' : 'pedidos esperan'} tu
              acción{myBranch ? '' : ' (vista consolidada)'}.
            </b>
            <div style={{ marginTop: 8 }}>
              <Button
                size="sm"
                onClick={() => setSelectedId(view.needsAction[0].idTransferencia)}
              >
                Ver el primero
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {view.transfers.length === 0 ? (
        <Card>
          <EmptyState
            title="Sin transferencias"
            description="Cuando pidas un traslado entre sucursales va a aparecer acá."
            action={
              <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
                Nueva solicitud
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="table-wrap">
          <table className="table" style={{ minWidth: 720 }}>
            <caption className="sr-only">Transferencias entre sucursales</caption>
            <thead>
              <tr>
                <th scope="col">N.º</th>
                <th scope="col">Producto</th>
                <th scope="col" className="r">
                  Cant.
                </th>
                <th scope="col">Origen → Destino</th>
                <th scope="col">Solicitó</th>
                <th scope="col" className="c">
                  Estado
                </th>
                <th scope="col">
                  <span className="sr-only">Detalle</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {view.transfers.map((transfer) => {
                const first = transfer.events[0]
                const requester = data.usuarios.find((entry) => entry.idUsuario === first?.idUsuario)
                return (
                  <tr
                    key={transfer.idTransferencia}
                    className="is-clickable"
                    tabIndex={0}
                    onClick={() => setSelectedId(transfer.idTransferencia)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        setSelectedId(transfer.idTransferencia)
                      }
                    }}
                  >
                    <td>
                      <span className="cell-title">{transfer.codigo}</span>
                    </td>
                    <td>{transfer.product?.nombre ?? 'Producto eliminado'}</td>
                    <td className="r">{transfer.qty}</td>
                    <td>
                      <span className="cell-title" style={{ fontWeight: 550 }}>
                        {transfer.from?.nombreCorto ?? '—'} → {transfer.to?.nombreCorto ?? '—'}
                      </span>
                    </td>
                    <td>
                      {requester?.nombre ?? 'Sistema'}
                      <div className="cell-sub">{fmtDateTime(transfer.fechaEnvio)}</div>
                    </td>
                    <td className="c">
                      <TransferBadge status={transfer.estado} />
                    </td>
                    <td className="r muted" style={{ whiteSpace: 'nowrap' }}>
                      Ver detalle
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {selected ? (
        <TransferDetail
          key={selected.idTransferencia}
          transfer={selected}
          onClose={() => setSelectedId(null)}
          canDispatch={canDispatch(selected)}
          canReceive={canReceive(selected)}
          users={data.usuarios}
          onDispatch={async (transfer) => {
            try {
              await dispatchTransfer({ user, idTransferencia: transfer.idTransferencia })
              toast({
                kind: 'ok',
                title: 'Transferencia despachada',
                message: `${transfer.codigo} salió de ${transfer.from?.nombre}.`,
              })
            } catch (error) {
              toast({ kind: 'error', title: 'No se pudo despachar', message: error.message })
            }
          }}
          onReceive={async (transfer, receivedQty) => {
            try {
              await receiveTransfer({
                user,
                idTransferencia: transfer.idTransferencia,
                receivedQty,
              })
              toast({
                kind: 'ok',
                title: 'Recepción confirmada',
                message: `${receivedQty} de ${transfer.qty} u. de ${transfer.product?.nombre}.`,
              })
            } catch (error) {
              toast({ kind: 'error', title: 'No se pudo recibir', message: error.message })
            }
          }}
          onReject={async (transfer) => {
            const ok = await confirm({
              title: 'Cancelar transferencia',
              description: `La solicitud ${transfer.codigo} de ${transfer.product?.nombre} va a quedar cancelada y el stock no se mueve.`,
              confirmLabel: 'Cancelar',
              tone: 'danger',
              requireText: transfer.codigo,
            })
            if (!ok) return
            try {
              await rejectTransfer({
                user,
                idTransferencia: transfer.idTransferencia,
                note: 'Cancelada por falta de stock',
              })
              toast({ kind: 'warn', title: 'Transferencia cancelada', message: transfer.codigo })
            } catch (error) {
              toast({ kind: 'error', title: 'No se pudo cancelar', message: error.message })
            }
          }}
        />
      ) : null}

      {creating ? (
        <NewTransferModal
          products={data.productos.filter((product) => product.activo === 1)}
          branches={data.sucursales}
          initialProduct={initialProduct}
          initialDestination={initialDestination}
          defaultBranch={myBranch}
          onClose={() => setCreating(false)}
          onSubmit={async (payload) => {
            try {
              const id = await createTransfer({
                user,
                productId: payload.productId,
                qty: payload.qty,
                fromBranch: payload.fromBranch,
                toBranch: payload.toBranch,
              })
              setCreating(false)
              toast({
                kind: 'ok',
                title: 'Solicitud creada',
                message: 'La sucursal de origen ya puede despacharla.',
              })
              setSelectedId(id)
            } catch (error) {
              toast({ kind: 'error', title: 'No se pudo crear', message: error.message })
            }
          }}
        />
      ) : null}
    </>
  )
}

/* -------------------------------------------------------------------------
   Detalle y acciones
   ------------------------------------------------------------------------- */
function TransferDetail({
  transfer,
  onClose,
  canDispatch,
  canReceive,
  users,
  onDispatch,
  onReceive,
  onReject,
}) {
  const [receivedQty, setReceivedQty] = useState(() => String(transfer?.qty ?? ''))

  if (!transfer) return null

  const userById = new Map(users.map((entry) => [entry.idUsuario, entry]))
  const showCancelled = transfer.estado === 'CANCELADA'

  const actions = []

  if (transfer.estado === 'PENDIENTE') {
    actions.push(
      <Button
        key="dispatch"
        variant="primary"
        disabled={!canDispatch}
        onClick={() => onDispatch(transfer)}
      >
        Aprobar y despachar
      </Button>,
      <Button
        key="reject"
        variant="danger"
        disabled={!canDispatch}
        onClick={() => onReject(transfer)}
      >
        Cancelar
      </Button>,
    )
  }

  if (transfer.estado === 'EN_TRANSITO') {
    actions.push(
      <div key="receive" className="row" style={{ width: '100%', alignItems: 'flex-end' }}>
        <Field label="Cantidad recibida" htmlFor="receive-qty" className="field">
          <Input
            id="receive-qty"
            inputMode="numeric"
            value={receivedQty}
            onChange={(event) => setReceivedQty(event.target.value)}
            disabled={!canReceive}
            style={{ width: 130 }}
          />
        </Field>
        <Button
          variant="primary"
          disabled={!canReceive || Number(receivedQty) < 0}
          onClick={() => onReceive(transfer, Number.parseInt(receivedQty, 10) || 0)}
        >
          Confirmar recepción
        </Button>
      </div>,
    )
  }

  return (
    <Modal
      open
      wide
      title={`${transfer.codigo} · ${transfer.product?.nombre ?? 'Producto'}`}
      subtitle={`${transfer.qty} u. · ${transfer.from?.nombre ?? '—'} → ${transfer.to?.nombre ?? '—'}`}
      onClose={onClose}
      footer={
        <>
          {transfer.estado === 'PENDIENTE' && !canDispatch ? (
            <span className="muted" style={{ fontSize: 12, marginRight: 'auto' }}>
              Lo despacha la empleada de {transfer.from?.nombre}.
            </span>
          ) : null}
          {transfer.estado === 'EN_TRANSITO' && !canReceive ? (
            <span className="muted" style={{ fontSize: 12, marginRight: 'auto' }}>
              Lo recibe la empleada de {transfer.to?.nombre}.
            </span>
          ) : null}
          {actions}
          <Button variant="secondary" onClick={onClose}>
            Cerrar
          </Button>
        </>
      }
    >
      <div className="row wrap" style={{ marginBottom: 12 }}>
        <TransferBadge status={transfer.estado} />
        <span className="muted" style={{ fontSize: 12 }}>
          Solicitada el {fmtDateTime(transfer.fechaEnvio)}
        </span>
      </div>

      {transfer.estado === 'COMPLETADA' &&
      transfer.receivedQty !== null &&
      transfer.receivedQty !== transfer.qty ? (
        <div className="banner banner--warn" style={{ marginBottom: 12 }}>
          <Icon name="alert" size={18} />
          <div>
            Llegaron {transfer.receivedQty} de {transfer.qty} u. La diferencia quedó
            registrada en auditoría.
          </div>
        </div>
      ) : null}

      <ol className="tl">
        {STEPS.map((step) => {
          const event = transfer.events.find((entry) => entry.estado === step)
          const done = Boolean(event)
          return (
            <li key={step} className={done ? 'done' : 'pend'}>
              <b>{TRANSFER_STATUS[step]}</b>
              {event ? (
                <div>
                  {userById.get(event.idUsuario)?.nombre ?? 'Sistema'} ·{' '}
                  {fmtDateTime(event.fechaCreacion)}
                  {event.nota ? ` · ${event.nota}` : ''}
                </div>
              ) : (
                <div>Todavía no ocurrió</div>
              )}
            </li>
          )
        })}

        {showCancelled ? (
          <li className="rejected">
            <b>Cancelada</b>
            <div>
              {(() => {
                const event = transfer.events[transfer.events.length - 1]
                return `${userById.get(event?.idUsuario)?.nombre ?? 'Sistema'} · ${
                  event?.nota ?? 'Sin motivo'
                }`
              })()}
            </div>
          </li>
        ) : null}
      </ol>
    </Modal>
  )
}

/* -------------------------------------------------------------------------
   Nueva solicitud
   ------------------------------------------------------------------------- */
function NewTransferModal({
  products,
  branches,
  initialProduct,
  initialDestination,
  defaultBranch,
  onClose,
  onSubmit,
}) {
  const [productId, setProductId] = useState(initialProduct ?? products[0]?.idProducto ?? '')
  const [destination, setDestination] = useState(
    initialDestination ??
      defaultBranch ??
      branches[1]?.idSucursal ??
      branches[0]?.idSucursal ??
      '',
  )
  const [qty, setQty] = useState('1')
  const [error, setError] = useState('')

  // Se lee en vivo: si el stock cambia mientras el formulario está abierto,
  // la validación usa el valor más reciente.
  const stockRows = useLiveQuery(() => db.inventarios.toArray(), [], [])

  const product = products.find((entry) => entry.idProducto === productId)
  const fromBranch = branches.find((branch) => branch.idSucursal !== destination)
  const stockAtOrigin =
    stockRows.find(
      (row) => row.idProducto === productId && row.idSucursal === fromBranch?.idSucursal,
    )?.stockActual ?? 0
  const stockAtDestination =
    stockRows.find(
      (row) => row.idProducto === productId && row.idSucursal === destination,
    )?.stockActual ?? 0

  const quantity = Number.parseInt(qty, 10) || 0

  function submit() {
    if (!product) {
      setError('Elegí un producto.')
      return
    }
    if (!fromBranch || fromBranch.idSucursal === destination) {
      setError('La sucursal de origen y destino tienen que ser distintas.')
      return
    }
    if (quantity < 1) {
      setError('La cantidad tiene que ser 1 o más.')
      return
    }
    if (quantity > stockAtOrigin) {
      setError(
        `${fromBranch.nombre} solo tiene ${stockAtOrigin} u. de este producto.`,
      )
      return
    }
    onSubmit({
      productId,
      qty: quantity,
      fromBranch: fromBranch.idSucursal,
      toBranch: destination,
    })
  }

  return (
    <Modal
      open
      title="Nueva solicitud de traslado"
      subtitle="El stock sale de una sucursal cuando se despacha y entra en la otra al confirmar la recepción."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={submit}>
            Solicitar traslado
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Producto" htmlFor="transfer-product">
          <Select
            id="transfer-product"
            value={productId}
            onChange={(event) => setProductId(event.target.value)}
          >
            {products.map((entry) => (
              <option key={entry.idProducto} value={entry.idProducto}>
                {entry.nombre}
              </option>
            ))}
          </Select>
        </Field>

        <div className="form-row">
          <Field label="Lo necesita" htmlFor="transfer-destination">
            <Select
              id="transfer-destination"
              value={destination}
              onChange={(event) => setDestination(event.target.value)}
            >
              {branches.map((branch) => (
                <option key={branch.idSucursal} value={branch.idSucursal}>
                  {branch.nombre} · {branch.nombreCorto ?? ''}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Cantidad" htmlFor="transfer-qty">
            <Input
              id="transfer-qty"
              inputMode="numeric"
              value={qty}
              onChange={(event) => setQty(event.target.value)}
            />
          </Field>
        </div>

        {fromBranch && product ? (
          <div className="banner">
            <Icon name="swap" size={18} />
            <div>
              Sale de <b>{fromBranch.nombre}</b>, que tiene <b>{stockAtOrigin} u.</b>.{' '}
              {branches.find((branch) => branch.idSucursal === destination)?.nombre} tiene{' '}
              {stockAtDestination} u. Precio de referencia: {money(product.precioVentaCents)}.
            </div>
          </div>
        ) : null}

        {error ? (
          <p className="field__error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  )
}
