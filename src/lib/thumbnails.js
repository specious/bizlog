import { kindOf } from './attachments.js'
import { renderPdfThumbnail } from './pdf.js'

//
// The small pictures an entry keeps after its files have uploaded and been
// dropped from the device (see outbox.js): enough to show recognisable
// thumbnails on the home screen without holding the files themselves. A
// few KB each. Files with no picture (a Word file, a CSV) get null, and
// the list draws the same colour-coded type tile the tray does.
//
// Sharp at the size a phone's cards show them, on a dense screen.
const THUMB_PX = 256

async function imageThumbnail(file) {
  const bitmap = await createImageBitmap(file)
  try {
    // Scale so the *shorter* side is THUMB_PX — the tile crops to a
    // square with object-fit: cover, so a tall receipt keeps its width.
    const scale = Math.min(1, THUMB_PX / Math.min(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.7))
  } finally {
    bitmap.close()
  }
}

export async function makeThumbnail(file) {
  try {
    const kind = kindOf(file)
    if (kind === 'image') return await imageThumbnail(file)
    if (kind === 'pdf') return (await renderPdfThumbnail(file, THUMB_PX)).blob
  } catch {
    // Undecodable (HEIC outside Safari, a damaged PDF) — no thumbnail.
  }
  return null
}

// What an entry remembers about each of its files: enough to list them
// ("2 files · 340 KB"), draw their thumbnails, and recognise their type.
export function describeAttachments(files) {
  return Promise.all(
    files.map(async (file) => ({
      name: file.name,
      size: file.size,
      type: file.type,
      thumb: await makeThumbnail(file),
    })),
  )
}
