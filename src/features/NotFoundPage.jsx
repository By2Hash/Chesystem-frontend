import { Link } from 'react-router-dom'

import Icon from '../components/Icon.jsx'
import { useAuth } from '../state/AuthContext.jsx'
import { homeFor } from '../lib/constants.js'

/**
 * Pantalla para direcciones que no existen.
 * Ofrece una salida clara en vez de dejar a la persona en un callejón.
 */
export default function NotFoundPage() {
  const { user } = useAuth()
  const home = homeFor(user)

  return (
    <div className="denied">
      <span className="denied__icon" aria-hidden="true">
        <Icon name="search" size={28} />
      </span>
      <h1>No encontramos esa pantalla</h1>
      <p>
        La dirección que abriste no existe o cambió de lugar. Podés volver al inicio y
        seguir trabajando; no se perdió ningún dato.
      </p>
      <div className="row wrap" style={{ justifyContent: 'center', marginTop: 8 }}>
        <Link className="btn btn--primary" to={home}>
          <Icon name="dashboard" size={18} />
          <span>Volver al inicio</span>
        </Link>
        <Link className="btn btn--secondary" to="/pos">
          <Icon name="cart" size={18} />
          <span>Ir al punto de venta</span>
        </Link>
      </div>
    </div>
  )
}
