import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'

import PageHeader from '../../components/PageHeader.jsx'
import Icon from '../../components/Icon.jsx'
import Button from '../../components/ui/Button.jsx'
import { Card, CardHead } from '../../components/ui/Card.jsx'
import Badge from '../../components/ui/Badge.jsx'
import EmptyState from '../../components/ui/EmptyState.jsx'
import Modal from '../../components/ui/Modal.jsx'
import { Field, Input, Textarea } from '../../components/ui/Field.jsx'
import { SkeletonCard } from '../../components/ui/Skeleton.jsx'
import { db } from '../../lib/db.js'
import { money, fmtDateTime, parseMoneyToCents } from '../../lib/format.js'
import { addCashMove, closeCash, openCash } from '../../lib/actions.js'
import { useAuth } from '../../state/AuthContext.jsx'
import { useToast } from '../../state/ToastContext.jsx'
import { useConfirm } from '../../state/ConfirmContext.jsx'

function startOfToday() {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

export default function CajaPage() {
  const { user, branchId } = useAuth()
  const { toast } = useToast()
  const confirm = useConfirm()

  const data = useLiveQuery(async () => {
    const [sucursales, sesiones, movimientos, ventas, pagos] = await Promise.all([
      db.sucursales.toArray(),
      db.cajaSesiones.toArray(),
      db.cajaMovimientos.toArray(),
      db.ventas.toArray(),
      db.pagosVenta.toArray(),
    ])
    return { sucursales, sesiones, movimientos, ventas, pagos }
  }, [])

  const [modal, setModal] = useState(null)

  const view = useMemo(() => {
    if (!data) return null

    const start = startOfToday()
    const scope =
      branchId === 'all'
        ? data.sucursales
        : data.sucursales.filter((branch) => branch.idSucursal === branchId)

    // Efectivo cobrado por venta (solo pagos en efectivo).
    const cashBySale = new Map()
    for (const payment of data.pagos) {
      if (payment.metodo !== 'EFECTIVO') continue
      cashBySale.set(
        payment.idVenta,
        (cashBySale.get(payment.idVenta) ?? 0) + payment.montoCents,
      )
    }

    const cards = scope.map((branch) => {
      const session = data.sesiones
        .filter((entry) => entry.idSucursal === branch.idSucursal && entry.estado === 'ABIERTA')
        .sort((a, b) => b.fechaApertura - a.fechaApertura)[0]

      const movements = session
        ? data.movimientos
            .filter((movement) => movement.idSesion === session.idSesion)
            .sort((a, b) => b.fechaCreacion - a.fechaCreacion)
        : []

      const cashSales = data.ventas.filter(
        (sale) =>
          sale.idSucursal === branch.idSucursal &&
          sale.estado === 'COMPLETADA' &&
          sale.fechaVenta >= start &&
          (!session || sale.fechaVenta >= session.fechaApertura) &&
          cashBySale.has(sale.idVenta),
      )

      const cashTotal = cashSales.reduce(
        (acc, sale) => acc + (cashBySale.get(sale.idVenta) ?? 0),
        0,
      )
      const ingresos = movements
        .filter((movement) => movement.tipo === 'INGRESO')
        .reduce((acc, movement) => acc + movement.montoCents, 0)
      const egresos = movements
        .filter((movement) => movement.tipo === 'EGRESO')
        .reduce((acc, movement) => acc + movement.montoCents, 0)
      const expected = session
        ? session.montoAperturaCents + cashTotal + ingresos - egresos
        : 0

      return { branch, session, movements, cashSales, cashTotal, ingresos, egresos, expected }
    })

    return { cards }
  }, [data, branchId])

  if (!view) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Caja</h1>
          </div>
        </div>
        <div className="grid grid--2">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </>
    )
  }

  async function handleClose(card, countedCents, note) {
    const ok = await confirm({
      title: '¿Cerrar la caja?',
      description: `Se va a registrar el cierre de ${card.branch.nombre} con ${money(
        countedCents,
      )} contados y ${money(card.expected)} esperados. Después hay que abrir una caja nueva para seguir vendiendo.`,
      confirmLabel: 'Cerrar caja',
      tone: 'danger',
      requireText: card.branch.nombre,
    })
    if (!ok) return

    try {
      await closeCash({
        user,
        session: card.session,
        countedCents,
        expectedCents: card.expected,
        note,
      })
      toast({
        kind: 'ok',
        title: 'Caja cerrada',
        message: `${card.branch.nombre} · diferencia ${money(countedCents - card.expected)}`,
      })
      setModal(null)
    } catch (error) {
      toast({ kind: 'error', title: 'No se pudo cerrar', message: error.message })
    }
  }

  return (
    <>
      <PageHeader
        title="Caja en efectivo"
        subtitle="Abrí la caja al empezar el día, registrá ingresos y egresos y cerrala contando los billetes."
      />

      {view.cards.length === 0 ? (
        <Card>
          <EmptyState
            title="No hay sucursales para mostrar"
            description="Revisá la configuración de sucursales."
          />
        </Card>
      ) : (
        <div className="grid grid--2">
          {view.cards.map((card) => (
            <Card key={card.branch.idSucursal}>
              <CardHead
                title={card.branch.nombre}
                subtitle={
                  card.session
                    ? `Abierta ${fmtDateTime(card.session.fechaApertura)} · ${card.branch.nombreCorto ?? ''}`
                    : `Cerrada · ${card.branch.nombreCorto ?? ''}`
                }
                actions={
                  card.session ? (
                    <Badge tone="ok" icon="check">
                      Abierta
                    </Badge>
                  ) : (
                    <Badge tone="neutral" icon="lock">
                      Cerrada
                    </Badge>
                  )
                }
              />

              {card.session ? (
                <>
                  <div className="cash-grid">
                    <div className="cash-box cash-box--hi">
                      <span className="cash-box__label">Efectivo esperado</span>
                      <b>{money(card.expected)}</b>
                      <small>Apertura {money(card.session.montoAperturaCents)}</small>
                    </div>
                    <div className="cash-box">
                      <span className="cash-box__label">Ventas en efectivo</span>
                      <b>{money(card.cashTotal)}</b>
                      <small>
                        {card.cashSales.length}{' '}
                        {card.cashSales.length === 1 ? 'venta' : 'ventas'}
                      </small>
                    </div>
                    <div className="cash-box">
                      <span className="cash-box__label">Ingresos − egresos</span>
                      <b>{money(card.ingresos - card.egresos)}</b>
                      <small>
                        {money(card.ingresos)} / {money(card.egresos)}
                      </small>
                    </div>
                  </div>

                  <div className="row wrap" style={{ marginTop: 14 }}>
                    <Button
                      size="sm"
                      icon="arrowUp"
                      onClick={() => setModal({ type: 'move', kind: 'INGRESO', card })}
                    >
                      Ingreso
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon="arrowDown"
                      onClick={() => setModal({ type: 'move', kind: 'EGRESO', card })}
                    >
                      Egreso
                    </Button>
                    <span className="spacer" />
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setModal({ type: 'close', card })}
                    >
                      Cerrar caja
                    </Button>
                  </div>

                  {card.movements.length ? (
                    <div className="movs">
                      {card.movements.slice(0, 6).map((movement) => (
                        <div
                          className={`mov ${movement.tipo === 'INGRESO' ? 'mov--in' : 'mov--out'}`}
                          key={movement.idMovimiento}
                        >
                          <Icon
                            name={movement.tipo === 'INGRESO' ? 'arrowUp' : 'arrowDown'}
                            size={14}
                          />
                          <span className="mov__text">
                            {movement.nota ||
                              (movement.tipo === 'INGRESO' ? 'Ingreso' : 'Egreso')}
                            <span className="muted">
                              {' '}
                              · {fmtDateTime(movement.fechaCreacion)}
                            </span>
                          </span>
                          <span className="mov__amount">
                            {movement.tipo === 'INGRESO' ? '+' : '−'}{' '}
                            {money(movement.montoCents)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="field__hint" style={{ marginTop: 12 }}>
                      Todavía no hay ingresos ni egresos en esta caja.
                    </p>
                  )}
                </>
              ) : (
                <EmptyState
                  compact
                  title="La caja está cerrada"
                  description="Abrila con el efectivo inicial para empezar a registrar movimientos."
                  action={
                    <Button
                      variant="primary"
                      icon="lock"
                      onClick={() => setModal({ type: 'open', card })}
                    >
                      Abrir caja
                    </Button>
                  }
                />
              )}
            </Card>
          ))}
        </div>
      )}

      {modal?.type === 'open' ? (
        <OpenCashModal
          card={modal.card}
          onClose={() => setModal(null)}
          onSubmit={async (openingCents) => {
            try {
              await openCash({ user, branchId: modal.card.branch.idSucursal, openingCents })
              toast({
                kind: 'ok',
                title: 'Caja abierta',
                message: `${modal.card.branch.nombre} · ${money(openingCents)} iniciales`,
              })
              setModal(null)
            } catch (error) {
              toast({ kind: 'error', title: 'No se pudo abrir', message: error.message })
            }
          }}
        />
      ) : null}

      {modal?.type === 'move' ? (
        <MoveCashModal
          kind={modal.kind}
          card={modal.card}
          onClose={() => setModal(null)}
          onSubmit={async (amountCents, note) => {
            try {
              await addCashMove({
                user,
                session: modal.card.session,
                kind: modal.kind,
                amountCents,
                note,
              })
              toast({
                kind: 'ok',
                title: 'Movimiento registrado',
                message: `${modal.kind === 'INGRESO' ? 'Ingreso' : 'Egreso'} de ${money(amountCents)}`,
              })
              setModal(null)
            } catch (error) {
              toast({ kind: 'error', title: 'No se pudo registrar', message: error.message })
            }
          }}
        />
      ) : null}

      {modal?.type === 'close' ? (
        <CloseCashModal
          card={modal.card}
          onClose={() => setModal(null)}
          onSubmit={(countedCents, note) => handleClose(modal.card, countedCents, note)}
        />
      ) : null}
    </>
  )
}

function OpenCashModal({ card, onClose, onSubmit }) {
  const [amount, setAmount] = useState('')

  const cents = parseMoneyToCents(amount)

  return (
    <Modal
      open
      title="Abrir caja"
      subtitle={card ? `${card.branch.nombre} · ${card.branch.nombreCorto ?? ''}` : ''}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" disabled={cents <= 0} onClick={() => onSubmit(cents)}>
            Abrir con {money(cents)}
          </Button>
        </>
      }
    >
      <div className="form">
        <Field
          label="Efectivo inicial"
          hint="Contá el fondo de cambio con el que arranca la jornada."
          htmlFor="open-amount"
        >
          <Input
            id="open-amount"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0,00"
          />
        </Field>
      </div>
    </Modal>
  )
}

function MoveCashModal({ kind, card, onClose, onSubmit }) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')

  const cents = parseMoneyToCents(amount)
  const isIncome = kind === 'INGRESO'

  return (
    <Modal
      open
      title={isIncome ? 'Registrar ingreso' : 'Registrar egreso'}
      subtitle={card ? card.branch.nombre : ''}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant={isIncome ? 'primary' : 'danger'}
            disabled={cents <= 0}
            onClick={() => onSubmit(cents, note.trim())}
          >
            {isIncome ? 'Sumar a la caja' : 'Sacar de la caja'}
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Monto" htmlFor="move-amount">
          <Input
            id="move-amount"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0,00"
          />
        </Field>
        <Field
          label="Motivo"
          hint={isIncome ? 'Ej.: fondo extra, cobro pendiente.' : 'Ej.: compra de insumos, cambio para el mostrador.'}
          htmlFor="move-note"
        >
          <Textarea
            id="move-note"
            rows={2}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Opcional"
          />
        </Field>
      </div>
    </Modal>
  )
}

function CloseCashModal({ card, onClose, onSubmit }) {
  const [counted, setCounted] = useState('')
  const [note, setNote] = useState('')

  const countedCents = parseMoneyToCents(counted)
  const difference = countedCents - (card?.expected ?? 0)

  return (
    <Modal
      open
      title="Cerrar caja"
      subtitle={card ? `${card.branch.nombre} · esperado ${money(card.expected)}` : ''}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            disabled={!counted}
            onClick={() => onSubmit(countedCents, note.trim())}
          >
            Registrar cierre
          </Button>
        </>
      }
    >
      <div className="form">
        <Field
          label="Efectivo contado"
          hint="Ingresá el total de billetes y monedas que hay en la caja."
          htmlFor="close-counted"
        >
          <Input
            id="close-counted"
            inputMode="decimal"
            value={counted}
            onChange={(event) => setCounted(event.target.value)}
            placeholder="0,00"
          />
        </Field>

        <div className="cash-grid">
          <div className="cash-box">
            <span className="cash-box__label">Esperado</span>
            <b>{money(card?.expected ?? 0)}</b>
          </div>
          <div className="cash-box">
            <span className="cash-box__label">Contado</span>
            <b>{money(countedCents)}</b>
          </div>
          <div className="cash-box cash-box--hi">
            <span className="cash-box__label">Diferencia</span>
            <b style={{ color: difference === 0 ? 'var(--ok-ink)' : 'var(--crit-ink)' }}>
              {money(difference)}
            </b>
          </div>
        </div>

        {difference !== 0 && counted ? (
          <div className="banner banner--warn">
            <Icon name="alert" size={18} />
            <div>
              {difference > 0
                ? 'Hay más efectivo del esperado. Revisá si falta registrar una venta o un ingreso.'
                : 'Falta efectivo respecto de lo esperado. Dejá una nota explicando la diferencia.'}
            </div>
          </div>
        ) : null}

        <Field label="Nota del cierre" htmlFor="close-note">
          <Textarea
            id="close-note"
            rows={2}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Opcional"
          />
        </Field>
      </div>
    </Modal>
  )
}
