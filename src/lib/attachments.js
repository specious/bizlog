import { getLocale } from './locale.js'

//
// Everything the attachment UI needs to know about a file that doesn't
// involve the DOM: what kind of thing it is (which decides its tile and
// how it opens), how big it is in words, and how to recognise a Drive link
// already stored in a Sheet row. Pure functions, so they're unit-tested.
//
// A "kind" is about recognisability — the tile a business owner scans for
// ("that's the PDF invoice, that's the photo") — while a "preview mode" is
// about what the viewer can actually render. They differ on purpose: a
// spreadsheet gets a green spreadsheet tile but, unless it's a CSV, can't
// be opened in-app.
//

//
// Both limits are build-time settings (VITE_MAX_FILE_MB and
// VITE_MAX_FILES_PER_ENTRY — see .env.example), with these defaults. A
// value that's unset, blank, zero or not a number falls back to the
// default rather than silently disabling the limit. `env` is read through
// `?? {}` because this module is also loaded by the Node test runner,
// where there is no import.meta.env.
//
// The size limit exists because Drive's multipart upload (see
// google-api.js) is one request with a timeout, and these files also sit
// in IndexedDB until they sync — past some size, a flaky mobile
// connection turns "attached" into "stuck". Raising it is fine; the
// upload timeout scales with file size (uploadTimeoutMs), but a very
// large file on a weak connection will still be slow to sync.
//
export function limitFromEnv(raw, fallback) {
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

const env = import.meta.env ?? {}
export const MAX_FILE_BYTES = limitFromEnv(env.VITE_MAX_FILE_MB, 25) * 1024 * 1024
export const MAX_FILES_PER_ENTRY = limitFromEnv(env.VITE_MAX_FILES_PER_ENTRY, 10)

export const KIND_META = {
  image: { label: 'Image', tone: 'teal' },
  pdf: { label: 'PDF', tone: 'red' },
  doc: { label: 'Document', tone: 'blue' },
  sheet: { label: 'Spreadsheet', tone: 'green' },
  slides: { label: 'Slides', tone: 'amber' },
  text: { label: 'Text', tone: 'slate' },
  archive: { label: 'Archive', tone: 'slate' },
  other: { label: 'File', tone: 'slate' },
}

const EXTENSION_KINDS = {
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'avif', 'bmp', 'tif', 'tiff'],
  pdf: ['pdf'],
  doc: ['doc', 'docx', 'odt', 'rtf', 'pages'],
  sheet: ['xls', 'xlsx', 'ods', 'csv', 'tsv', 'numbers'],
  slides: ['ppt', 'pptx', 'odp', 'key'],
  text: ['txt', 'md', 'log', 'json', 'xml', 'eml'],
  archive: ['zip', 'gz', 'tar', '7z', 'rar'],
}

const KIND_BY_EXTENSION = Object.fromEntries(
  Object.entries(EXTENSION_KINDS).flatMap(([kind, exts]) => exts.map((ext) => [ext, kind])),
)

// Formats the viewer can show as plain text.
const TEXT_PREVIEW_EXTENSIONS = new Set(['txt', 'md', 'log', 'json', 'xml', 'csv', 'tsv'])

// Browsers can decode and paint these; HEIC/HEIF are images (kind) but
// only Safari can show them, which the tile's <img> handles by falling
// back to the kind tile on error.
const BROWSER_IMAGE_TYPES = /^image\/(jpeg|png|gif|webp|avif|bmp|heic|heif)/

export function extensionOf(name = '') {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(name)
  return match ? match[1].toLowerCase() : ''
}

//
// A name for showing in a tile's caption. Files the app put in Drive are
// named `<date> <vendor or route> [<id>] (<n>).<ext>` so that they can be
// matched to their Sheet row (see entry-format.js) — useful in Drive, but
// in a caption the part that fits is the date, which every file on the
// screen shares. Those become "Attachment 2.pdf"; any other name (a file
// just picked from the device, or from someone else's Drive) is left as it
// is.
//
const APP_FILENAME = /^\d{4}-\d{2}-\d{2} .* \[[0-9a-f]{8}\](?: \((\d+)\))?(\.[A-Za-z0-9]{1,8})?$/

export function displayName(name = '') {
  const match = APP_FILENAME.exec(name)
  if (!match) return name
  const [, n, ext = ''] = match
  return `Attachment${n ? ` ${n}` : ''}${ext}`
}

export function kindOf(file) {
  const type = file.type || ''
  if (type.startsWith('image/')) return 'image'
  if (type === 'application/pdf') return 'pdf'
  const byExtension = KIND_BY_EXTENSION[extensionOf(file.name)]
  if (byExtension) return byExtension
  if (type.startsWith('text/')) return 'text'
  return 'other'
}

// 'image' | 'pdf' | 'text' | 'none' — what AttachmentViewer can render.
export function previewModeOf(file) {
  const kind = kindOf(file)
  if (kind === 'image') return 'image'
  if (kind === 'pdf') return 'pdf'
  const ext = extensionOf(file.name)
  if (TEXT_PREVIEW_EXTENSIONS.has(ext) || (file.type || '').startsWith('text/')) return 'text'
  return 'none'
}

export function canShowAsImage(file) {
  return kindOf(file) === 'image' && (!file.type || BROWSER_IMAGE_TYPES.test(file.type))
}

// Short label for a file-type tile: the extension where there is one
// ("DOCX"), else the kind's own name ("File").
export function badgeLabel(file) {
  const ext = extensionOf(file.name)
  return ext ? ext.toUpperCase() : KIND_META[kindOf(file)].label
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  const mb = bytes / (1024 * 1024)
  // One decimal under 10 MB, as the locale writes it ("1,5 MB").
  const shown =
    mb < 10
      ? mb.toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })
      : Math.round(mb).toLocaleString(getLocale())
  return `${shown} MB`
}

// Two picks of the same file in a row (a double tap, or re-choosing
// something already staged) shouldn't stage it twice.
export function sameFile(a, b) {
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified
}

//
// A Sheet row's evidence link, parsed back into what it points at in Drive
// — the edit flow needs the id to add files to what's already attached.
// Anything that isn't a recognisable Drive file or folder link (someone
// pasted their own URL into the cell) gives null.
//
export function driveRefFromUrl(url) {
  if (!url) return null
  const folder = /\/folders\/([\w-]+)/.exec(url)
  if (folder) return { kind: 'folder', id: folder[1] }
  const file = /\/file\/d\/([\w-]+)/.exec(url) || /[?&]id=([\w-]+)/.exec(url)
  if (file) return { kind: 'file', id: file[1] }
  return null
}
