import { Show } from 'solid-js'
import Icon from './Icon.jsx'
import { formatAgo } from '../lib/sync-status.js'

//
// Shown at the top of a form that came back with what the person had typed
// before it was lost (see drafts.js): says so, when it was, and offers the
// way out — a fresh form — rather than leaving them to clear it field by field.
//
export default function DraftNotice(props) {
  return (
    <div class="draft-notice" role="status">
      <Icon name="info" />
      <span>
        Picked up where you left off — this was saved on your device {formatAgo(props.updatedAt)}.
        <Show when={props.filesDropped}>
          {' '}
          The attached files couldn’t be kept, so they need adding again.
        </Show>{' '}
        <button type="button" class="text-btn" onClick={props.onStartOver}>
          Start over
        </button>
      </span>
    </div>
  )
}
