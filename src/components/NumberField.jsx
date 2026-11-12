import FieldLabel from './FieldLabel.jsx'
import { sanitizeNumeric, showDecimal } from '../lib/numeric.js'

//
// Native <input type="number"> gives you tiny up/down spinner arrows
// nobody uses for currency, plus inconsistent handling of decimals and
// leading zeros across browsers. This is a plain text input constrained
// to digits + one decimal point, with the numeric keypad still showing
// up on mobile via inputmode, and a visual prefix/suffix (currency sign,
// unit) that's part of the input's chrome rather than the value itself.
//
// The value the form holds always uses "." as its point; what the field shows
// and accepts follows the person's locale (a comma in German or French).
//
export default function NumberField(props) {
  function handleInput(e) {
    const input = e.target
    const before = input.value
    const clean = sanitizeNumeric(before)
    const shown = showDecimal(clean)
    if (shown !== before) {
      // Reassigning .value moves the caret to the end by default, which
      // is jarring if the invalid character was stripped from the
      // middle of the string. Preserving the distance from the end
      // (rather than the absolute position) keeps the caret exactly
      // where it should be regardless of where the strip happened.
      const distanceFromEnd = before.length - input.selectionStart
      input.value = shown
      const restored = Math.max(0, shown.length - distanceFromEnd)
      input.setSelectionRange(restored, restored)
    }
    props.onInput(clean)
  }

  function handleBlur() {
    if (props.decimals == null) return
    const n = Number(props.value)
    if (props.value === '' || Number.isNaN(n)) return
    const formatted = n.toFixed(props.decimals)
    // Skip entirely if reformatting wouldn't change anything, and — for
    // callers that care about the difference between "user typed a new
    // value" and "field lost focus and got cosmetically reformatted" —
    // route through onCommit instead of onInput when one's provided.
    // Without this split, TripForm's Rate field marked itself "touched"
    // (permanently disabling its date-based auto-update) just from being
    // tabbed through, since blur fires whether or not anything was typed.
    if (formatted !== props.value) (props.onCommit || props.onInput)(formatted)
  }

  return (
    <div class="field">
      <FieldLabel for={props.id} hint={props.hint}>
        {props.label}
      </FieldLabel>
      <div class={`number-input ${props.large ? 'number-input-lg' : ''}`}>
        {props.prefix && (
          <span class="number-affix" aria-hidden="true">
            {props.prefix}
          </span>
        )}
        <input
          id={props.id}
          type="text"
          inputmode="decimal"
          autocomplete="off"
          placeholder={props.placeholder && showDecimal(props.placeholder)}
          value={showDecimal(props.value)}
          onInput={handleInput}
          onBlur={handleBlur}
          autofocus={props.autofocus}
        />
        {props.suffix && (
          <span class="number-affix" aria-hidden="true">
            {props.suffix}
          </span>
        )}
      </div>
    </div>
  )
}
