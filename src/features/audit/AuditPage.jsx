import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'

import PageHeader from '../../components/PageHeader.jsx'
import Icon from '../../components/Icon.jsx'
import Button from '../../components/ui/Button.jsx'
import { Card } from '../../components/ui/Card.jsx'
import EmptyState from '../../components/ui/EmptyState.jsx'
import { Select, SearchInput } from '../../components/ui/Field.jsx'
import { SkeletonCard } from '../../components/ui/Skeleton.jsx'
import { db } from '../../lib/db.js'
import { fmtDateTime, fmtDate, fmtTime } from '../../lib/format.js'
import { AUDIT_TYPES, roleLabel } from '../../lib/constants.js'
import { downloadText } from '../../lib/backup.js'

const TONE = {
  sesion: 'neutral',
  venta: 'ok',
  stock: 'info',
  precio: 'warn',
  transferencia: 'info',
  caja: 'pri',
  usuario: 'neutral',
}

function exportAuditCsv(rows) {
  const header = ['fechaCreacion', 'nombreUsuario', 'rol', 'idSucursal', 'tipo', 'texto']
  const lines = rows.map((row) =>
    [
      new Date(row.fechaCreacion).toISOString(),
      row.nombreUsuario,
      row.rol,
      row.idSucursal ?? '',
      row.tipo,
      row.texto,
    ]
      .map((value) => `"${String(value).replace(/"/g, '""')}"`)
      .join(','),
  )
  downloadText(
    [header.join(','), ...lines].join('\n'),
    'chesystem-auditoria.csv',
    'text/csv;charset=utf-8',
  )
}

export default function AuditPage() {
  const data = useLiveQuery(async () => {
    const [entries, branches] = await Promise.all([
      db.auditoria.toArray(),
      db.sucursales.toArray(),
    ])
    return { entries, branches }
  }, [])

  const [type, setType] = useState('all')
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(80)

  const view = useMemo(() => {
    if (!data) return null

    const branchesById = new Map(data.branches.map((branch) => [branch.idSucursal, branch]))
    const query = search.trim().toLowerCase()

    const rows = data.entries
      .filter((entry) => {
        if (type !== 'all' && entry.tipo !== type) return false
        if (!query) return true
        return `${entry.nombreUsuario} ${entry.texto} ${roleLabel(entry.rol)}`
          .toLowerCase()
          .includes(query)
      })
      .sort((a, b) => b.fechaCreacion - a.fechaCreacion)
      .map((entry) => ({
        ...entry,
        branch: entry.idSucursal ? branchesById.get(entry.idSucursal) : null,
      }))

    const counts = data.entries.reduce((acc, entry) => {
      acc[entry.tipo] = (acc[entry.tipo] ?? 0) + 1
      return acc
    }, {})

    return { rows, counts, total: data.entries.length }
  }, [data, type, search])

  if (!view) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Registro de auditoría</h1>
          </div>
        </div>
        <SkeletonCard />
      </>
    )
  }

  const shown = view.rows.slice(0, limit)

  return (
    <>
      <PageHeader
        title="Registro de auditoría"
        subtitle="Quién hizo qué, cuándo y en qué sucursal. Los registros no se pueden editar ni borrar desde el sistema."
        actions={
          <Button
            icon="download"
            onClick={() => exportAuditCsv(view.rows)}
            disabled={!view.rows.length}
          >
            Exportar CSV
          </Button>
        }
      />

      <div className="banner" style={{ marginBottom: 14 }}>
        <Icon name="shield" size={18} />
        <div>
          <b>{view.total} movimientos registrados en este dispositivo.</b> Cada venta,
          ajuste de stock, cambio de precio, transferencia y cierre de caja deja una huella
          con la persona que lo hizo. Es un registro de solo lectura.
        </div>
      </div>

      <div className="toolbar">
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value)
            setLimit(80)
          }}
          placeholder="Buscar por persona, rol o detalle…"
          label="Buscar en auditoría"
        />

        <Select
          aria-label="Filtrar por tipo de movimiento"
          value={type}
          onChange={(event) => {
            setType(event.target.value)
            setLimit(80)
          }}
          style={{ width: 'auto' }}
        >
          <option value="all">Todos los tipos ({view.total})</option>
          {Object.entries(AUDIT_TYPES).map(([value, label]) => (
            <option key={value} value={value}>
              {label} ({view.counts[value] ?? 0})
            </option>
          ))}
        </Select>
      </div>

      {view.rows.length === 0 ? (
        <Card>
          <EmptyState
            title="Sin registros con esos filtros"
            description="Probá con otro tipo de movimiento o limpiá la búsqueda."
            suggestions={[
              {
                label: 'Ver todos los movimientos',
                onClick: () => {
                  setType('all')
                  setSearch('')
                },
              },
            ]}
          />
        </Card>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 720 }}>
              <caption className="sr-only">
                Registro de auditoría: fecha, persona, sucursal, tipo y detalle
              </caption>
              <thead>
                <tr>
                  <th scope="col">Fecha y hora</th>
                  <th scope="col">Persona</th>
                  <th scope="col">Sucursal</th>
                  <th scope="col">Tipo</th>
                  <th scope="col">Detalle</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((entry) => (
                  <tr key={entry.idAuditoria}>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {fmtTime(entry.fechaCreacion)}
                      <div className="cell-sub">{fmtDate(entry.fechaCreacion)}</div>
                    </td>
                    <td>
                      <span className="cell-title">{entry.nombreUsuario}</span>
                      <div className="cell-sub">{roleLabel(entry.rol)}</div>
                    </td>
                    <td>{entry.branch?.nombreCorto ?? 'Ambas'}</td>
                    <td>
                      <span className={`badge badge--${TONE[entry.tipo] ?? 'neutral'}`}>
                        {AUDIT_TYPES[entry.tipo] ?? entry.tipo}
                      </span>
                    </td>
                    <td style={{ whiteSpace: 'normal', minWidth: 260 }}>{entry.texto}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {shown.length < view.rows.length ? (
            <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
              <Button
                variant="secondary"
                icon="chevronDown"
                onClick={() => setLimit((current) => current + 80)}
              >
                Mostrar {Math.min(80, view.rows.length - shown.length)} registros más
              </Button>
            </div>
          ) : null}

          <p className="muted" style={{ marginTop: 10, fontSize: 12 }}>
            Mostrando {shown.length} de {view.rows.length} registros ·{' '}
            <span className="kbd">solo lectura</span> · última actividad{' '}
            {view.rows.length ? fmtDateTime(view.rows[0].fechaCreacion) : '—'}.
          </p>
        </>
      )}
    </>
  )
}
