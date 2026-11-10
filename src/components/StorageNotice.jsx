import { Show } from 'solid-js'
import { storageHealth, setRepairBusinessId } from '../lib/store.js'
import Icon from './Icon.jsx'

//
// A one-line "this business's Drive files need attention" with the button
// that opens the fix, for the screens that read from Drive and would
// otherwise show Google's raw error (or, for a trashed Sheet, nothing wrong
// at all). Renders nothing while the files are fine.
//
export default function StorageNotice(props) {
  const diagnosis = () => storageHealth()[props.businessId]?.diagnosis
  return (
    <Show when={diagnosis()?.status === 'problem'}>
      <div class="storage-notice" data-tone={diagnosis().tone} role="status">
        <Icon name="alert" />
        <span class="storage-notice-text">
          <strong>{diagnosis().title}</strong>
          <Show when={!props.compact}>
            <span>{diagnosis().detail}</span>
          </Show>
        </span>
        <button
          type="button"
          class="btn btn-secondary"
          onClick={() => setRepairBusinessId(props.businessId)}
        >
          Fix this
        </button>
      </div>
    </Show>
  )
}
