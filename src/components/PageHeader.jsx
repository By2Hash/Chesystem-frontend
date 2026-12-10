/**
 * Encabezado de pantalla: título, bajada y acciones.
 * En móvil las acciones bajan debajo del título sin desbordar.
 */
export default function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p className="page-head__sub">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-head__actions">{actions}</div> : null}
    </div>
  )
}
