import { Show } from 'solid-js'

//
// The live region itself is always mounted; only its contents come and
// go. Screen readers reliably announce changes *inside* an existing
// live region, but are inconsistent about announcing one that's
// inserted into the page already containing text — so conditionally
// rendering the role="status" element (as this originally did) works
// in some readers and silently doesn't in others.
//
export default function Toast(props) {
  return (
    <div role="status" aria-live="polite">
      <Show when={props.toast}>
        <div class={`toast toast-${props.toast.kind || 'success'}`}>{props.toast.message}</div>
      </Show>
    </div>
  )
}
