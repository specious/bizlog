import { Show } from 'solid-js'

//
// The end of an entry form: its Save button, and in words either why it can't
// be pressed (`blocker`) or what can be filled in another time (`later`). A
// greyed-out button that doesn't say why is a dead end, so the two always go
// together. On a phone this stays at the bottom of the screen while the form
// scrolls above it (see app.css), so neither is ever out of sight.
//
// `secondary` ({ label, onClick }) is a second button beside Save, for another
// way on that has to stay in reach too (a Catch up card's "Not now").
//
export default function SaveBar(props) {
  const note = () => props.blocker || props.later || null
  return (
    <div class="save-bar">
      <Show when={note()}>
        <p class="save-note" id="save-note" role="status">
          {note()}
        </p>
      </Show>
      <div class="save-actions">
        <Show when={props.secondary}>
          <button
            class="btn btn-secondary"
            type="button"
            // Leaving while a file is being prepared would leave it behind.
            disabled={props.busy}
            onClick={props.secondary.onClick}
          >
            {props.secondary.label}
          </button>
        </Show>
        <button
          class="btn btn-primary btn-block"
          disabled={Boolean(props.blocker) || props.busy}
          aria-describedby={note() ? 'save-note' : undefined}
          onClick={props.onSave}
          type="button"
        >
          {props.label}
        </button>
      </div>
    </div>
  )
}
