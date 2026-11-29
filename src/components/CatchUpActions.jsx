import { createSignal, Show } from 'solid-js'
import ConfirmDialog from './ConfirmDialog.jsx'

//
// The two ways out of a Catch up card that aren't saving it, under the form's
// Save button. "Not now" keeps the card, with what's been typed into it, on the
// list; "Remove" takes it off, after saying exactly what that does and doesn't
// do. Leaving the card any other way (✕, Back, Escape) is "Not now".
//
export default function CatchUpActions(props) {
  const [confirming, setConfirming] = createSignal(false)
  return (
    <>
      <button class="btn btn-secondary btn-block" type="button" onClick={props.onLater}>
        Not now — keep it on my list
      </button>
      <button
        class="btn btn-danger-outline btn-block"
        type="button"
        onClick={() => setConfirming(true)}
      >
        Remove from my list…
      </button>
      <Show when={confirming()}>
        <ConfirmDialog
          title="Remove this from your list?"
          tone="danger"
          confirmLabel="Remove"
          busyLabel="Removing…"
          onConfirm={props.catchUp.onRemove}
          onClose={() => setConfirming(false)}
        >
          <p>
            It comes off your Catch up list. Nothing is deleted from your Sheet or Drive, and the
            original stays wherever it came from.
          </p>
          <Show when={props.catchUp.removeNote}>
            <p>{props.catchUp.removeNote}</p>
          </Show>
        </ConfirmDialog>
      </Show>
    </>
  )
}
