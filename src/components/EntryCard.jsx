import { createMemo, onCleanup, For, Show } from 'solid-js'
import AttachmentTile from './AttachmentTile.jsx'
import Icon from './Icon.jsx'
import { formatCardLines, formatFigure, formatMoney } from '../lib/format.js'
import { tripCents } from '../lib/money.js'
import { iconClassOf, iconOf, titleOf } from '../lib/entry-types.js'

// The small picture kept for the first of an entry's files, as something an
// <img> can show. Let go of when the card goes or the picture changes.
function createThumbUrl(file) {
  const url = createMemo(() => {
    const thumb = file()?.thumb
    if (!thumb) return null
    const made = URL.createObjectURL(thumb)
    onCleanup(() => URL.revokeObjectURL(made))
    return made
  })
  return url
}

//
// One entry as a phone shows it (the home list and the Ledger; a wider screen
// has rows instead). A big picture to recognise it by — its receipt, or a tile
// for its kind — then its name, what it came to, and its details, each on a line
// of its own with room to be read. The whole card opens the entry; the picture
// and the buttons in the foot do their own things on top of it.
//
// props:
//   entry     { type, fields }
//   files     what's attached, as { name, type, thumb } (see entry-files.js)
//   attached  something is attached that there's no picture of here
//   lost      the files are gone, and the picture is only what's remembered
//   onOpen    opens the entry
//   onView    opens the first file; without it the picture opens the entry
//   label     the open button's accessible name
//   flags     [{ tone, icon, text }] — what needs saying about it
//   footer    the entry's status and buttons, or nothing
//
export default function EntryCard(props) {
  const first = () => props.files?.[0]
  const thumbUrl = createThumbUrl(first)
  const lines = () => formatCardLines(props.entry)
  const extra = () => (props.files?.length ?? 0) - 1
  const deduction = () => (props.entry.type === 'mileage' ? tripCents(props.entry.fields) / 100 : 0)

  // The corner mark on a picture says what kind of entry it's the picture of.
  const kindMark = () => (
    <span class={`ecard-kind entry-icon ${iconClassOf(props.entry.type)}`} aria-hidden="true">
      <Icon name={iconOf(props.entry.type)} />
    </span>
  )

  return (
    <li
      class="ecard"
      classList={{ 'is-doomed': props.doomed, 'is-lost': props.lost }}
      data-type={props.entry.type}
      aria-busy={props.busy || undefined}
    >
      <div class="ecard-body">
        <Show
          when={first()}
          fallback={
            <span class={`ecard-thumb entry-icon ${iconClassOf(props.entry.type)}`}>
              <Icon name={iconOf(props.entry.type)} />
              <Show when={props.attached}>
                <span class="ecard-clip" aria-hidden="true">
                  <Icon name="paperclip" />
                </span>
              </Show>
            </span>
          }
        >
          <Show
            when={props.onView}
            fallback={
              <span class="ecard-thumb">
                <AttachmentTile file={first()} thumbUrl={thumbUrl()} />
                <Show when={extra() > 0}>
                  <span class="ecard-more">+{extra()}</span>
                </Show>
                {kindMark()}
              </span>
            }
          >
            <button
              type="button"
              class="ecard-thumb ecard-view"
              onClick={() => props.onView()}
              aria-label={extra() > 0 ? `View ${props.files.length} files` : `View ${first().name}`}
            >
              <AttachmentTile file={first()} thumbUrl={thumbUrl()} />
              <Show when={extra() > 0}>
                <span class="ecard-more">+{extra()}</span>
              </Show>
              {kindMark()}
            </button>
          </Show>
        </Show>

        <button
          type="button"
          class="ecard-open"
          disabled={props.disabled}
          onClick={() => props.onOpen()}
          aria-label={props.label}
        >
          <span class="ecard-title">{titleOf(props.entry)}</span>
          <span class="ecard-amount">
            {formatFigure(props.entry)}
            <Show when={deduction() > 0}>
              <small>{formatMoney(deduction())}</small>
            </Show>
          </span>
          <span class="ecard-meta">
            {lines().meta}
            {props.extraMeta ? ` · ${props.extraMeta}` : ''}
          </span>
          <Show when={lines().note}>
            <span class="ecard-note">{lines().note}</span>
          </Show>
        </button>
      </div>

      <Show when={props.flags?.length}>
        <div class="ecard-flags">
          <For each={props.flags}>
            {(flag) => (
              <span class="entry-flag" data-tone={flag.tone}>
                <Icon name={flag.icon} /> {flag.text}
              </span>
            )}
          </For>
        </div>
      </Show>

      <Show when={props.footer}>
        <div class="ecard-foot">{props.footer}</div>
      </Show>
    </li>
  )
}
