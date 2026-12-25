import { createSignal, Show } from 'solid-js'
import ConfirmDialog from './ConfirmDialog.jsx'

//
// Taking a Catch up card off the list, at the end of its form, after saying
// exactly what that does and doesn't do. ("Not now", which keeps the card and
// goes to the next, is beside Save; leaving by ✕, Back or Escape keeps it too.)
//
export default function CatchUpActions(props) {
  const [confirming, setConfirming] = createSignal(false)
  return (
    <>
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
            It comes off your Catch up list. Nothing is deleted from your Sheet or Drive
            <Show when={!props.catchUp.takenHere} fallback=".">
              , and the original stays wherever it came from.
            </Show>
          </p>
          <Show when={props.catchUp.takenHere}>
            <p>
              <strong>
                Its picture was taken with “Take a photo” and may not be saved anywhere else.
              </strong>
            </p>
          </Show>
          <Show when={props.catchUp.removeNote}>
            <p>{props.catchUp.removeNote}</p>
          </Show>
        </ConfirmDialog>
      </Show>
    </>
  )
}
