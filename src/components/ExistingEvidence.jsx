import { createSignal, For, Show } from 'solid-js'
import AttachmentTile from './AttachmentTile.jsx'
import AttachmentViewer from './AttachmentViewer.jsx'
import Icon from './Icon.jsx'
import { displayName, formatBytes } from '../lib/attachments.js'
import { createEntryEvidence } from '../lib/entry-evidence.js'

//
// What an entry being edited already has attached, shown as the tiles the
// staging tray uses for new files — real previews that open in the viewer —
// rather than a bare link out to Drive. Renders list items for the tray's
// grid. A link the app can't read back (someone pasted their own URL into
// the Sheet cell) falls back to a plain tile that opens it.
//
export default function ExistingEvidence(props) {
  const evidence = createEntryEvidence({ evidenceUrl: props.url }, { eager: true })
  const [viewing, setViewing] = createSignal(null)
  const meta = (item) => item.file || item.meta

  return (
    <>
      <Show
        when={evidence.phase() !== 'failed'}
        fallback={
          <li class="att-item">
            <div class="att-cell">
              <a
                class="att-preview"
                href={props.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open current attachment in Drive"
              >
                <div class="att-tile" data-tone="blue">
                  <div class="att-glyph">
                    <Icon name="drive" />
                    <span>Drive</span>
                  </div>
                </div>
              </a>
            </div>
            <div class="att-caption">
              <strong>Current attachment</strong>
              <span>Opens in Drive ↗</span>
            </div>
          </li>
        }
      >
        <For each={evidence.items}>
          {(item, i) => (
            <li class="att-item">
              <div class="att-cell">
                <button
                  type="button"
                  class="att-preview"
                  onClick={() => setViewing(i())}
                  aria-label={`View ${meta(item).name}`}
                >
                  <AttachmentTile
                    file={meta(item)}
                    thumbUrl={item.thumbUrl}
                    previewUrl={item.previewUrl}
                    busy={item.status === 'loading' && !item.thumbUrl}
                  />
                </button>
              </div>
              <div class="att-caption">
                <strong title={meta(item).name}>{displayName(meta(item).name)}</strong>
                <span>
                  Attached
                  <Show when={meta(item).size}> · {formatBytes(meta(item).size)}</Show>
                </span>
              </div>
            </li>
          )}
        </For>
      </Show>

      <Show when={viewing() !== null}>
        <AttachmentViewer
          items={evidence.items}
          index={viewing()}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
          onLoad={evidence.load}
        />
      </Show>
    </>
  )
}
