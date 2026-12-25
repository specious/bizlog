import { createEffect, createMemo, createSignal, on, onCleanup, Show } from 'solid-js'
import Icon from './Icon.jsx'
import LocalFilesViewer from './LocalFilesViewer.jsx'
import { canShowAsImage, kindOf } from '../lib/attachments.js'
import { renderPdfThumbnail } from '../lib/pdf.js'

//
// The receipt a Catch up card is about, at the top of its form: what's typed is
// read off it, so it's in sight without going to look for it. The first photo,
// or a PDF's first page, at full width in a window that scrolls (a long receipt
// has its total at the bottom); a tap opens every file full screen. props: files.
//
export default function CardReceipt(props) {
  const file = createMemo(() => props.files.find((f) => ['image', 'pdf'].includes(kindOf(f))))
  const [url, setUrl] = createSignal(null)
  const [broken, setBroken] = createSignal(false)
  const [viewing, setViewing] = createSignal(false)

  createEffect(
    on(file, (current) => {
      setUrl(null)
      setBroken(false)
      if (!current) return
      let made = null
      let gone = false
      const show = (blob) => {
        if (gone) return
        made = URL.createObjectURL(blob)
        setUrl(made)
      }
      if (canShowAsImage(current)) show(current)
      else {
        renderPdfThumbnail(current, 420)
          .then(({ blob }) => show(blob))
          .catch(() => setBroken(true))
      }
      onCleanup(() => {
        gone = true
        // Later, not now: the closing form's fading copy is still drawing it.
        if (made) setTimeout(() => URL.revokeObjectURL(made), 1000)
      })
    }),
  )

  const count = () => props.files.length

  return (
    <Show when={file()}>
      <div class="card-receipt">
        <Show when={url() && !broken()}>
          <div class="card-receipt-window">
            <button
              type="button"
              class="card-receipt-image"
              onClick={() => setViewing(true)}
              aria-label="View the receipt full screen"
            >
              <img src={url()} alt="The receipt" onError={() => setBroken(true)} />
            </button>
          </div>
        </Show>
        <button type="button" class="text-btn card-receipt-open" onClick={() => setViewing(true)}>
          <Icon name="zoom-in" />
          {count() > 1 ? `View all ${count()} files` : 'View full screen'}
        </button>
        <Show when={viewing()}>
          <LocalFilesViewer files={props.files} onClose={() => setViewing(false)} />
        </Show>
      </div>
    </Show>
  )
}
