# CheSystem

Aplicación web de gestión para las dos sucursales de **Che Salame** (fiambrería y
distribuidora). Las dos sucursales comparten **una sola base centralizada**
(Neon Postgres) a través de una API, y cada dispositivo **sigue funcionando sin
conexión**: trabaja sobre su copia local (IndexedDB) y sincroniza solo cuando
vuelve Internet.

La base **Neon Postgres** es la fuente de verdad del modelo de datos. El esquema
local de IndexedDB y `backend/db/schema.sql` son espejos de esa base, con los
mismos nombres de tabla y de columna.

Roles (los valida el servidor en cada operación):

| Rol | Alcance | Puede |
| --- | --- | --- |
| **Dueño / Admin** | Las dos sucursales | Todo: reportes, auditoría, inventario, anular ventas y administrar usuarios. |
| **Empleado/a** | Su sucursal | Vender, cobrar, abrir y cerrar caja, cargar y ajustar stock, importar Excel, consultar el stock de las dos sucursales y pedir/recibir transferencias. |

> Estado del proyecto: frontend, API, autenticación, roles, sincronización de
> todos los módulos (ventas, caja, stock, transferencias, auditoría y ventas
> perdidas) y reportes del servidor funcionando. Hay tests de integración de la
> API contra Postgres real (`npm test`). Ver [Despliegue](#despliegue-en-vercel).

---

## Índice

1. [Cómo se corre](#cómo-se-corre)
2. [Primera puesta en marcha](#primera-puesta-en-marcha)
3. [Qué se puede hacer](#qué-se-puede-hacer)
4. [Escanear con la cámara y cargar Excel](#escanear-con-la-cámara-y-cargar-excel)
5. [Probar el modo sin conexión](#probar-el-modo-sin-conexión)
6. [Instalar como aplicación (PWA)](#instalar-como-aplicación-pwa)
7. [Respaldo, exportación e importación](#respaldo-exportación-e-importación)
8. [Backend y Neon Postgres](#backend-y-neon-postgres)
9. [Arquitectura](#arquitectura)
10. [Modelo de datos](#modelo-de-datos)
11. [Diseño y accesibilidad](#diseño-y-accesibilidad)
12. [Estructura de carpetas](#estructura-de-carpetas)
13. [Tests](#tests)
14. [Despliegue en Vercel](#despliegue-en-vercel)
15. [Problemas frecuentes](#problemas-frecuentes)

---

## Cómo se corre

Requisitos: **Node.js 20 o superior** y npm.

```bash
# desde la raíz del repositorio (CheSystem/)
npm install     # instala frontend y backend (npm workspaces)

# en otra terminal: la API (necesita backend/.env, ver "Backend y Neon Postgres")
npm run api     # http://localhost:3001

npm run dev     # servidor de desarrollo en http://localhost:5173
```

Otros comandos:

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo con recarga en caliente. |
| `npm run api` | Levanta la API Express en `http://localhost:3001` con recarga. |
| `npm run start:api` | Corre la API una sola vez, sin recarga. |
| `npm run build` | Compila la app en `frontend/dist` y genera el service worker. |
| `npm run preview` | Sirve la compilación de producción en `http://localhost:4173`. |
| `npm run lint` | Revisa el código con ESLint (reglas de React Hooks incluidas). |
| `npm run db:ping` | Prueba la conexión a Neon (requiere `backend/.env`). |
| `npm test` | Tests de integración de la API (requiere `TEST_DATABASE_URL`, ver [Tests](#tests)). |

---

## Primera puesta en marcha

**No hay datos de ejemplo ni cuentas precargadas.** La primera vez que se abre la
app (con la API corriendo y la base vacía), la pantalla de ingreso muestra el
formulario de **Configuración inicial**:

1. Nombre y correo de la persona dueña, con su contraseña (mínimo 8 caracteres).
2. Nombre, nombre corto y dirección de las dos sucursales.

Al confirmar, el **servidor** crea las sucursales y la cuenta `DUEÑO` (la
contraseña se guarda con **bcrypt**). Esa configuración se hace una sola vez: si
otro dispositivo abre la app después, ve directamente el login y descarga los
datos.

- Las cuentas del equipo se crean desde **Usuarios y sucursales** (requiere
  conexión).
- Los productos y el stock inicial se cargan desde **Inventario y stock**.
- **Ajustes → Vaciar datos locales** borra solo la copia del dispositivo; al
  volver a entrar se descarga todo de nuevo desde el servidor.

> El primer ingreso de cada persona en un dispositivo necesita Internet. Después
> puede volver a entrar sin conexión (con una huella local de la contraseña), y
> lo que haga se sube cuando vuelva la red.

---

## Qué se puede hacer

- **Punto de venta**: buscar o escanear un producto (con lector USB o con la
  cámara), carrito con cantidades,
  hasta 3 ventas abiertas en paralelo, descuento o recargo porcentual, pago
  único o dividido (efectivo + otro medio), cobro con animación de confirmación
  y comprobante imprimible.
- **Caja**: apertura con fondo inicial, ingresos y egresos con motivo, cierre
  con conteo de efectivo y diferencia calculada.
- **Inventario**: alta y edición de productos, ajuste de stock por sucursal,
  ajuste masivo de precios por categoría, carga masiva desde **Excel (.xls /
  .xlsx)** o CSV.
- **Transferencias**: solicitud entre sucursales, despacho, recepción con
  cantidad real y cancelación. El stock se mueve recién cuando corresponde.
- **Historial**: filtros por fecha, sucursal, estado y medio de pago; búsqueda
  por número de venta, persona o producto; ver e imprimir el comprobante;
  anular una venta (solo dueño) devolviendo el stock.
- **Ventas perdidas**: cuando se pide un producto sin stock, el punto de venta
  muestra cuánto hay en la otra sucursal (para pedir un traslado) y registra la
  venta perdida. El dueño ve el ranking en los reportes.
- **Reportes** (solo dueño): total por sucursal, ventas por día, productos
  que más facturaron, formas de pago y ventas perdidas, para cualquier rango de
  fechas. Se calculan en el servidor sobre todo el historial.
- **Auditoría**: registro de solo lectura con quién hizo qué y cuándo, filtros,
  búsqueda y exportación a CSV.
- **Usuarios**: alta, edición, cambio de rol y de sucursal, activar/desactivar
  cuentas y matriz de permisos por rol.
- **Ajustes**: tema claro/oscuro/automático, estado de conexión y cola,
  almacenamiento persistente, respaldos JSON, exportación CSV, instalación de
  la PWA y vaciado de los datos locales.

---

## Escanear con la cámara y cargar Excel

### Lector de códigos de barras

El formulario de producto (Inventario → **Nuevo producto**) y la barra de
escaneo del punto de venta tienen un botón de cámara a la izquierda del campo.
Al tocarlo:

1. El navegador pide permiso para usar la cámara (hay que aceptarlo una vez).
2. Aparece el video con un recuadro; acercá el código hasta que se lea.
3. El código se escribe solo en el campo y la cámara se apaga.

Funciona con la cámara de la computadora y con la del celular (usa la cámara
trasera si existe). Solo lee códigos de barras lineales (EAN-13, EAN-8, UPC,
Code 128, Code 39, ITF), que son los del comercio, y no guarda ni envía la
imagen: el reconocimiento se hace en el dispositivo con ZXing.

Requisitos: **HTTPS o `localhost`** (el navegador no da cámara en una IP suelta
por HTTP). Un lector USB sigue funcionando como teclado, sin tocar nada.

### Carga masiva desde Excel o CSV

**Inventario → Carga masiva** acepta planillas `.xlsx`, `.xls` (formato viejo de
Excel) y `.csv`. El archivo se lee en el navegador; no se sube a ningún lado
hasta que confirmás.

- Se buscan los encabezados en las primeras filas, así que puede haber un
  título o filas vacías arriba.
- No importan el orden de las columnas ni las mayúsculas y acentos.
- Columnas reconocidas: **nombre** (obligatoria), **categoría**, **código de
  barras**, **unidad**, **costo**, **precio**, **stock mínimo** y **stock**.
- Los importes se interpretan en pesos (`1500`, `1.500`, `1.500,50`,
  `$ 2.400`). Si la columna se llama `…Cents`, se toman como centavos.
- Si la planilla trae **stock**, se carga en la sucursal activa (la que muestra
  el selector de la barra superior). La otra sucursal arranca en cero.
- **Actualizar los productos que ya existen** (encendido por defecto): si el
  código de barras ya está cargado, se actualizan nombre, precio y costo, y el
  stock se fija con el de la planilla. Apagalo si querés que los existentes se
  omitan y solo se creen los nuevos.

La vista previa avisa de los ajustes automáticos antes de importar, con el
número de filas afectadas y ejemplos:

- **Encabezados repetidos** metidos en el medio (planillas armadas pegando dos
  exportaciones): se saltean.
- **Nombre y código invertidos**: se acomodan solos.
- **Códigos inválidos** (más de 20 caracteres, o números que Excel guardó con
  pérdida de precisión como `7.79e+25`): el producto se carga sin código.
- **Códigos repetidos**: se queda una sola fila, prefiriendo la que tiene precio.
- **Stock negativo**: se carga en 0 (el esquema de Neon tampoco admite
  negativos).
- **Sin precio / precio igual al código**: se cargan en $ 0.
- **Precio menor a $ 100 o mayor a $ 500.000**: solo se avisa, porque puede ser
  un producto en otra moneda o una celda corrida.

La importación se hace por lotes y muestra una barra con el avance, así una
planilla de miles de filas no deja la pantalla congelada: en el archivo real
tarda unos segundos. Al terminar, el aviso indica cuántos se crearon y
actualizaron, y la subida a **Neon** sigue en segundo plano (requiere la API
levantada, ver [Backend y Neon Postgres](#backend-y-neon-postgres)). Si la API no
está disponible, la importación local queda hecha y se puede reintentar desde
**Ajustes → Sincronizar ahora**. El inventario está paginado para no montar
miles de filas de una vez: arranca en 50 productos por página y el paginador
permite elegir 50, 100, 200, 500 o 1.000. La elección se guarda en el
dispositivo.

El archivo real del comercio (`referencia/Listado_Completo_…xls`) entra tal
cual: 2.312 filas leídas, 2.308 productos importables, 189 stocks negativos
recortados a 0 y los precios en pesos tal como están en la planilla.

---

## Probar el modo sin conexión

La app **no necesita red para funcionar**. Para comprobarlo de verdad conviene
usar la build de producción, porque el service worker no se activa en `dev`:

1. `npm run build`
2. `npm run preview`
3. Abrir `http://localhost:4173` y navegar un poco (login, POS, stock).
4. En DevTools → **Application → Service Workers**, verificar que figura
   `sw.js` como *activated and is running*.
5. En DevTools → **Network**, elegir **Offline** (o apagar el Wi-Fi).
6. Recargar la página: la app abre igual y muestra el banner de “Sin conexión”.
7. Registrar una venta, un movimiento de caja o una transferencia: se guarda en
   IndexedDB y aparece en la cola de pendientes.
8. Volver a **Online** y usar **Sincronizar ahora** (Ajustes): sube el
   inventario a Neon. Las ventas, la caja y las transferencias siguen en la cola
   porque todavía no tienen endpoint propio.

El indicador de la barra superior muestra tres estados: en línea, sin conexión y
cambios pendientes. Nunca se apoya solo en el color: siempre hay icono y texto.

Para ver los datos guardados: DevTools → **Application → IndexedDB →
`chesystem`**.

### Actualización del service worker

`registerType: 'prompt'`: cuando hay una versión nueva, aparece una barra con el
botón **Actualizar**. La app no se recarga por su cuenta, para no interrumpir una
venta a medio cargar.

---

## Instalar como aplicación (PWA)

- **Chrome / Edge de escritorio**: icono de instalar en la barra de direcciones o
  menú ⋮ → “Instalar CheSystem”.
- **Android**: menú ⋮ → “Instalar aplicación” / “Agregar a pantalla principal”.
- **iPhone / iPad (Safari)**: botón Compartir → “Agregar a pantalla de inicio”.

Queda con ícono propio, pantalla completa (`standalone`) y funciona sin
conexión. Requiere HTTPS o `localhost`.

Los íconos PNG se generan con `scripts/make-icons.ps1` (Windows, usa
`System.Drawing`); ya están versionados en `frontend/public/icons/`.

---

## Respaldo, exportación e importación

En **Ajustes → Respaldo y exportación**:

- **Exportar JSON**: descarga todas las tablas en un solo archivo, con conteo de
  registros y versión de formato (`formatVersion: 2`).
- **Importar respaldo** (solo dueño): reemplaza la copia local, no el servidor.
  Sirve para recuperar datos de la versión anterior sin servidor y después
  migrarlos (ver abajo). Pide escribir `IMPORTAR`.
- **CSV de productos / ventas**: para abrir en Excel o usar como plantilla de la
  carga masiva. Los encabezados están en español y el dinero va en centavos
  (`costoCents`, `precioVentaCents`, `totalCents`…).

La **zona de riesgo** vacía la copia local del dispositivo (el servidor no se
toca). Pide escribir `VACIAR`.

**Migrar un inventario cargado antes de tener servidor**: si un dispositivo
tiene productos cargados de la versión anterior y el servidor todavía no tiene
ninguno, Ajustes muestra (al dueño) el botón **Migrar inventario al servidor**.
Se hace una sola vez, desde el dispositivo con el inventario más completo.

---

## Backend y Neon Postgres

El backend es una **API Express** sobre `pg` y es la **fuente de verdad**: valida
la sesión y el rol en cada pedido, guarda todo en Neon y calcula el stock.

```bash
# 1. Crear el archivo de entorno (nunca se versiona)
cp backend/.env.example backend/.env     # Windows: copy backend\.env.example backend\.env

# 2. Completar DATABASE_URL (Neon → Connect → Pooled connection) y JWT_SECRET:
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"

# 3. Probar la conexión
npm run db:ping

# 4. Crear/actualizar las tablas (idempotente: se puede correr varias veces)
npm run db:schema --workspace backend -- --si
```

Para levantar la API:

```bash
npm run api        # node --watch → http://localhost:3001
npm run start:api  # una sola ejecución, sin recarga
```

| Método | Ruta | Quién | Qué hace |
| --- | --- | --- | --- |
| GET | `/api/health` | público | Estado del servicio y de Postgres (200 / 503). |
| GET | `/api/auth/estado` | público | ¿El sistema ya tiene sucursales y dueño? |
| POST | `/api/auth/setup` | público, una sola vez | Crea sucursales y la cuenta del dueño. |
| POST | `/api/auth/login` | público (10 intentos fallidos / 15 min) | Correo + contraseña → token JWT. |
| GET | `/api/auth/yo` | sesión | Datos de la persona logueada. |
| POST | `/api/auth/password` | sesión | Cambiar la propia contraseña. |
| GET/POST | `/api/usuarios` | dueño | Listar y crear usuarios. |
| PUT | `/api/usuarios/:id` | dueño | Editar rol, sucursal, estado o contraseña. |
| POST | `/api/sync/push` | sesión | Sube la cola de operaciones del dispositivo. |
| GET | `/api/sync/pull?desde=` | sesión | Baja lo que cambió (filtrado por rol y sucursal). |
| GET | `/api/reportes/ventas?desde=&hasta=&sucursal=` | dueño | Reportes sobre todo el historial. |
| POST | `/api/inventario/sync` | dueño | Migración: sube el inventario local y FIJA el stock. |
| GET | `/api/inventario/resumen` | sesión | Cantidades que hay hoy en Neon. |

### Cómo funciona la sincronización

1. Cada operación (venta, ajuste, caja, transferencia, auditoría…) se guarda en
   el dispositivo y entra en la cola `sincronizacion` como un **movimiento**
   ("vendí 2", "sumé 5", "despaché T-…"), no como una foto del stock.
2. `POST /api/sync/push` aplica cada operación en su propia transacción y la
   registra con el mismo id en la tabla `sincronizacion` del servidor:
   **reenviarla nunca la duplica**. El stock se calcula en el servidor sobre el
   valor real, así dos sucursales vendiendo a la vez no se pisan.
3. Si el servidor **rechaza** una operación (permiso, transferencia que ya no
   estaba pendiente…), el dispositivo vuelve a bajar todo para corregirse y
   muestra el motivo en Ajustes.
4. `GET /api/sync/pull` devuelve lo que cambió desde el último cursor (cada
   tabla tiene la columna `actualizado`, mantenida por un trigger).
5. Sucede sola: al entrar, al volver la conexión, cada 30 s y unos segundos
   después de cada cambio local.

Seguridad: quién hizo cada operación sale del **token**, no de lo que manda el
dispositivo (si la cola se sube en el turno de otra persona de la misma
sucursal, se respeta al autor real). Un usuario desactivado pierde el acceso al
instante en todos los dispositivos. Los códigos de venta y transferencia llevan
un identificador del dispositivo (`V-3F2A-0001`) para que dos cajas sin conexión
no generen el mismo.

Variables en `backend/.env`:

| Variable | Para qué |
| --- | --- |
| `DATABASE_URL` | Connection string *pooled* de Neon. |
| `JWT_SECRET` | Clave para firmar las sesiones. **Obligatoria en producción** (mínimo 32 caracteres). |
| `JWT_EXPIRES_IN` | Duración de la sesión (`7d` por defecto). |
| `PORT` | Puerto de la API (3001 por defecto). |
| `CORS_ORIGIN` | Orígenes permitidos, separados por coma. |
| `NODE_ENV` | `development` o `production`. |

`backend/.env.example` sí se versiona y tiene que quedar **sin credenciales**;
el `.env` real está en `.gitignore`. La API incluye `helmet`, `cors` con lista
blanca, límite de intentos de login, contraseñas con bcrypt, 404 y errores en
JSON, y cierre ordenado del pool con `SIGINT`/`SIGTERM`.

En desarrollo el frontend apunta a `http://localhost:3001`; en producción usa el
mismo dominio (`/api`). Se puede forzar con `VITE_API_URL` en un `.env` del
frontend.

`db:schema` sin `--si` solo muestra el SQL; con `--si` lo aplica.

### Relación entre Neon, el `.sql` y Dexie

```
Neon Postgres  ←(fuente de verdad)
   │  se documenta en
   ▼
backend/db/schema.sql          ← se aplica con npm run db:schema
   │  se refleja 1 a 1 en
   ▼
frontend/src/lib/db.js         ← esquema de IndexedDB (Dexie)
```

Reglas de la equivalencia:

| Tema | Postgres | IndexedDB |
| --- | --- | --- |
| Nombres | `snake_case` (`detalle_ventas`) | `camelCase` (`detalleVentas`) |
| Dinero | `numeric(12,2)` | entero en **centavos** (`*Cents`) |
| Fechas | `timestamptz` | epoch en milisegundos |
| Booleanos | `boolean` | `0` / `1` |
| Estados | enums en MAYÚSCULA (`COMPLETADA`) | mismo texto (`COMPLETADA`) |

Cuando cambie el modelo hay que actualizar **los tres** lugares: Neon, el
`schema.sql` y `db.js` (con una nueva `db.version(n)`).

---

## Arquitectura

### Offline-first

```
 UI (React)  →  lib/actions.js  →  IndexedDB (Dexie)
                        │              ├── datos (productos, ventas, caja…)
                        │              ├── sincronizacion (cola de cambios)
                        │              └── auditoria (rastro de cada cambio)
                        └── una sola transacción por operación
```

Regla de oro: **cada operación de dominio escribe en una única transacción** de
IndexedDB, que enumera todas las tablas que toca:

1. el cambio de datos,
2. la entrada correspondiente en `sincronizacion`,
3. el registro de auditoría.

Así nunca queda un cambio sin cola ni sin rastro. La UI se suscribe a Dexie con
`useLiveQuery`, de modo que cualquier cambio se refleja al instante en todas las
pantallas abiertas.

La sesión se guarda en `localStorage` (id del usuario) y el estado de la app se
reparte en contextos: `Auth`, `Theme`, `Toast`, `Confirm` y `Sync`.

### Decisiones de datos

| Tema | Decisión | Motivo |
| --- | --- | --- |
| Dinero | entero en **centavos** | evita errores de punto flotante |
| Fechas | epoch en ms (Dexie) / `timestamptz` (Postgres) | ordenable e indexable |
| Booleanos | `0` / `1` | IndexedDB no indexa booleanos |
| Borrado | lógico (`activo = 0`, `estado = CANCELADA`) | el historial no se pierde |
| Códigos | `V-3F2A-0001`: prefijo, dispositivo y contador en `ajustes` | único entre cajas y legible |
| Stock | tabla `inventarios` con clave `[idSucursal+idProducto]` | una fila por producto y sucursal |

### Versionado del esquema local

Cada cambio va en un nuevo `db.version(n).stores({…})` con su `.upgrade()`.
Nunca se edita una versión ya publicada: si se edita, los dispositivos con datos
viejos quedan inconsistentes. La versión 1 era el prototipo con nombres en
inglés y datos de ejemplo; la versión 2 arranca la base local vacía con el
modelo final; la versión 3 agrega `ventasPerdidas` y el formato de cola que usa
la API.

---

## Modelo de datos

16 tablas en Postgres (`backend/db/schema.sql`), cada una con su store en Dexie
(`frontend/src/lib/db.js`):

| Tabla Postgres | Store Dexie | Contenido |
| --- | --- | --- |
| `categorias` | `categorias` | rubros o proveedores de productos |
| `sucursales` | `sucursales` | nombre, nombre corto y dirección de cada local |
| `usuarios` | `usuarios` | cuentas, rol, sucursal por defecto, hash de contraseña, activo |
| `productos` | `productos` | catálogo, código de barras, categoría, costo y precio en centavos |
| `inventarios` | `inventarios` | stock actual y mínimo por producto y sucursal |
| `ventas` | `ventas` | código, sucursal, usuario, fecha, subtotal, descuento, total, estado |
| `detalle_ventas` | `detalleVentas` | líneas de la venta con nombre y precio “congelados” |
| `pagos_venta` | `pagosVenta` | uno o varios pagos por venta (permite pago dividido) |
| `transferencias` | `transferencias` | solicitudes entre sucursales y su estado |
| `detalle_transferencias` | `detalleTransferencias` | producto y cantidad pedida/recibida |
| `transferencias_eventos` | `transferenciasEventos` | historial de estados de cada traslado |
| `caja_sesiones` | `cajaSesiones` | apertura y cierre de caja por sucursal |
| `caja_movimientos` | `cajaMovimientos` | ingresos y egresos de caja |
| `auditoria` | `auditoria` | quién hizo qué, cuándo y en qué sucursal |
| `sincronizacion` | `sincronizacion` | cola de cambios pendientes de enviar a la API |
| `ajustes` | `ajustes` | pares clave/valor: contadores, dispositivo, último sync |

Valores de los enums:

- **Rol** (`rol_usuario`): `DUEÑO` · `EMPLEADO` · `ADMIN` · `SUPERADMIN`.
  La UI agrupa a los tres últimos como *dueño/admin* (acceso consolidado); la
  base solo asigna `DUEÑO` o `EMPLEADO` desde la pantalla de usuarios.
- **Venta** (`estado_venta`): `COMPLETADA` · `CANCELADA`.
- **Transferencia** (`estado_transferencia`): `PENDIENTE` → `EN_TRANSITO` →
  `COMPLETADA` · `CANCELADA`.
- **Caja** (`estado_caja`): `ABIERTA` · `CERRADA`.
- **Movimiento de caja** (`tipo_movimiento_caja`): `INGRESO` · `EGRESO`.
- **Medio de pago** (`metodo_pago_enum`): `EFECTIVO` · `TRANSFERENCIA` ·
  `DEBITO` · `CREDITO` · `QR` · `MIXTO` (`MIXTO` cuando la venta tiene más de un
  pago).

---

## Diseño y accesibilidad

- **Paleta** tomada de la identidad de Che Salame: borgoña `#881337` como color
  principal, fondo gris muy claro y superficies blancas; tema oscuro con
  `#0B1220` / `#131C2E`.
- **Tema claro, oscuro y automático**, resuelto con variables CSS
  (`styles/tokens.css`) y aplicado antes del primer render para evitar el
  destello blanco.
- **Sin Tailwind ni librerías de UI**: CSS propio en tres capas
  (`tokens.css`, `base.css`, `app.css`) más `lucian.css` con los componentes
  interactivos.
- **Objetivos táctiles de 44 × 44 px** como mínimo, pensado para tablets y
  celulares en el mostrador.
- **Accesibilidad WCAG AA**: HTML semántico, foco visible, navegación completa
  por teclado, `aria-*` donde hace falta, diálogos con foco atrapado y Escape,
  mensajes de estado con `aria-live`, y estados que nunca se comunican solo con
  color (siempre icono + texto).
- **Estados de carga, vacío, error y éxito** en todas las pantallas; skeletons
  mientras llegan los datos de Dexie.
- **Números tabulares** para que los importes no “bailen” al actualizarse.
- **Confirmación antes de acciones destructivas**: anular venta, importar un
  respaldo y vaciar el dispositivo piden escribir el código o la palabra exacta.
- **Movimiento reducido**: las animaciones se desactivan con
  `prefers-reduced-motion`.

---

## Estructura de carpetas

```
CheSystem/
├── backend/                  # API Express + Neon Postgres
│   ├── db/schema.sql         # esquema canónico de Postgres (fuente de verdad)
│   └── src/
│       ├── app.js            # app Express (CORS, JSON, rutas, errores)
│       ├── server.js         # arranque y cierre ordenado
│       ├── env.js            # carga de backend/.env
│       ├── db.js             # pool de Postgres
│       ├── middleware/       # sesión y permisos, 404 y errores
│       ├── lib/              # roles, bcrypt/JWT, conversión de formatos
│       ├── sync/             # operaciones que suben los dispositivos
│       ├── routes/           # auth, usuarios, sync, reportes, inventario, salud
│       ├── ping.js           # npm run db:ping
│       └── apply-schema.js   # npm run db:schema
│   └── test/api.test.js      # tests de integración (npm test)
├── api/index.js              # entrada serverless para Vercel
├── vercel.json               # build del frontend + /api → función
├── frontend/
│   ├── public/               # favicon e íconos de la PWA
│   ├── src/
│   │   ├── components/       # layout, ui (incluye el escáner) y PageHeader
│   │   ├── features/         # una carpeta por pantalla
│   │   ├── lib/              # db, actions, sync, api, auth, backup, spreadsheet…
│   │   ├── pwa/              # registro del SW, aviso de actualización
│   │   ├── state/            # contextos (auth, tema, toasts, sync, confirm)
│   │   ├── styles/           # tokens, base, app y lucian
│   │   ├── App.jsx           # rutas y guardas por rol
│   │   └── main.jsx
│   └── vite.config.js        # Vite + PWA (manifest, service worker)
├── scripts/make-icons.ps1    # genera los PNG de la PWA
└── package.json              # workspaces: frontend + backend
```

Las pantallas se cargan con `React.lazy`: cada una baja su propio fragmento y el
arranque queda liviano. El service worker precachea todos los fragmentos, así
que después de la primera visita todo funciona sin conexión.

---

## Tests

Tests de integración de la API (`backend/test/api.test.js`) contra un Postgres
**real**: configuración inicial, login, los dos roles, stock por movimientos,
importación, alias de productos duplicados sin conexión, ventas y anulaciones
idempotentes, transferencias, caja, auditoría, bajada incremental, reportes y
revocación de sesiones.

> ⚠️ Los tests **borran** la base que se les indica. Por eso no usan
> `DATABASE_URL`: hay que pasarles una base de prueba aparte (por ejemplo, una
> *branch* de Neon o un Postgres local).

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/chesystem_test npm test
```

---

## Despliegue en Vercel

El repositorio está listo para desplegar frontend y API en el **mismo proyecto
de Vercel** (`vercel.json` + `api/index.js`):

1. Importar el repositorio en Vercel (raíz del repo, sin cambiar el *framework*).
2. En *Settings → Environment Variables* cargar `DATABASE_URL` (pooled de Neon)
   y `JWT_SECRET`.
3. Aplicar el esquema una vez contra la base de producción:
   `npm run db:schema --workspace backend -- --si` (con ese `DATABASE_URL` en
   `backend/.env`).
4. Desplegar. El frontend se sirve desde `frontend/dist` y todo `/api/*` va a la
   función serverless, que corre la misma app de Express.
5. Abrir la URL y completar la configuración inicial.

---

## Problemas frecuentes

**Apago el Wi-Fi y la app sigue funcionando, pero no aparece “Sin conexión”.**
Que siga funcionando es correcto: es offline-first. El aviso depende de
`navigator.onLine`, que solo mira si el sistema tiene alguna interfaz de red; si
queda cable, VPN o un adaptador virtual, sigue diciendo “en línea”. Lo confiable
es DevTools → Network → **Offline** (y la prueba real de cache es
`npm run build` + `npm run preview`, con el servidor cerrado).

**La API responde 503 en `/api/health`.**
Postgres no contestó. Revisar `DATABASE_URL` con `npm run db:ping` y que el
proyecto de Neon no esté suspendido.

**El puerto 3001 ya está en uso.**
Cambiar `PORT` en `backend/.env` o cerrar el proceso que lo ocupa.

**Dejé el connection string pegado en `backend/.env.example`.**
Ese archivo se versiona: el valor real va solo en `backend/.env` (ignorado por
git). Si ya se commiteó o se compartió, conviene rotar la contraseña en Neon.

**“El navegador no concedió el almacenamiento persistente”.**
No es un error: algunos navegadores solo lo conceden con la app instalada o con
uso frecuente. Se puede seguir usando igual; conviene exportar respaldos JSON
cada tanto.

**No puedo usar la cámara para escanear.**
El navegador solo da acceso a la cámara en **HTTPS o `localhost`**. Si abriste la
app por una IP de la red (por ejemplo `http://192.168.0.10`), el botón va a
avisar que no hay cámara disponible. También revisá el permiso de cámara en el
candado de la barra de direcciones. Como alternativa, el lector USB y el campo
de texto siguen funcionando.

**La planilla de Excel no se lee.**
Tiene que haber una fila con al menos las columnas **Nombre** y **Precio**. Si
tu archivo tiene otro encabezado, renombralo o exportá el inventario actual a
CSV y usalo como plantilla. Los archivos protegidos con contraseña no se pueden
abrir.


**Quiero empezar de cero.**
Ajustes → *Datos en este dispositivo* → **Vaciar datos locales** (pide escribir
`VACIAR`). O borrar los datos del sitio desde DevTools → Application → Storage.

**Cambié un campo del esquema y la app se rompe.**
Subir la versión de Dexie (`db.version(3).stores({…}).upgrade(…)`) en lugar de
editar la versión existente, y reflejar el cambio en
`backend/db/schema.sql` y en Neon.

**`npm run db:ping` avisa que falta `DATABASE_URL`.**
Copiar `backend/.env.example` a `backend/.env` y pegar el connection string
*pooled* de Neon. El archivo `.env` está en `.gitignore`: no se versiona.

**Necesito volver a cargar los datos de Neon.**
`npm run db:schema --workspace backend -- --si` crea o actualiza las tablas sin
borrar filas. Para vaciar contenido hay que hacerlo a mano con `truncate`.

---

## Créditos

- Identidad visual y flujo de trabajo: **Che Salame** (referencia interna del
  cliente).
- Componentes interactivos adaptados de **Lucian UX/UI Prompt**
  (<https://lucianlabs.dev/uxui-prompt>): toasts apilados, confirmación por
  escritura, estado vacío, stepper, anillo de pago, barra de pestañas inferior,
  banner offline, KPI con dígitos que ruedan y barras laterales expandibles.
- Stack: React 19, Vite, React Router, Dexie.js, vite-plugin-pwa, Express, `pg`
  sobre Neon Postgres.
- Lectura de Excel con **SheetJS** (carga diferida) y escaneo de códigos de
  barras con **ZXing** (también diferido, solo al abrir la cámara).
