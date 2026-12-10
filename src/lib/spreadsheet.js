// ---------------------------------------------------------------------------
// Lectura de planillas para la carga masiva de productos.
//
// Acepta CSV y Excel (.xlsx y el viejo .xls). El Excel se lee con SheetJS, que
// se carga con `import()` recién cuando el usuario elige un archivo de ese
// tipo: así la app no arrastra la librería en el arranque.
//
// Los encabezados se reconocen con alias en español e inglés y no importan las
// mayúsculas, los acentos ni los espacios. El dinero se interpreta en pesos
// (salvo que la columna diga "Cents"), que es como suele estar la planilla del
// cliente.
//
// Además de las filas, el lector devuelve una lista de "avisos" (encabezados
// repetidos, códigos inválidos, códigos repetidos, stock negativo, precios
// raros) para que la vista previa muestre qué se va a corregir antes de
// importar. Así una planilla real, con años de datos cargados a mano, entra
// igual sin romper nada.
// ---------------------------------------------------------------------------

const HEADERS = {
  nombre: ['nombre', 'producto', 'articulo', 'descripcion', 'detalle'],
  categoria: ['categoria', 'rubro', 'proveedor', 'tipo'],
  codigoBarras: [
    'codigobarras',
    'codigo',
    'codigodebarras',
    'codbarra',
    'codbar',
    'ean',
    'barcode',
    'cod',
    'sku',
  ],
  unidad: ['unidad', 'medida', 'um', 'unidadespor'],
  costo: ['costo', 'preciocosto', 'costounitario', 'costocents', 'costoc'],
  precio: [
    'precio',
    'precioventa',
    'preciodeventa',
    'pvp',
    'venta',
    'precioventaentas',
    'precioventacents',
    'precioalpublico',
  ],
  stockMinimo: ['stockminimo', 'minimo', 'stockmin', 'min'],
  stock: ['stock', 'cantidad', 'stockactual', 'inventario', 'existencia', 'stockinicial'],
}

const norm = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

const findKey = (header) => {
  const key = norm(header)
  if (!key) return null
  for (const [field, aliases] of Object.entries(HEADERS)) {
    if (aliases.includes(key)) return field
  }
  return null
}

/** ¿La columna se llama "...Cents" y por lo tanto ya viene en centavos? */
const isCentsColumn = (header) => norm(header).includes('cents')

// Límites para avisar de precios que probablemente estén en otra moneda o mal
// cargados. No bloquean la importación: solo se listan en la vista previa.
const PRECIO_BAJO_CENTS = 10_000 // $ 100
const PRECIO_ALTO_CENTS = 50_000_000 // $ 500.000

// --------------------------------------------------------------------------
// Números
// --------------------------------------------------------------------------

/**
 * Convierte lo que haya en la celda a centavos.
 * Acepta 1500, "1.500,50", "$ 2.400", "12.5".
 */
export function moneyToCents(value) {
  if (value === null || value === undefined || value === '') return 0
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) : 0

  let text = String(value).trim().replace(/[^\d.,-]/g, '')
  if (!text) return 0

  const hasComma = text.includes(',')
  const hasDot = text.includes('.')

  if (hasComma && hasDot) {
    // El último separador que aparece es el decimal.
    text =
      text.lastIndexOf(',') > text.lastIndexOf('.')
        ? text.replace(/\./g, '').replace(',', '.')
        : text.replace(/,/g, '')
  } else if (hasComma) {
    text = text.replace(',', '.')
  } else if (hasDot) {
    // "1.500" son miles en Argentina; "12.50" son centavos.
    const decimals = text.split('.').pop().length
    if (decimals === 3) text = text.replace(/\./g, '')
  }

  const number = Number.parseFloat(text)
  return Number.isFinite(number) ? Math.round(number * 100) : 0
}

/** Entero no negativo. El stock negativo se recorta a 0 más abajo. */
const integer = (value) => {
  if (value === null || value === undefined || value === '') return 0
  if (typeof value === 'number') return Math.max(0, Math.round(value))
  const number = Number.parseInt(String(value).replace(/[^\d-]/g, ''), 10)
  return Number.isFinite(number) ? Math.max(0, number) : 0
}

/** Solo se aceptan las unidades que entiende el esquema (u, kg, pack). */
function normalizarUnidad(value) {
  const key = norm(value)
  if (!key) return 'u'
  if (key === 'kg' || key === 'kilo' || key === 'kilos' || key === 'kilogramo') return 'kg'
  if (key === 'pack' || key === 'paquete' || key === 'bulto') return 'pack'
  return 'u'
}

// --------------------------------------------------------------------------
// Códigos de barras
// --------------------------------------------------------------------------

const CODIGO_MAX = 20

/**
 * Normaliza el código de barras.
 * Los números con más de 15 dígitos pierden precisión al abrirse con Excel
 * (terminan como 7.79e+25), así que se descartan en vez de importar basura.
 */
function normalizarCodigo(value) {
  if (value === null || value === undefined || value === '') return { value: null }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { error: 'El código no es un número válido.' }
    if (!Number.isSafeInteger(value)) {
      return {
        error: 'El código perdió precisión al guardarse como número (más de 15 dígitos).',
      }
    }
    const text = value.toFixed(0)
    if (text.length > CODIGO_MAX) {
      return { error: `El código tiene más de ${CODIGO_MAX} caracteres.` }
    }
    return { value: text }
  }

  const text = String(value).trim().replace(/\s+/g, '')
  if (!text) return { value: null }
  if (text.length > CODIGO_MAX) {
    return { error: `El código tiene más de ${CODIGO_MAX} caracteres.` }
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(text)) {
    return { error: 'El código tiene caracteres que no se pueden leer.' }
  }
  return { value: text }
}

const pareceCodigo = (value) => /^\d{8,20}$/.test(String(value ?? '').trim())

// --------------------------------------------------------------------------
// Matriz → filas de producto
// --------------------------------------------------------------------------

/**
 * Busca la fila de encabezados dentro de las primeras filas de la planilla.
 * Muchas planillas reales tienen un título o filas vacías arriba.
 */
function detectHeader(matrix) {
  const limit = Math.min(matrix.length, 15)
  for (let index = 0; index < limit; index += 1) {
    const cells = matrix[index] ?? []
    const fields = cells.map(findKey)
    const known = fields.filter(Boolean)
    if (known.includes('nombre') && known.length >= 2) {
      return { index, fields, cells }
    }
  }
  return null
}

/** ¿La fila es otro encabezado metido en medio de los datos? */
function esEncabezadoRepetido(cells) {
  const fields = cells.map(findKey).filter(Boolean)
  return fields.includes('nombre') && fields.includes('codigoBarras') && fields.length >= 2
}

/**
 * Convierte una matriz (array de filas) en filas normalizadas de producto y
 * una lista de avisos.
 *
 * @returns {{rows: Array<object>, issues: Array<object>, total: number, hasStockColumn: boolean}}
 */
export function parseMatrix(matrix) {
  const header = detectHeader(matrix)
  if (!header) {
    throw new Error(
      'No encontré la fila de encabezados. La planilla necesita al menos las columnas "Nombre" y "Precio".',
    )
  }

  const { index, fields, cells: headerCells } = header
  const rows = []
  const issues = []
  let total = 0

  const addIssue = (tipo, fila, nombre, detalle) => {
    issues.push({ tipo, fila, nombre: nombre || '—', detalle })
  }

  const precioField = fields.findIndex((field) => field === 'precio')
  const costoField = fields.findIndex((field) => field === 'costo')
  const codigoField = fields.findIndex((field) => field === 'codigoBarras')
  const nombreField = fields.findIndex((field) => field === 'nombre')
  const stockMinimoField = fields.findIndex((field) => field === 'stockMinimo')
  const stockField = fields.findIndex((field) => field === 'stock')

  for (let position = index + 1; position < matrix.length; position += 1) {
    const line = matrix[position] ?? []
    if (!line.some((cell) => String(cell ?? '').trim())) continue

    // Las planillas reales suelen tener dos exportaciones pegadas una debajo
    // de la otra, con su propio encabezado en el medio.
    if (esEncabezadoRepetido(line)) {
      addIssue(
        'encabezado-repetido',
        position + 1,
        '',
        'Hay un segundo encabezado en la planilla; se saltea.',
      )
      continue
    }

    total += 1

    const pick = (column) => (column >= 0 ? line[column] : undefined)

    let nombre = String(pick(nombreField) ?? '').trim()
    let codigoRaw = pick(codigoField)

    // Hay planillas donde el nombre y el código quedaron en columnas
    // invertidas. Se detectan y se dan vuelta solos, avisando.
    if (pareceCodigo(nombre) && typeof codigoRaw === 'string' && /[A-Za-z]/.test(codigoRaw)) {
      addIssue(
        'columnas-invertidas',
        position + 1,
        codigoRaw.trim(),
        'El nombre estaba en la columna del código y viceversa; se acomodaron.',
      )
      const auxiliar = nombre
      nombre = codigoRaw.trim()
      codigoRaw = auxiliar
    }

    if (!nombre) {
      addIssue('sin-nombre', position + 1, '', 'La fila no tiene nombre de producto; se omite.')
      continue
    }

    const codigo = normalizarCodigo(codigoRaw)
    if (codigo.error) {
      addIssue('codigo-invalido', position + 1, nombre, `${codigo.error} Se carga sin código.`)
    }

    const precioRaw = pick(precioField)
    let precioVentaCents =
      precioField >= 0 && isCentsColumn(headerCells[precioField])
        ? integer(precioRaw)
        : moneyToCents(precioRaw)

    // Un precio idéntico al código suele ser una celda corrida: el precio real
    // está en otra fila o se perdió. Se deja en 0 para que no rompa las ventas.
    const precioNumero =
      typeof precioRaw === 'number'
        ? precioRaw
        : /^\d+$/.test(String(precioRaw ?? '').trim())
          ? Number(precioRaw)
          : null
    if (
      codigo.value &&
      precioNumero !== null &&
      precioNumero > 0 &&
      precioNumero.toFixed(0) === codigo.value
    ) {
      addIssue(
        'precio-igual-codigo',
        position + 1,
        nombre,
        `El precio (${precioRaw}) era igual al código de barras; se cargó en $ 0.`,
      )
      precioVentaCents = 0
    } else if (!precioVentaCents) {
      addIssue('precio-cero', position + 1, nombre, 'No tiene precio; se carga en $ 0.')
    } else if (precioVentaCents < PRECIO_BAJO_CENTS) {
      addIssue(
        'precio-bajo',
        position + 1,
        nombre,
        `El precio es muy bajo (${precioRaw}); puede estar en otra moneda.`,
      )
    } else if (precioVentaCents > PRECIO_ALTO_CENTS) {
      addIssue(
        'precio-alto',
        position + 1,
        nombre,
        `El precio es muy alto (${precioRaw}); conviene revisarlo.`,
      )
    }

    const stockRaw = pick(fields.indexOf('stock'))
    const stockNumero = Number(stockRaw)
    if (Number.isFinite(stockNumero) && stockNumero < 0) {
      addIssue(
        'stock-negativo',
        position + 1,
        nombre,
        `El stock es ${stockNumero}; se carga en 0.`,
      )
    }

    rows.push({
      fila: position + 1,
      nombre,
      categoria: String(pick(fields.indexOf('categoria')) ?? '').trim(),
      codigoBarras: codigo.value ?? null,
      unidad: normalizarUnidad(pick(fields.indexOf('unidad'))),
      costoCents:
        costoField >= 0 && isCentsColumn(headerCells[costoField])
          ? integer(pick(costoField))
          : moneyToCents(pick(costoField)),
      precioVentaCents,
      // null = la planilla no trae la columna; al actualizar se respeta el
      // mínimo que ya estaba cargado en el producto.
      stockMinimo: stockMinimoField >= 0 ? integer(pick(stockMinimoField)) : null,
      stock: integer(stockRaw),
    })
  }

  if (!rows.length) throw new Error('La planilla no tiene filas con nombre de producto.')

  // Códigos repetidos: se queda con la fila que tenga precio; si no, la primera.
  const byCode = new Map()
  const unique = []
  for (const row of rows) {
    if (!row.codigoBarras) {
      unique.push(row)
      continue
    }
    const prev = byCode.get(row.codigoBarras)
    if (!prev) {
      byCode.set(row.codigoBarras, row)
      unique.push(row)
      continue
    }
    const ganaLaNueva = row.precioVentaCents > 0 && prev.precioVentaCents === 0
    addIssue(
      'codigo-repetido',
      row.fila,
      row.nombre,
      `El código ${row.codigoBarras} ya estaba en la fila ${prev.fila}; ${
        ganaLaNueva
          ? 'se conserva esta porque tiene precio.'
          : 'se conserva la primera aparición.'
      }`,
    )
    if (ganaLaNueva) {
      unique[unique.indexOf(prev)] = row
      byCode.set(row.codigoBarras, row)
    }
  }

  // `fila` es solo para los avisos: no forma parte del producto.
  const limpio = unique.map((row) => {
    const copy = { ...row }
    delete copy.fila
    return copy
  })

  return { rows: limpio, issues, total, hasStockColumn: stockField >= 0 }
}

/** Compatibilidad: solo las filas. */
export function rowsFromMatrix(matrix) {
  return parseMatrix(matrix).rows
}

// --------------------------------------------------------------------------
// CSV
// --------------------------------------------------------------------------

/** Parser de CSV tolerante: comillas, comas o punto y coma, y saltos Windows. */
export function parseCsvMatrix(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false

  const pushCell = () => {
    row.push(cell)
    cell = ''
  }

  const pushRow = () => {
    pushCell()
    if (row.some((value) => String(value).trim())) rows.push(row)
    row = []
  }

  // Se descarta el BOM que agrega Excel al guardar como CSV.
  const clean = text.replace(/^\uFEFF/, '')

  // Excel en español suele guardar CSV separado por ";" en vez de ",".
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? ''
  const delimiter =
    (firstLine.match(/;/g) ?? []).length > (firstLine.match(/,/g) ?? []).length ? ';' : ','

  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index]

    if (char === '"') {
      if (quoted && clean[index + 1] === '"') {
        cell += '"'
        index += 1
      } else {
        quoted = !quoted
      }
    } else if (char === delimiter && !quoted) {
      pushCell()
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && clean[index + 1] === '\n') index += 1
      pushRow()
    } else {
      cell += char
    }
  }

  if (cell.length || row.length) pushRow()
  return rows
}

// --------------------------------------------------------------------------
// Archivo
// --------------------------------------------------------------------------

export const ACCEPTED_FILES = '.csv,.xls,.xlsx,text/csv,application/vnd.ms-excel'

export function isSpreadsheet(file) {
  const name = (file?.name ?? '').toLowerCase()
  return name.endsWith('.csv') || name.endsWith('.xls') || name.endsWith('.xlsx')
}

/**
 * Lee un archivo de productos y devuelve las filas normalizadas más los avisos
 * que hay que mostrar antes de importar.
 * @param {File} file
 * @returns {Promise<{rows: Array<object>, issues: Array<object>, total: number, sheetName: string|null}>}
 */
export async function readProductSheet(file) {
  if (!file) throw new Error('No se eligió ningún archivo.')

  if (!isSpreadsheet(file)) {
    throw new Error('El archivo tiene que ser Excel (.xls o .xlsx) o CSV.')
  }

  if (file.name.toLowerCase().endsWith('.csv')) {
    return { ...parseMatrix(parseCsvMatrix(await file.text())), sheetName: null }
  }

  // SheetJS pesa: se carga solo cuando hace falta.
  const XLSX = await import('xlsx')
  const buffer = await file.arrayBuffer()

  let workbook
  try {
    workbook = XLSX.read(buffer, { type: 'array' })
  } catch {
    throw new Error('No se pudo abrir el Excel. Revisá que el archivo no esté dañado.')
  }

  if (!workbook.SheetNames.length) throw new Error('El Excel no tiene hojas.')

  let lastError = null
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name]
    if (!sheet) continue
    const matrix = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      blankrows: false,
      raw: true,
      defval: '',
    })
    try {
      const parsed = parseMatrix(matrix)
      if (parsed.rows.length) return { ...parsed, sheetName: name }
    } catch (error) {
      lastError = error
    }
  }

  if (lastError) throw lastError
  throw new Error('No encontré productos en el Excel.')
}

/** Compatibilidad: solo las filas. */
export async function readProductRows(file) {
  return (await readProductSheet(file)).rows
}
