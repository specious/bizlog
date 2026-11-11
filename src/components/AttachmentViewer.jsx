import {
  createSignal,
  createEffect,
  createResource,
  on,
  onMount,
  onCleanup,
  Show,
  Switch,
  Match,
} from 'solid-js'
import { Portal } from 'solid-js/web'
import Icon from './Icon.jsx'
import AttachmentTile from './AttachmentTile.jsx'
import { previewModeOf, formatBytes, KIND_META, kindOf, displayName } from '../lib/attachments.js'
import { loadPdf, renderPdfPage } from '../lib/pdf.js'
import { trackOverlay } from '../lib/router.js'
import { fadeOut } from '../lib/fade-out.js'

const MAX_TEXT_CHARS = 200_000
const SWIPE_PX = 60

//
// Full-screen look at one staged file — the point of staging is checking
// what you're about to upload, and a thumbnail can't show whether the
// total on a receipt is legible. Images and PDFs can be zoomed (a PDF is
// re-rendered sharper at 2x, not just scaled up), plain-text files are
// shown as text, and anything else gets a card with a button to open it
// in whatever app the device has for it. Any file that's loaded can be
// downloaded from the header; one that lives in Drive (`driveUrl`) also has
// a button that opens it there.
//
// Items normally carry their `file`. One that doesn't — an entry that has
// already synced, whose files now live only in Drive — carries `meta`
// ({ name, type, size }) so it can be listed, and the viewer asks its owner
// to fetch it the moment it's shown (`onLoad(item)`), showing "Downloading…"
// until `file` appears or `status` becomes 'failed'. Without `onRemove` the
// viewer is read-only: no Remove button.
//
// Rendered in a Portal on <body>, not inside the Sheet: the sheet scrolls
// and is animated, and a fixed-position child of either would be clipped
// or mis-positioned. That puts the viewer outside the sheet's keyboard
// handling too, so Escape and Tab are caught here first (capture phase on
// window, then stopped) — otherwise Escape would close the whole form
// behind the viewer instead of just the viewer.
//
export default function AttachmentViewer(props) {
  let root
  let closeBtn
  let previouslyFocused
  let touchStart = null

  const [zoomed, setZoomed] = createSignal(false)
  const [imageFailed, setImageFailed] = createSignal(false)

  // Back closes the viewer and leaves the form behind it as it was.
  const releaseOverlay = trackOverlay(() => props.onClose())

  const item = () => props.items[props.index]
  // What describes the item: the file itself, or its metadata while the
  // file is still in Drive.
  const desc = () => item().file || item().meta
  // What to call it: the item's own name where it has one (see entry-evidence.js).
  const nameOf = () => item().name ?? desc().name
  const mode = () => {
    const current = item()
    if (!current) return 'none'
    if (!current.file) return current.status === 'failed' ? 'failed' : 'loading'
    const m = previewModeOf(current.file)
    return m === 'image' && (imageFailed() || !current.previewUrl) ? 'none' : m
  }
  const zoomable = () => mode() === 'image' || mode() === 'pdf'

  createEffect(() => {
    const current = item()
    if (current && !current.file && !current.status) props.onLoad?.(current)
  })

  createEffect(
    on(
      () => item()?.id,
      () => {
        setZoomed(false)
        setImageFailed(false)
      },
    ),
  )

  // Hands the file to the browser as a download, under its own name. The
  // object URL is made for the click and let go of straight after — the
  // download has already been started with it by then.
  function download() {
    const file = item().file
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = file.name
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function go(step) {
    const count = props.items.length
    if (count > 1) props.onIndex((props.index + step + count) % count)
  }

  function handleKey(e) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      props.onClose()
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.stopPropagation()
      go(e.key === 'ArrowLeft' ? -1 : 1)
    } else if (e.key === 'Tab') {
      e.stopPropagation()
      if (!root) return
      const focusable = Array.from(root.querySelectorAll('button:not([disabled]), a[href]'))
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
  }

  function handleTouchStart(e) {
    const t = e.touches[0]
    touchStart = e.touches.length === 1 && !zoomed() ? { x: t.clientX, y: t.clientY } : null
  }

  function handleTouchEnd(e) {
    if (!touchStart) return
    const t = e.changedTouches[0]
    const dx = t.clientX - touchStart.x
    const dy = t.clientY - touchStart.y
    touchStart = null
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dy) < Math.abs(dx) / 2) go(dx > 0 ? -1 : 1)
  }

  onMount(() => {
    previouslyFocused = document.activeElement
    window.addEventListener('keydown', handleKey, true)
  })

  // The viewer can open before it has anything to show (an entry's folder
  // is still being listed), so the close button may not exist yet at mount.
  createEffect(
    on(
      () => Boolean(item()),
      (hasItem) => {
        if (hasItem) closeBtn?.focus()
      },
    ),
  )

  onCleanup(() => {
    releaseOverlay()
    fadeOut(root)
    window.removeEventListener('keydown', handleKey, true)
    previouslyFocused?.focus?.()
  })

  return (
    <Portal>
      <Show when={item()}>
        <div
          class="viewer"
          ref={root}
          role="dialog"
          aria-modal="true"
          aria-label={`Viewing ${nameOf()}`}
        >
          <header class="viewer-bar">
            <button
              class="viewer-btn"
              type="button"
              ref={closeBtn}
              onClick={props.onClose}
              aria-label="Close preview"
            >
              <Icon name="close" />
            </button>
            <div class="viewer-title">
              <strong title={nameOf()}>{displayName(nameOf())}</strong>
              <span>
                {KIND_META[kindOf(desc())].label}
                <Show when={desc().size}> · {formatBytes(desc().size)}</Show>
                <Show when={item().pageCount}>
                  {' · '}
                  {item().pageCount} {item().pageCount === 1 ? 'page' : 'pages'}
                </Show>
              </span>
            </div>
            <Show when={item().file}>
              <button
                class="viewer-btn"
                type="button"
                onClick={download}
                aria-label="Download"
                title="Download"
              >
                <Icon name="download" />
              </button>
            </Show>
            <Show when={item().driveUrl}>
              <a
                class="viewer-btn"
                href={item().driveUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open in Google Drive"
                title="Open in Google Drive"
              >
                <Icon name="drive" />
              </a>
            </Show>
            <Show when={zoomable()}>
              <button
                class="viewer-btn"
                type="button"
                onClick={() => setZoomed((z) => !z)}
                aria-label={zoomed() ? 'Zoom out' : 'Zoom in'}
                aria-pressed={zoomed()}
              >
                <Icon name={zoomed() ? 'zoom-out' : 'zoom-in'} />
              </button>
            </Show>
          </header>

          <div class="viewer-stage" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
            <Switch>
              <Match when={mode() === 'image'}>
                <div class="viewer-scroll" classList={{ 'is-zoomed': zoomed() }}>
                  <img
                    class="viewer-image"
                    src={item().previewUrl}
                    alt={nameOf()}
                    onClick={() => setZoomed((z) => !z)}
                    onError={() => setImageFailed(true)}
                  />
                </div>
              </Match>
              <Match when={mode() === 'loading'}>
                <p class="viewer-note">Downloading from Drive…</p>
              </Match>
              <Match when={mode() === 'failed'}>
                <div class="viewer-nopreview">
                  <p>{item().error || "Couldn't download this file."}</p>
                  <Show when={item().href}>
                    <a
                      class="btn btn-primary"
                      href={item().href}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Icon name="external" /> Open in Drive
                    </a>
                  </Show>
                </div>
              </Match>
              <Match when={mode() === 'pdf'}>
                <PdfPages file={item().file} zoomed={zoomed()} />
              </Match>
              <Match when={mode() === 'text'}>
                <TextBody file={item().file} />
              </Match>
              <Match when={true}>
                <NoPreview file={item().file} />
              </Match>
            </Switch>
          </div>

          <footer class="viewer-foot">
            <div class="viewer-nav">
              <Show when={props.items.length > 1}>
                <button
                  class="viewer-btn"
                  type="button"
                  onClick={() => go(-1)}
                  aria-label="Previous file"
                >
                  <Icon name="chevron-left" />
                </button>
                <span class="viewer-count" aria-live="polite">
                  {props.index + 1} / {props.items.length}
                </span>
                <button
                  class="viewer-btn"
                  type="button"
                  onClick={() => go(1)}
                  aria-label="Next file"
                >
                  <Icon name="chevron-right" />
                </button>
              </Show>
            </div>
            <Show when={props.onRemove}>
              <button class="viewer-remove" type="button" onClick={() => props.onRemove(item().id)}>
                <Icon name="trash" />
                Remove
              </button>
            </Show>
          </footer>
        </div>
      </Show>
    </Portal>
  )
}

//
// A PDF as a vertical stack of canvases, one per page, drawn in order so
// page 1 is readable immediately on a long document. Zooming re-renders at
// the larger width rather than scaling pixels, so fine print stays sharp.
// The effect's cleanup flag abandons an in-flight render when the file or
// zoom changes underneath it.
//
function PdfPages(props) {
  let pagesEl
  const [status, setStatus] = createSignal('loading')

  createEffect(() => {
    const file = props.file
    // Read here, synchronously, so the effect re-runs (re-rendering at the
    // new width) when zoom changes — reads after an await aren't tracked.
    void props.zoomed
    let cancelled = false
    onCleanup(() => {
      cancelled = true
    })

    setStatus('loading')
    ;(async () => {
      try {
        const doc = await loadPdf(file)
        if (cancelled) return
        pagesEl.replaceChildren()
        const canvases = Array.from({ length: doc.numPages }, () => {
          const canvas = document.createElement('canvas')
          canvas.className = 'viewer-pdf-page'
          pagesEl.appendChild(canvas)
          return canvas
        })
        setStatus('ready')
        // The canvas's own width, not the container's: the container has padding.
        const width = canvases[0]?.clientWidth || pagesEl.clientWidth
        for (let i = 0; i < canvases.length; i++) {
          if (cancelled) return
          await renderPdfPage(doc, i + 1, canvases[i], width)
        }
      } catch {
        if (!cancelled) setStatus('error')
      }
    })()
  })

  return (
    <div class="viewer-scroll">
      <div class="viewer-pdf" classList={{ 'is-zoomed': props.zoomed }} ref={pagesEl} />
      <Show when={status() === 'loading'}>
        <p class="viewer-note">Opening PDF…</p>
      </Show>
      <Show when={status() === 'error'}>
        <NoPreview file={props.file} reason="This PDF couldn't be previewed." />
      </Show>
    </div>
  )
}

function TextBody(props) {
  const [text] = createResource(
    () => props.file,
    (file) => file.slice(0, MAX_TEXT_CHARS).text(),
  )
  return (
    <div class="viewer-scroll">
      <Show when={!text.loading} fallback={<p class="viewer-note">Opening…</p>}>
        <pre class="viewer-text">{text()}</pre>
        <Show when={props.file.size > MAX_TEXT_CHARS}>
          <p class="viewer-note">Showing the first part of this file.</p>
        </Show>
      </Show>
    </div>
  )
}

// Nothing to render in-app (a Word file, a spreadsheet, a HEIC photo this
// browser can't decode): show the same tile the tray does, and hand the
// bytes to the device — where a viewer app may well exist.
function NoPreview(props) {
  const url = URL.createObjectURL(props.file)
  onCleanup(() => URL.revokeObjectURL(url))
  return (
    <div class="viewer-nopreview">
      <div class="viewer-nopreview-tile">
        <AttachmentTile file={props.file} />
      </div>
      <p>
        {props.reason ||
          (kindOf(props.file) === 'image'
            ? "This browser can't display this image."
            : "This file type can't be previewed here.")}
      </p>
      <a class="btn btn-primary" href={url} download={props.file.name} target="_blank">
        <Icon name="external" /> Open file
      </a>
    </div>
  )
}
