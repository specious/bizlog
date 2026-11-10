import { createMemo, onCleanup, For, Show } from 'solid-js'
import AttachmentTile from './AttachmentTile.jsx'
import Icon from './Icon.jsx'
import { describeEntryFiles } from '../lib/entry-files.js'
import { formatBytes } from '../lib/attachments.js'

const MAX_THUMBS = 4

//
// The row of file thumbnails under a home-screen entry, with a count and
// total size. Presentational: tapping a thumbnail calls onOpen(index) and
// something else (RecentEntries) owns the viewer — the list rebuilds its
// rows whenever a sync progresses, which would tear down a viewer opened
// from inside a row.
//
export default function EntryFiles(props) {
  const info = () => describeEntryFiles(props.item)

  // Thumbnails are Blobs in the entry's local record; each needs an object
  // URL for an <img>, revoked when the row goes away.
  const thumbUrls = createMemo(() => {
    const urls = info().files.map((f) => (f.thumb ? URL.createObjectURL(f.thumb) : null))
    onCleanup(() => urls.forEach((url) => url && URL.revokeObjectURL(url)))
    return urls
  })

  const shown = () => info().files.slice(0, MAX_THUMBS)
  const extra = () => info().files.length - MAX_THUMBS
  const totalBytes = () => info().files.reduce((sum, f) => sum + f.size, 0)

  return (
    <Show when={info().files.length > 0 || info().unknownCount}>
      <div class="entry-files" classList={{ 'is-lost': info().lost }}>
        {/* Receipts that exist nowhere any more: the small previews it
            remembers are shown as that — not as files you can open. */}
        <Show when={info().lost}>
          <For each={shown()}>
            {(file, i) => (
              <span class="entry-file" aria-hidden="true">
                <AttachmentTile file={file} thumbUrl={thumbUrls()[i()]} />
              </span>
            )}
          </For>
          <button
            type="button"
            class="entry-files-label entry-files-lost"
            onClick={props.onExplain}
          >
            <Icon name="alert" />
            Receipt not recovered — why?
          </button>
        </Show>
        <Show
          when={!info().lost && info().files.length > 0}
          fallback={
            <Show when={!info().lost}>
              <button type="button" class="entry-files-chip" onClick={() => props.onOpen(0)}>
                <Icon name="paperclip" />
                View attachments
              </button>
            </Show>
          }
        >
          <For each={shown()}>
            {(file, i) => (
              <button
                type="button"
                class="entry-file"
                onClick={() => props.onOpen(i())}
                aria-label={`View ${file.name}`}
              >
                <AttachmentTile file={file} thumbUrl={thumbUrls()[i()]} />
              </button>
            )}
          </For>
          <Show when={extra() > 0}>
            <button
              type="button"
              class="entry-file entry-file-more"
              onClick={() => props.onOpen(MAX_THUMBS)}
              aria-label={`View ${extra()} more files`}
            >
              +{extra()}
            </button>
          </Show>
          <span class="entry-files-label">
            <Icon name="paperclip" />
            {info().files.length} {info().files.length === 1 ? 'file' : 'files'} ·{' '}
            {formatBytes(totalBytes())}
          </span>
        </Show>
      </div>
    </Show>
  )
}
