import { createSignal, onCleanup, Show } from 'solid-js'
import { compressImage } from '../lib/image.js'
import FieldLabel from './FieldLabel.jsx'

//
// Shared by both entry forms, for both creating and editing. Owns its
// own preview URL and revokes it on cleanup and whenever it's replaced —
// createObjectURL blob URLs aren't garbage-collected automatically, so
// leaving that to each caller was a leak waiting to happen. The selected
// File itself (already downscaled by compressImage) is handed back to
// the parent via onSelect; this component never stores it.
//
// Two separate inputs, deliberately: `capture="environment"` makes most
// mobile browsers (Chrome on Android, notably) skip the system picker
// and open the camera directly, which is the fast path for a receipt
// in hand — but it also removes any way to choose an existing image,
// and a screenshot of an online order or a Marketplace listing is a
// first-class kind of evidence here. One input can't be both, so there
// are two, feeding the same handler.
//
// existingUrl is for edit mode: a link to whatever's already attached in
// Drive, shown until the user picks a replacement. Picking a new photo
// always wins over it — there's no way back to "the original" once a
// replacement is chosen, matching how the rest of the form works (this
// is a form field, not a version history).
//
export default function PhotoPicker(props) {
  const [preview, setPreview] = createSignal(null)
  const [busy, setBusy] = createSignal(false)

  onCleanup(() => {
    if (preview()) URL.revokeObjectURL(preview())
  })

  async function handleChange(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setBusy(true)
    const processed = await compressImage(file)
    setBusy(false)
    if (preview()) URL.revokeObjectURL(preview())
    setPreview(URL.createObjectURL(processed))
    props.onSelect(processed)
  }

  // Removing re-renders the empty state below, which mounts fresh file
  // inputs — so picking the same file again afterward still fires a
  // change event, with no manual value reset needed.
  function handleRemove() {
    if (preview()) URL.revokeObjectURL(preview())
    setPreview(null)
    props.onSelect(null)
  }

  return (
    <div class="field">
      <FieldLabel for={props.id} hint={props.hint}>
        {props.label}
      </FieldLabel>

      <Show when={!busy()} fallback={<div class="photo-status">Preparing photo…</div>}>
        <Show
          when={preview()}
          fallback={
            <>
              <Show when={props.existingUrl}>
                <a
                  href={props.existingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="existing-photo-link"
                >
                  📎 Current receipt ↗
                </a>
              </Show>
              <div class="photo-actions">
                <label class="photo-action">
                  <input
                    id={props.id}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleChange}
                  />
                  <span class="photo-action-icon" aria-hidden="true">
                    📷
                  </span>
                  <span>Take photo</span>
                </label>
                <label class="photo-action">
                  <input type="file" accept="image/*" onChange={handleChange} />
                  <span class="photo-action-icon" aria-hidden="true">
                    🖼
                  </span>
                  <span>Choose existing</span>
                </label>
              </div>
            </>
          }
        >
          <div class="photo-preview">
            <img src={preview()} alt={props.label} />
            <button
              type="button"
              class="photo-remove-btn"
              onClick={handleRemove}
              aria-label="Remove photo"
            >
              ✕
            </button>
          </div>
        </Show>
      </Show>
    </div>
  )
}
