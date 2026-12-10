// ---------------------------------------------------------------------------
// Lector de códigos de barras con la cámara.
//
// Pide permiso para usar la cámara, busca un código de barras en el video y
// devuelve el texto detectado. Se muestra como panel dentro del formulario
// que lo abre (no como diálogo aparte) y apaga la cámara al desmontarse.
//
// ZXing se carga con `import()` recién al abrir el escáner, para no pesar en el
// arranque de la app.
// ---------------------------------------------------------------------------
import { useEffect, useRef, useState } from 'react'

import Icon from '../Icon.jsx'
import Button from './Button.jsx'

const SCAN_HINT = 'Acercá el código de barras al recuadro y mantené el pulso firme.'

function describeError(cause) {
  const name = cause?.name ?? ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'No diste permiso para usar la cámara. Habilitala desde el candado de la barra de direcciones y volvé a intentar.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No encontré ninguna cámara conectada. Podés escribir el código a mano.'
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'La cámara está siendo usada por otra aplicación. Cerrala y volvé a intentar.'
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return 'Este navegador no permite usar la cámara desde acá. Abrí la app por HTTPS o en localhost.'
  }
  return cause?.message || 'No se pudo abrir la cámara.'
}

export default function BarcodeScanner({ onClose, onDetected }) {
  const videoRef = useRef(null)
  const controlsRef = useRef(null)
  const doneRef = useRef(false)

  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState('starting')
  const [error, setError] = useState('')
  const [code, setCode] = useState('')

  // Se leen desde refs para no reiniciar la cámara en cada render.
  const detectedRef = useRef(onDetected)
  const closeRef = useRef(onClose)
  useEffect(() => {
    detectedRef.current = onDetected
    closeRef.current = onClose
  })

  useEffect(() => {
    let cancelled = false
    doneRef.current = false

    const stop = () => {
      try {
        controlsRef.current?.stop()
      } catch {
        // El lector ya estaba detenido.
      }
      controlsRef.current = null
      const stream = videoRef.current?.srcObject
      if (stream) {
        stream.getTracks().forEach((track) => track.stop())
        videoRef.current.srcObject = null
      }
    }

    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('error')
        setError(describeError())
        return
      }

      try {
        const { BrowserMultiFormatOneDReader } = await import('@zxing/browser')
        if (cancelled) return

        // Solo códigos de barras lineales (EAN, UPC, Code 128…), que son los
        // que usa el comercio. Así no se "cuela" un QR de un cartel.
        const reader = new BrowserMultiFormatOneDReader(undefined, {
          delayBetweenScanAttempts: 100,
        })

        const controls = await reader.decodeFromConstraints(
          {
            audio: false,
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          },
          videoRef.current,
          (result) => {
            if (!result || doneRef.current) return
            doneRef.current = true
            const text = result.getText()
            setCode(text)
            setStatus('found')
            stop()
            detectedRef.current?.(text)
            // Deja ver el código un instante antes de apagar la cámara.
            setTimeout(() => closeRef.current?.(), 420)
          },
        )

        if (cancelled) {
          controls.stop()
          return
        }

        controlsRef.current = controls
        setStatus('scanning')
      } catch (cause) {
        if (cancelled) return
        setStatus('error')
        setError(describeError(cause))
      }
    })()

    return () => {
      cancelled = true
      doneRef.current = true
      stop()
    }
  }, [attempt])

  const retry = () => {
    setStatus('starting')
    setError('')
    setCode('')
    setAttempt((current) => current + 1)
  }

  return (
    <div className="scanner" role="region" aria-label="Escáner de códigos de barras">
      <div className={`scanner__stage is-${status}`}>
        <video
          ref={videoRef}
          className="scanner__video"
          autoPlay
          muted
          playsInline
          aria-label="Vista de la cámara para escanear"
        />

        {status === 'scanning' || status === 'starting' ? (
          <div className="scanner__frame" aria-hidden="true">
            <span className="scanner__laser" />
          </div>
        ) : null}

        {status === 'starting' ? (
          <div className="scanner__overlay">
            <Icon name="camera" size={26} />
            <span>Encendiendo la cámara…</span>
          </div>
        ) : null}

        {status === 'found' ? (
          <div className="scanner__overlay scanner__overlay--ok">
            <Icon name="check" size={26} />
            <span>{code}</span>
          </div>
        ) : null}

        {status === 'error' ? (
          <div className="scanner__overlay scanner__overlay--error">
            <Icon name="alert" size={26} />
            <span>{error}</span>
          </div>
        ) : null}
      </div>

      <p className="scanner__hint" role="status" aria-live="polite">
        {status === 'scanning'
          ? SCAN_HINT
          : status === 'found'
            ? `Código detectado: ${code}`
            : status === 'error'
              ? 'Sin cámara no hay problema: el campo sigue abierto para escribir el código.'
              : 'Preparando la cámara…'}
      </p>

      <div className="row wrap">
        {status === 'error' ? (
          <Button size="sm" variant="primary" icon="refresh" onClick={retry}>
            Reintentar
          </Button>
        ) : null}
        <Button size="sm" variant="secondary" icon="x" onClick={onClose}>
          {status === 'error' ? 'Escribir a mano' : 'Apagar cámara'}
        </Button>
        <span className="muted" style={{ fontSize: 12 }}>
          La imagen no se guarda ni se envía.
        </span>
      </div>
    </div>
  )
}
