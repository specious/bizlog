import { createSignal, Show } from 'solid-js'
import Icon from './Icon.jsx'
import { kindOf, badgeLabel, KIND_META } from '../lib/attachments.js'

const GLYPH = { image: 'image', sheet: 'sheet' }

//
// The square picture a file is recognised by: its own image if it has one
// (a photo, or a PDF's first page), otherwise a tile coloured and labelled
// by what it is — red "PDF", blue "DOCX", green "XLSX". The same tile
// stands in when a picture fails to load (a HEIC photo outside Safari), so
// a file never shows as a broken-image icon. Files that have a picture but
// aren't plain images carry a corner badge too, since a white page
// thumbnail alone doesn't say "PDF" at a glance.
//
export default function AttachmentTile(props) {
  const [broken, setBroken] = createSignal(false)
  const kind = () => kindOf(props.file)
  const picture = () => (broken() ? null : props.thumbUrl || props.previewUrl)

  return (
    <div class="att-tile" data-tone={KIND_META[kind()].tone}>
      <Show
        when={picture()}
        fallback={
          <div class="att-glyph">
            <Icon name={GLYPH[kind()] || 'file'} />
            <span>{badgeLabel(props.file)}</span>
          </div>
        }
      >
        <img src={picture()} alt="" draggable="false" onError={() => setBroken(true)} />
        <Show when={kind() !== 'image'}>
          <span class="att-badge">{badgeLabel(props.file)}</span>
        </Show>
      </Show>
      <Show when={props.busy}>
        <div class="att-busy" aria-hidden="true">
          <span class="att-spinner" />
        </div>
      </Show>
    </div>
  )
}
