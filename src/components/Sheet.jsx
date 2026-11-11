import { createSignal, onMount, onCleanup, Show } from 'solid-js'
import { isAnyHintOpen, closeActiveHint } from './InfoHint.jsx'
import ConfirmDialog from './ConfirmDialog.jsx'
import { trackOverlay } from '../lib/router.js'
import { fadeOut } from '../lib/fade-out.js'

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

//
// props: title, onClose, children, and optionally `dirty` — true while there's
// something entered that closing would throw away.
//
// Every way of leaving — ✕, a tap outside, Escape, and the browser's Back —
// comes through requestClose. A sheet that's `dirty` asks first (Cancel, the
// default, keeps it open) instead of discarding someone's input on a stray
// tap or swipe; closing after a save or a delete doesn't come through here,
// since by then the owner has simply stopped showing the sheet. Back is
// registered as a dialog (see navigation.js), so with a confirmation open over
// the sheet, Back answers that and then, the next time, the sheet.
//
export default function Sheet(props) {
  let sheetEl
  let backdropEl
  let previouslyFocused
  const [askingDiscard, setAskingDiscard] = createSignal(false)

  function requestClose() {
    if (props.dirty) setAskingDiscard(true)
    else props.onClose()
  }

  // A tap outside the sheet. Never closes one that holds something entered —
  // it's too easy to do by accident, and what's lost can't be got back — it
  // only nudges the sheet to say it's still there. On a clean one it closes.
  // It must also have *started* outside: pressing in a field, dragging to
  // select text and letting go beyond the sheet ends as a click on the
  // backdrop, and isn't a tap on it.
  let pressedOutside = false
  function nudge() {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    sheetEl?.animate(
      [
        { transform: 'none' },
        { transform: 'translateY(-6px) scale(1.01)', offset: 0.3 },
        { transform: 'none' },
      ],
      { duration: 220, easing: 'ease-out' },
    )
  }
  function tappedOutside(e) {
    const outside = pressedOutside && e.target === e.currentTarget
    pressedOutside = false
    if (!outside) return
    if (props.dirty) nudge()
    else requestClose()
  }

  // In the body, not onMount: a dialog opened by this sheet's own children
  // must register after it, so Back reaches them first.
  const releaseOverlay = trackOverlay(requestClose)

  function trapTab(e) {
    if (!sheetEl) return
    const focusable = Array.from(sheetEl.querySelectorAll(FOCUSABLE_SELECTOR))
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  function handleKey(e) {
    if (e.key === 'Escape') {
      // Both Sheet and InfoHint listen for Escape on `document`. Since
      // Sheet's listener is attached first (when the sheet mounts) and
      // InfoHint's only while a popover is open, Sheet's would always
      // fire first and — by closing the whole sheet — synchronously
      // unmount the hint before its own Escape handler ever runs,
      // skipping straight past "close just the popover." Checking here
      // restores the expected order: first Escape closes the hint,
      // second Escape closes the sheet.
      if (isAnyHintOpen()) {
        closeActiveHint()
      } else {
        requestClose()
      }
    } else if (e.key === 'Tab') {
      trapTab(e)
    }
  }

  onMount(() => {
    previouslyFocused = document.activeElement
    document.addEventListener('keydown', handleKey)
  })

  onCleanup(() => {
    releaseOverlay()
    fadeOut(backdropEl)
    document.removeEventListener('keydown', handleKey)
    // Return focus to whatever opened the sheet (a quick-action button,
    // typically) — standard modal-dialog behavior, and matters for
    // keyboard and screen-reader users who'd otherwise land back at the
    // top of the document.
    previouslyFocused?.focus?.()
  })

  return (
    <div
      class="sheet-backdrop"
      ref={backdropEl}
      onPointerDown={(e) => {
        pressedOutside = e.target === e.currentTarget
      }}
      onClick={tappedOutside}
    >
      <div
        class="sheet"
        ref={sheetEl}
        role="dialog"
        aria-modal="true"
        // Static id, not generated — safe only because at most one Sheet
        // is ever mounted anywhere in the app at a time (App.jsx's
        // create-flow and Ledger's edit-flow are both gated behind
        // mutually exclusive Show conditions). If that ever changes,
        // this needs to become per-instance.
        aria-labelledby="sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div class="sheet-handle" />
        <div class="sheet-header">
          <h2 id="sheet-title">{props.title}</h2>
          <button class="icon-btn" type="button" onClick={requestClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div class="sheet-body">{props.children}</div>
      </div>
      <Show when={askingDiscard()}>
        <ConfirmDialog
          tone="danger"
          title="Discard what you’ve entered?"
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          onConfirm={() => props.onClose()}
          onClose={() => setAskingDiscard(false)}
        >
          <p>It hasn’t been saved, and can’t be brought back.</p>
        </ConfirmDialog>
      </Show>
    </div>
  )
}
