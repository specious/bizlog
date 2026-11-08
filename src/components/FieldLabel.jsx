import { Dynamic } from 'solid-js/web'

//
// Every field's caption plus an optional hint (the "i" popover) beside
// it. `as` switches the element to a <legend> for fieldset-based groups
// (ChipGroup), where a <label for> has nothing to point at; Dynamic is
// needed because a JSX tag held in a variable is compiled as a
// component reference, not as a DOM tag name. `for` is simply omitted
// from the output when undefined, so passing it unconditionally is safe
// either way.
//
export default function FieldLabel(props) {
  return (
    <div class="field-label-row">
      <Dynamic component={props.as || 'label'} for={props.for}>
        {props.children}
      </Dynamic>
      {props.hint}
    </div>
  )
}
