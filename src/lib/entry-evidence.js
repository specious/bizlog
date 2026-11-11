import { createSignal, onCleanup } from 'solid-js'
import { createStore } from 'solid-js/store'
import { canShowAsImage, displayName, kindOf } from './attachments.js'
import { localFilesOf } from './entry-files.js'
import { downloadEvidenceFile, listEvidenceFiles } from './evidence.js'
import { makeThumbnail } from './thumbnails.js'
import { releasePdf } from './pdf.js'

//
// The files behind an entry, as items the viewer (AttachmentViewer) and
// the tile grids can both use — wherever they currently live:
//   still on this device  → opened from memory, instantly and offline;
//   in Drive (synced)     → the folder is listed once, and each file is
//                           downloaded only when it's first looked at.
// Everything that shows an entry's files goes through this, so there is one
// place that knows how to fetch them, make pictures of them, and clean up.
//
// Items are { id, name, file?, meta?, info?, status?, previewUrl?, thumbUrl?,
// error?, href?, driveUrl? }. `name` is what to call the file, fixed for the
// item's life: the name the file had when it was attached, where the entry
// remembers it (Drive's copy is named by the app, not the person), so a
// caption doesn't change as the listing and download come in. `meta` ({ name, type, size }) stands in for `file`
// until it's been downloaded; `status` is 'loading' | 'failed' | 'ready'
// (absent = not requested yet, which is what makes the viewer ask).
//
// Options:
//   eager       — also download the small files right away (two at a
//                 time) and draw their thumbnails; for a grid that has to
//                 show pictures without anyone opening anything. Large
//                 files wait to be opened.
//   startIndex  — which file the viewer opens on.
//   onDescribed — called once an eager pass has the whole set, with
//                 [{ name, size, type, thumb }] — the same record an entry
//                 keeps after syncing (see thumbnails.js), so an entry that
//                 lost its thumbnails can get them back.
//
// Must be called inside a component: it registers its own cleanup, which
// revokes every object URL it made.
//
const EAGER_MAX_BYTES = 6 * 1024 * 1024
const EAGER_PARALLEL = 2
const UNKNOWN_META = { name: 'Attachment', type: '', size: 0 }

export function createEntryEvidence(entry, options = {}) {
  const { eager = false, startIndex = 0, onDescribed } = options
  const [items, setItems] = createStore([])
  const [index, setIndex] = createSignal(startIndex)
  const [phase, setPhase] = createSignal('ready') // 'listing' | 'ready' | 'failed'
  const [error, setError] = createSignal(null)

  const urls = new Set()
  const thumbBlobs = new Map()
  let disposed = false
  let loadFailed = false

  const makeUrl = (blob) => {
    const url = URL.createObjectURL(blob)
    urls.add(url)
    return url
  }
  const previewFor = (file) => (canShowAsImage(file) ? makeUrl(file) : null)
  const known = entry.attachments ?? []
  const knownThumb = (i) => (known[i]?.thumb ? makeUrl(known[i].thumb) : undefined)

  onCleanup(() => {
    disposed = true
    for (const url of urls) URL.revokeObjectURL(url)
    for (const item of items) {
      if (item.file && kindOf(item.file) === 'pdf') releasePdf(item.file)
    }
  })

  function fail(message) {
    setPhase('failed')
    setError(message)
    setItems([
      {
        id: 'failed',
        name: (known[0] ?? UNKNOWN_META).name,
        meta: known[0] ?? UNKNOWN_META,
        status: 'failed',
        error: message,
        href: entry.evidenceUrl,
      },
    ])
  }

  async function attachFile(id, file) {
    // Pictures the entry already kept (or a prior load made) are reused.
    const hasThumb = items.find((i) => i.id === id)?.thumbUrl
    const thumb = hasThumb ? null : await makeThumbnail(file)
    if (disposed) return
    if (thumb) thumbBlobs.set(id, thumb)
    setItems((i) => i.id === id, {
      file,
      status: 'ready',
      previewUrl: previewFor(file),
      ...(thumb ? { thumbUrl: makeUrl(thumb) } : {}),
    })
  }

  async function load(item) {
    if (item.file || !item.info) return
    const id = item.id
    setItems((i) => i.id === id, 'status', 'loading')
    try {
      await attachFile(id, await downloadEvidenceFile(item.info))
    } catch (err) {
      loadFailed = true
      if (!disposed) {
        setItems((i) => i.id === id, {
          status: 'failed',
          error: err.message,
          href: entry.evidenceUrl,
        })
      }
    }
  }

  async function eagerLoad() {
    const queue = items.filter((i) => !i.file && (i.meta?.size || 0) <= EAGER_MAX_BYTES)
    const worker = async () => {
      for (let item = queue.shift(); item && !disposed; item = queue.shift()) await load(item)
    }
    await Promise.all(Array.from({ length: EAGER_PARALLEL }, worker))
    if (disposed || loadFailed || !onDescribed) return
    onDescribed(
      items.map((i, n) => ({
        name: i.name,
        size: i.meta?.size ?? i.file.size,
        type: i.meta?.type ?? i.file.type,
        thumb: thumbBlobs.get(i.id) ?? known[n]?.thumb ?? null,
      })),
    )
  }

  async function listFromDrive() {
    try {
      const infos = await listEvidenceFiles(entry.evidenceUrl)
      if (disposed) return
      if (infos.length === 0) return fail('No files were found in Drive for this entry.')
      // Where the entry already kept thumbnails, carry them over to the real
      // items — same order, since files are numbered as they were attached.
      const carry = items.length === infos.length ? items.map((i) => i.thumbUrl) : []
      // Likewise the original names: Drive's are the app's, which say nothing
      // about what the file was. A file from anywhere else keeps its own.
      const nameOf = (info, i) =>
        known.length === infos.length && displayName(info.name) !== info.name
          ? known[i].name
          : info.name
      setItems(
        infos.map((info, i) => ({
          id: info.id,
          name: nameOf(info, i),
          info,
          meta: { name: info.name, type: info.mimeType, size: Number(info.size) || 0 },
          driveUrl: `https://drive.google.com/file/d/${info.id}/view`,
          thumbUrl: carry[i],
        })),
      )
      setIndex((i) => Math.min(i, infos.length - 1))
      setPhase('ready')
      if (eager) await eagerLoad()
    } catch (err) {
      if (!disposed) fail(err.message)
    }
  }

  const local = localFilesOf(entry)
  if (local.length > 0) {
    setItems(
      local.map((file, i) => ({
        id: `local-${i}`,
        name: file.name,
        file,
        status: 'ready',
        previewUrl: previewFor(file),
        thumbUrl: knownThumb(i),
      })),
    )
  } else if (entry.evidenceUrl) {
    setPhase('listing')
    // Placeholders in the meantime: the right number of tiles, with the
    // names and pictures the entry kept. They're 'loading' so the viewer
    // doesn't try to download them before there's anything to download.
    setItems(
      known.length
        ? known.map((a, i) => ({
            id: `known-${i}`,
            name: a.name,
            meta: { name: a.name, type: a.type, size: a.size },
            status: 'loading',
            thumbUrl: knownThumb(i),
          }))
        : [{ id: 'listing', name: UNKNOWN_META.name, meta: UNKNOWN_META, status: 'loading' }],
    )
    // Its reads of `items` happen after an await, outside any tracking scope — on purpose.
    // eslint-disable-next-line solid/reactivity
    listFromDrive()
  } else {
    setItems([])
  }

  return { items, index, setIndex, phase, error, load }
}
