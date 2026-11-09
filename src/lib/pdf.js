import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

//
// PDF rendering, via pdf.js, loaded only when a PDF is first staged — it's
// ~500KB plus a ~1.3MB worker, which nobody attaching a photo should pay
// for. The "legacy" build is used on purpose: it targets older browsers
// than the standard one, and this app runs as a home-screen PWA on phones
// that don't always update promptly. (Why not just show PDFs in an
// <iframe>? iOS Safari renders only the first page there, with no way to
// scroll — useless for checking a multi-page invoice.)
//
// Parsed documents are cached per File so the thumbnail, the viewer, and
// every zoom change share one parse; releasePdf frees the worker's copy
// when a file is removed from the tray.
//
let pdfjsPromise = null
const documents = new WeakMap()

function loadPdfjs() {
  pdfjsPromise ??= import('pdfjs-dist/legacy/build/pdf.min.mjs').then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
    return pdfjs
  })
  return pdfjsPromise
}

export function loadPdf(file) {
  let doc = documents.get(file)
  if (!doc) {
    doc = (async () => {
      const [pdfjs, buffer] = await Promise.all([loadPdfjs(), file.arrayBuffer()])
      // getDocument takes ownership of the buffer it's handed (it's
      // transferred to the worker), which is fine: it was read just now.
      return pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise
    })()
    // A failed parse stays cached as a rejection, so the tile and the
    // viewer agree on "this one can't be previewed" without re-parsing.
    documents.set(file, doc)
  }
  return doc
}

export function releasePdf(file) {
  const doc = documents.get(file)
  documents.delete(file)
  doc?.then((d) => d.destroy()).catch(() => {})
}

//
// Draws one page to a canvas `cssWidth` CSS pixels wide (backing store at
// the device pixel ratio, capped so a zoomed page on a phone can't ask for
// a canvas the browser will refuse to allocate).
//
const MAX_CANVAS_PX = 2800

export async function renderPdfPage(doc, pageNumber, canvas, cssWidth) {
  const page = await doc.getPage(pageNumber)
  const base = page.getViewport({ scale: 1 })
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  const pixelWidth = Math.min(cssWidth * dpr, MAX_CANVAS_PX)
  const viewport = page.getViewport({ scale: pixelWidth / base.width })
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  canvas.style.aspectRatio = `${base.width} / ${base.height}`
  await page.render({ canvas, viewport }).promise
  page.cleanup()
}

// First-page thumbnail as a JPEG Blob, plus the page count for the tile's
// caption.
export async function renderPdfThumbnail(file, cssWidth = 240) {
  const doc = await loadPdf(file)
  const canvas = document.createElement('canvas')
  await renderPdfPage(doc, 1, canvas, cssWidth)
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8))
  if (!blob) throw new Error("Couldn't render PDF thumbnail")
  return { blob, pageCount: doc.numPages }
}
