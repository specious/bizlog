import { createSignal, createEffect, onCleanup, For, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import AttachmentTile from './AttachmentTile.jsx'
import AttachmentViewer from './AttachmentViewer.jsx'
import ExistingEvidence from './ExistingEvidence.jsx'
import FieldLabel from './FieldLabel.jsx'
import Icon from './Icon.jsx'
import { availableSources } from '../lib/attachment-sources.js'
import { preloadDrivePicker } from '../lib/drive-picker.js'
import { compressImage } from '../lib/image.js'
import { makeId } from '../lib/id.js'
import { renderPdfThumbnail, releasePdf } from '../lib/pdf.js'
import { showToast } from '../lib/store.js'
import {
  KIND_META,
  MAX_FILE_BYTES,
  MAX_FILES_PER_ENTRY,
  canShowAsImage,
  formatBytes,
  kindOf,
  sameFile,
} from '../lib/attachments.js'

//
// The staging area for an entry's evidence, shared by both entry forms for
// both creating and editing. Files are gathered here from any source (see
// attachment-sources.js), shown as recognisable previews that open full
// size on tap, and only leave when the form saves. Nothing is uploaded
// from here — this component's whole output is `onChange(files)`, the
// current list of ready File objects, which the parent hands to the outbox
// or the ledger.
//
// It owns every blob URL it creates for previews and revokes each when its
// file is removed and when the tray unmounts — createObjectURL URLs aren't
// garbage-collected, so leaving that to callers was a leak waiting to
// happen (the same reason the old PhotoPicker owned its preview).
//
// `onBusyChange(true)` is reported while a file is being prepared or
// fetched, so the form can hold its Save button: saving mid-compression
// would silently drop the file that hadn't finished.
//
// existingUrl is for editing an entry that's already in the Sheet: a link
// to whatever's attached in Drive, shown as previews (ExistingEvidence). New
// files are added to it, not swapped in for it (see evidence.js's
// addEvidence).
//
// initialFiles is for editing an entry that hasn't synced yet: its files
// are still held locally, so they start out staged here — removable and
// replaceable like any others — and what the tray reports on save is the
// entry's complete new set. They were prepared when first added, so they
// aren't compressed a second time.
//
export default function AttachmentTray(props) {
  const sources = availableSources()
  // { id, file, origin, status: 'processing' | 'ready', previewUrl?, thumbUrl?, pageCount? }
  const [items, setItems] = createStore([])
  const [viewingIndex, setViewingIndex] = createSignal(null)
  const [fetchingFrom, setFetchingFrom] = createSignal(null)
  const [dragDepth, setDragDepth] = createSignal(0)

  const readyItems = () => items.filter((item) => item.status === 'ready')

  createEffect(() => props.onChange?.(readyItems().map((item) => item.file)))
  createEffect(() =>
    props.onBusyChange?.(
      items.some((item) => item.status === 'processing') || fetchingFrom() !== null,
    ),
  )

  preloadDrivePicker()

  onCleanup(() => {
    for (const item of items) release(item)
  })

  function release(item) {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
    if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl)
    if (kindOf(item.file) === 'pdf') releasePdf(item.file)
  }

  const find = (id) => items.find((item) => item.id === id)

  function removeItem(id) {
    const item = find(id)
    if (!item) return
    release(item)
    setItems((list) => list.filter((i) => i.id !== id))
  }

  function removeFromViewer(id) {
    removeItem(id)
    const left = readyItems().length
    if (left === 0) setViewingIndex(null)
    else setViewingIndex((i) => Math.min(i, left - 1))
  }

  async function prepare(id) {
    const original = find(id).file
    if (kindOf(original) === 'image') {
      const file = await compressImage(original)
      // Removed while it was being compressed.
      if (!find(id)) return
      if (file.size > MAX_FILE_BYTES) {
        removeItem(id)
        showToast(
          `${original.name} is too large — the limit is ${formatBytes(MAX_FILE_BYTES)}`,
          'error',
        )
        return
      }
      setItems((i) => i.id === id, {
        file,
        status: 'ready',
        previewUrl: canShowAsImage(file) ? URL.createObjectURL(file) : null,
      })
      return
    }

    setItems((i) => i.id === id, 'status', 'ready')
    if (kindOf(original) === 'pdf') await thumbnailPdf(id)
  }

  // The thumbnail arrives after the tile does; until then the tile reads
  // "PDF", which is already recognisable. A PDF that can't be rendered just
  // keeps that tile.
  async function thumbnailPdf(id) {
    try {
      const { blob, pageCount } = await renderPdfThumbnail(find(id).file)
      if (find(id)) setItems((i) => i.id === id, { thumbUrl: URL.createObjectURL(blob), pageCount })
    } catch {
      // Keep the tile; the viewer reports it if opened.
    }
  }

  function seed(files) {
    const staged = files.slice(0, MAX_FILES_PER_ENTRY).map((file) => ({
      id: makeId(),
      file,
      origin: { name: file.name, size: file.size, lastModified: file.lastModified },
      status: 'ready',
      previewUrl: canShowAsImage(file) ? URL.createObjectURL(file) : null,
    }))
    setItems(staged)
    for (const item of staged) if (kindOf(item.file) === 'pdf') thumbnailPdf(item.id)
  }

  function addFiles(incoming) {
    const added = []
    for (const file of incoming) {
      if (items.some((item) => sameFile(item.origin, file))) continue
      if (items.length + added.length >= MAX_FILES_PER_ENTRY) {
        showToast(`Up to ${MAX_FILES_PER_ENTRY} files per entry`, 'error')
        break
      }
      // Images are checked after compression (a 12MB photo shrinks to a
      // few hundred KB); everything else is stored as it came.
      if (kindOf(file) !== 'image' && file.size > MAX_FILE_BYTES) {
        showToast(
          `${file.name} is too large — the limit is ${formatBytes(MAX_FILE_BYTES)}`,
          'error',
        )
        continue
      }
      added.push({
        id: makeId(),
        file,
        origin: { name: file.name, size: file.size, lastModified: file.lastModified },
        status: 'processing',
      })
    }
    if (added.length === 0) return
    setItems((list) => [...list, ...added])
    for (const item of added) prepare(item.id)
  }

  function handleInput(e) {
    // Copy before clearing: resetting the input empties the live FileList,
    // and without a reset, choosing the same file twice in a row (after
    // removing it) wouldn't fire a change event the second time.
    const files = Array.from(e.currentTarget.files || [])
    e.currentTarget.value = ''
    addFiles(files)
  }

  async function runPicker(source) {
    setFetchingFrom(source.id)
    try {
      addFiles(await source.pick())
    } catch (err) {
      showToast(`${source.label}: ${err.message}`, 'error')
    } finally {
      setFetchingFrom(null)
    }
  }

  const carriesFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files')

  function handleDragEnter(e) {
    if (!carriesFiles(e)) return
    e.preventDefault()
    setDragDepth((n) => n + 1)
  }

  function handleDragOver(e) {
    if (carriesFiles(e)) e.preventDefault()
  }

  function handleDragLeave(e) {
    if (carriesFiles(e)) setDragDepth((n) => Math.max(0, n - 1))
  }

  function handleDrop(e) {
    if (!carriesFiles(e)) return
    e.preventDefault()
    setDragDepth(0)
    addFiles(Array.from(e.dataTransfer.files))
  }

  // After the helpers above, which seeding uses.
  if (props.initialFiles?.length) seed(props.initialFiles)

  const totalBytes = () => items.reduce((sum, item) => sum + item.file.size, 0)

  const captionMeta = (item) => {
    if (item.status === 'processing') return 'Preparing…'
    const parts = [KIND_META[kindOf(item.file)].label, formatBytes(item.file.size)]
    if (item.pageCount)
      parts.splice(1, 0, `${item.pageCount} ${item.pageCount === 1 ? 'page' : 'pages'}`)
    return parts.join(' · ')
  }

  return (
    <fieldset
      class="field chip-fieldset att"
      classList={{ 'is-dragging': dragDepth() > 0 }}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <FieldLabel as="legend" hint={props.hint}>
        {props.label}
      </FieldLabel>

      <Show when={items.length > 0 || props.existingUrl}>
        <ul class="att-grid">
          <Show when={props.existingUrl}>
            <ExistingEvidence url={props.existingUrl} />
          </Show>

          <For each={items}>
            {(item) => (
              <li class="att-item">
                <div class="att-cell">
                  <button
                    type="button"
                    class="att-preview"
                    disabled={item.status !== 'ready'}
                    onClick={() => setViewingIndex(readyItems().indexOf(item))}
                    aria-label={`View ${item.file.name}`}
                  >
                    <AttachmentTile
                      file={item.file}
                      previewUrl={item.previewUrl}
                      thumbUrl={item.thumbUrl}
                      busy={item.status === 'processing'}
                    />
                  </button>
                  <button
                    type="button"
                    class="att-remove"
                    onClick={() => removeItem(item.id)}
                    aria-label={`Remove ${item.file.name}`}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                <div class="att-caption">
                  <strong title={item.file.name}>{item.file.name}</strong>
                  <span>{captionMeta(item)}</span>
                </div>
              </li>
            )}
          </For>
        </ul>
      </Show>

      <Show when={items.length > 0}>
        <p class="att-summary" aria-live="polite">
          {items.length} {items.length === 1 ? 'file' : 'files'} · {formatBytes(totalBytes())} · Tap
          one to view it full size
          <Show when={props.existingUrl}>. New files are added to the current attachment.</Show>
        </p>
      </Show>

      <div
        class="att-sources"
        classList={{ 'is-compact': items.length > 0 || !!props.existingUrl }}
        style={{ '--sources': sources.length }}
      >
        <For each={sources}>
          {(source) =>
            source.kind === 'input' ? (
              <label class="att-source">
                <input
                  type="file"
                  accept={source.accept}
                  capture={source.capture}
                  multiple={source.multiple}
                  onChange={handleInput}
                />
                <Icon name={source.icon} />
                <span>{source.label}</span>
              </label>
            ) : (
              <button
                type="button"
                class="att-source"
                disabled={fetchingFrom() !== null}
                onClick={() => runPicker(source)}
              >
                <Icon name={source.icon} />
                <span>{fetchingFrom() === source.id ? 'Getting files…' : source.label}</span>
              </button>
            )
          }
        </For>
      </div>

      <Show when={items.length === 0 && !props.existingUrl}>
        <p class="att-hint">
          Photos, PDFs and other files · up to {formatBytes(MAX_FILE_BYTES)} each
        </p>
      </Show>

      <div class="att-drop" aria-hidden="true">
        <Icon name="plus" />
        Drop to attach
      </div>

      <Show when={viewingIndex() !== null}>
        <AttachmentViewer
          items={readyItems()}
          index={viewingIndex()}
          onIndex={setViewingIndex}
          onClose={() => setViewingIndex(null)}
          onRemove={removeFromViewer}
        />
      </Show>
    </fieldset>
  )
}
