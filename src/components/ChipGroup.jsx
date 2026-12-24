import { createSignal, For, Show } from 'solid-js'
import FieldLabel from './FieldLabel.jsx'

//
// A row of mutually-exclusive toggle chips — used for category and
// payment method. Accepts either a plain string array or an array of
// { id, label } objects. Given a `shortlist` (values), only those and the
// selected one are shown until the rest are asked for with `moreLabel`.
//
// Implements the ARIA radiogroup keyboard pattern rather than just
// borrowing its roles: a roving tabindex (only the selected chip — or
// the first, if nothing matches — is in the Tab order, so Tab moves
// past the whole group in one stop) plus arrow keys, Home and End to
// move selection within it. Moving focus *is* selecting, as with native
// radios. Without this, `role="radio"` would promise screen-reader
// users a keyboard model the buttons don't actually have.
//
export default function ChipGroup(props) {
  let rowEl
  const [expanded, setExpanded] = createSignal(false)

  function valueOf(option) {
    return typeof option === 'string' ? option : option.id
  }
  function labelOf(option) {
    return typeof option === 'string' ? option : option.label
  }

  const folded = () => Boolean(props.shortlist) && !expanded()
  const shown = () =>
    folded()
      ? props.options.filter(
          (o) => props.shortlist.includes(valueOf(o)) || valueOf(o) === props.value,
        )
      : props.options

  // A value that matches no option (an old Sheet row whose category has
  // since been renamed — see categories.js) leaves nothing selected; the
  // first chip still needs to be reachable by keyboard in that case.
  const tabbableValue = () => {
    const values = shown().map(valueOf)
    return values.includes(props.value) ? props.value : values[0]
  }

  const STEP = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

  function handleKeyDown(e) {
    const chips = Array.from(rowEl.querySelectorAll('[role="radio"]'))
    const current = chips.indexOf(document.activeElement)
    if (current === -1) return

    let next
    if (e.key in STEP) next = (current + STEP[e.key] + chips.length) % chips.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = chips.length - 1
    else return

    e.preventDefault()
    props.onChange(valueOf(shown()[next]))
    chips[next].focus()
  }

  return (
    <fieldset class="field chip-fieldset">
      <FieldLabel as="legend" hint={props.hint}>
        {props.label}
      </FieldLabel>
      <div
        class="chip-row"
        role="radiogroup"
        aria-label={props.label}
        ref={rowEl}
        onKeyDown={handleKeyDown}
      >
        <For each={shown()}>
          {(option) => (
            <button
              type="button"
              class={`chip ${props.value === valueOf(option) ? 'chip-active' : ''}`}
              role="radio"
              aria-checked={props.value === valueOf(option)}
              tabindex={valueOf(option) === tabbableValue() ? 0 : -1}
              onClick={() => props.onChange(valueOf(option))}
            >
              {labelOf(option)}
            </button>
          )}
        </For>
      </div>
      <Show when={folded()}>
        <button type="button" class="text-btn chip-more" onClick={() => setExpanded(true)}>
          {props.moreLabel}
        </button>
      </Show>
    </fieldset>
  )
}
