import { onMount, onCleanup } from 'solid-js'
import { isAnyHintOpen, closeActiveHint } from './InfoHint.jsx'

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export default function Sheet(props) {
  let sheetEl
  let previouslyFocused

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
        props.onClose()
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
    document.removeEventListener('keydown', handleKey)
    // Return focus to whatever opened the sheet (a quick-action button,
    // typically) — standard modal-dialog behavior, and matters for
    // keyboard and screen-reader users who'd otherwise land back at the
    // top of the document.
    previouslyFocused?.focus?.()
  })

  return (
    <div class="sheet-backdrop" onClick={props.onClose}>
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
          <button class="icon-btn" type="button" onClick={props.onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div class="sheet-body">{props.children}</div>
      </div>
    </div>
  )
}
