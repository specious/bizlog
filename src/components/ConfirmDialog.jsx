import { createSignal, createUniqueId, onMount, onCleanup, Show } from 'solid-js'
import { Portal } from 'solid-js/web'
import Icon from './Icon.jsx'
import { trackOverlay } from '../lib/router.js'
import { fadeOut } from '../lib/fade-out.js'

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

//
// A confirmation that says what will happen, in the app's own look — for
// anything that can't be taken back, in place of the browser's confirm()
// box, which can't explain, can't show a failure, and looks like an error.
//
// Safe by default: focus starts on Cancel, so a stray Enter backs out
// rather than going ahead. It can open on top of a Sheet (deleting an entry
// from its edit form, say): it's drawn above it, and while it's open it
// takes Escape and Tab for itself, so the Sheet underneath neither closes nor
// loses its focus trap.
//
// `onConfirm` does the work. If it throws, the message is shown here and the
// dialog stays, so the person can try again or back out; if it resolves, the
// dialog closes. Neither button works while it's running.
//
// Back, like Escape and Cancel, backs out of it — and does nothing while it's
// running (see navigation.js).
//
// props: title, tone ('danger' | undefined), confirmLabel, cancelLabel
// (default "Cancel"), busyLabel, onConfirm, onClose, children (what's about
// to happen), and optionally `alternative` { label, onClick } — a second way of
// going ahead, between the two buttons.
//
export default function ConfirmDialog(props) {
  const titleId = createUniqueId()
  const bodyId = createUniqueId()
  const [working, setWorking] = createSignal(false)
  const [error, setError] = createSignal(null)
  let backdropEl
  let pressedOutside = false
  let dialogEl
  let cancelBtn
  let previouslyFocused

  function close() {
    if (!working()) props.onClose()
  }

  const releaseOverlay = trackOverlay(close)

  async function confirm() {
    if (working()) return
    setError(null)
    setWorking(true)
    try {
      await props.onConfirm()
    } catch (err) {
      setError(err?.message || String(err))
      setWorking(false)
      return
    }
    props.onClose()
  }

  function handleKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    } else if (e.key === 'Tab' && dialogEl) {
      // Stops here so a Sheet underneath doesn't also try to trap it.
      e.stopPropagation()
      const focusable = Array.from(dialogEl.querySelectorAll(FOCUSABLE_SELECTOR))
      if (focusable.length === 0) return e.preventDefault()
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (
        e.shiftKey &&
        (document.activeElement === first || !dialogEl.contains(document.activeElement))
      ) {
        e.preventDefault()
        last.focus()
      } else if (
        !e.shiftKey &&
        (document.activeElement === last || !dialogEl.contains(document.activeElement))
      ) {
        e.preventDefault()
        first.focus()
      }
    }
  }

  onMount(() => {
    previouslyFocused = document.activeElement
    // Capture phase on window, so this runs before a Sheet's own listener.
    window.addEventListener('keydown', handleKey, true)
    cancelBtn?.focus()
  })

  onCleanup(() => {
    releaseOverlay()
    fadeOut(backdropEl)
    window.removeEventListener('keydown', handleKey, true)
    previouslyFocused?.focus?.()
  })

  return (
    <Portal>
      <div
        class="sheet-backdrop confirm-backdrop"
        ref={backdropEl}
        // Only a press that began outside counts (see Sheet's tappedOutside).
        onPointerDown={(e) => {
          pressedOutside = e.target === e.currentTarget
        }}
        onClick={(e) => {
          const outside = pressedOutside && e.target === e.currentTarget
          pressedOutside = false
          if (outside) close()
        }}
      >
        <div
          class="sheet confirm"
          ref={dialogEl}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={bodyId}
          data-tone={props.tone}
          onClick={(e) => e.stopPropagation()}
        >
          <div class="sheet-handle" />
          <div class="confirm-head">
            <span class="confirm-icon" aria-hidden="true">
              <Icon name="alert" />
            </span>
            <h2 id={titleId}>{props.title}</h2>
          </div>
          <div class="confirm-body" id={bodyId}>
            {props.children}
          </div>
          <Show when={error()}>
            <p class="repair-error" role="alert">
              <Icon name="alert" /> {error()}
            </p>
          </Show>
          <div class="repair-actions">
            <button
              type="button"
              class="btn btn-block"
              classList={{
                'btn-danger': props.tone === 'danger',
                'btn-primary': props.tone !== 'danger',
              }}
              disabled={working()}
              onClick={confirm}
            >
              {working() ? props.busyLabel || 'Working…' : props.confirmLabel}
            </button>
            <Show when={props.alternative}>
              <button
                type="button"
                class="btn btn-secondary btn-block"
                disabled={working()}
                onClick={() => {
                  props.alternative.onClick()
                  props.onClose()
                }}
              >
                {props.alternative.label}
              </button>
            </Show>
            <button
              type="button"
              class="btn btn-secondary btn-block"
              ref={cancelBtn}
              disabled={working()}
              onClick={close}
            >
              {props.cancelLabel || 'Cancel'}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}
