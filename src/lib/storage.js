// ---------------------------------------------------------------------------
// Almacenamiento persistente.
// Si el navegador lo concede, no borra IndexedDB cuando le falta espacio.
// ---------------------------------------------------------------------------

export async function requestPersistentStorage() {
  if (!navigator.storage?.persist) return { supported: false, persisted: false }

  const already = await navigator.storage.persisted?.()
  if (already) return { supported: true, persisted: true }

  const persisted = await navigator.storage.persist()
  return { supported: true, persisted }
}

export async function storageInfo() {
  if (!navigator.storage?.estimate) return null
  const { usage = 0, quota = 0 } = await navigator.storage.estimate()
  const persisted = (await navigator.storage.persisted?.()) ?? false
  return {
    usage,
    quota,
    persisted,
    percent: quota ? Math.round((usage / quota) * 100) : 0,
  }
}

export function formatBytes(bytes) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}
