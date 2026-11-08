//
// A receipt photo straight off a phone camera can be 10-20MB at full
// resolution — total overkill for a document that just needs to stay
// legible, and a real liability on a mobile connection against our
// upload timeout. This downscales to a longest edge of maxDimension and
// re-encodes as JPEG before the file ever reaches enqueueEntry, so what
// sits in IndexedDB (and later gets uploaded) is already small.
//
export async function compressImage(file, { maxDimension = 1600, quality = 0.82 } = {}) {
  // Not a raster image (or already small) — nothing useful to do.
  if (!file.type.startsWith('image/')) return file

  let bitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    // Decode failure — an unsupported format (some HEIC variants outside
    // Apple's own browsers), a corrupt file, whatever. Upload the
    // original rather than lose the photo entirely.
    return file
  }

  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height))
    if (scale === 1 && file.size < 1_500_000) {
      // Already small and already within bounds — recompressing would
      // only spend CPU for no size benefit.
      return file
    }

    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const ctx = canvas.getContext('2d')
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!blob) return file

    const base = (file.name || 'receipt').replace(/\.[^.]+$/, '')
    return new File([blob], `${base}.jpg`, { type: 'image/jpeg' })
  } finally {
    bitmap.close()
  }
}
