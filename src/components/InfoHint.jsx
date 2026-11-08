import { createSignal, createEffect, onCleanup, Show } from 'solid-js'
import { makeId } from '../lib/id.js'

//
// A small "i" affordance next to a field label that opens a short,
// sourced explanation on tap/click — the point is to teach the system,
// not just decorate it, so every one of these links to the actual
// official IRS page it's summarizing rather than asserting the rule
// itself as ambient authority.
//
// Exactly one hint can be open at a time, tracked by a module-level
// signal shared across every instance. Without this, clicking a second
// hint's trigger calls stopPropagation() before the first hint's
// click-outside listener (attached to `document`) ever sees the event —
// so both end up open at once, cluttering the form. Comparing against a
// stable per-instance id sidesteps that entirely: opening any hint is
// just "set the shared id to mine," which closes whatever else was open
// as a side effect of the signal changing.
//
const [activeHintId, setActiveHintId] = createSignal(null)

// Exposed so Sheet's own Escape handler can close an open hint first,
// rather than the sheet and the hint both closing on the same keypress
// (see the comment in Sheet.jsx for why that would otherwise happen).
export function isAnyHintOpen() {
  return activeHintId() !== null
}
export function closeActiveHint() {
  setActiveHintId(null)
}

//
// The popover is a fixed width anchored to its trigger's left edge,
// which is fine for a hint near the left of a form and wrong for one in
// a right-hand column — on a phone, the Rate field's popover ran
// ~100px off-screen, with its text and link unreachable. Once it's in
// the document and measurable, nudge it back inside its container (the
// enclosing sheet, whose overflow would otherwise clip it, falling back
// to the viewport) with a small margin. Deferred a frame because a ref
// callback fires before the element is attached, when it has no layout.
//
const EDGE_MARGIN = 12

function keepInside(el) {
  requestAnimationFrame(() => {
    const bounds = (el.closest('.sheet') || document.documentElement).getBoundingClientRect()
    const left = Math.max(bounds.left, 0) + EDGE_MARGIN
    const right = Math.min(bounds.right, document.documentElement.clientWidth) - EDGE_MARGIN
    const rect = el.getBoundingClientRect()
    let shift = 0
    if (rect.right > right) shift = right - rect.right
    if (rect.left + shift < left) shift = left - rect.left
    if (shift !== 0) el.style.transform = `translateX(${Math.round(shift)}px)`
  })
}

export default function InfoHint(props) {
  const instanceId = makeId()
  const isOpen = () => activeHintId() === instanceId
  let wrapperEl

  function handleDocClick(e) {
    if (wrapperEl && !wrapperEl.contains(e.target)) setActiveHintId(null)
  }
  function handleKey(e) {
    if (e.key === 'Escape') setActiveHintId(null)
  }

  createEffect(() => {
    if (!isOpen()) return
    document.addEventListener('click', handleDocClick)
    document.addEventListener('keydown', handleKey)
    onCleanup(() => {
      document.removeEventListener('click', handleDocClick)
      document.removeEventListener('keydown', handleKey)
    })
  })

  return (
    <span class="info-hint" ref={wrapperEl}>
      <button
        type="button"
        class="info-hint-trigger"
        aria-expanded={isOpen()}
        aria-label={`More about ${props.title}`}
        onClick={(e) => {
          e.stopPropagation()
          setActiveHintId(isOpen() ? null : instanceId)
        }}
      >
        i
      </button>
      <Show when={isOpen()}>
        <div class="info-hint-popover" role="tooltip" ref={keepInside}>
          <p>{props.children}</p>
          <Show when={props.href}>
            <a href={props.href} target="_blank" rel="noopener noreferrer">
              {props.linkLabel || 'Read the official IRS guidance ↗'}
            </a>
          </Show>
        </div>
      </Show>
    </span>
  )
}
