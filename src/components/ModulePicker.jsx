import { For } from 'solid-js'
import { MODULES } from '../lib/modules.js'

//
// Which parts of Bizlog a business uses, as checkboxes with a line on each (see
// modules.js). `value` is the list of ids that are on; `onChange` is given the new
// list. Used when a business is created and when it's changed later.
//
export default function ModulePicker(props) {
  const toggle = (id, on) =>
    props.onChange(
      MODULES.map((m) => m.id).filter((x) => (x === id ? on : props.value.includes(x))),
    )

  return (
    <fieldset class="module-picker">
      <legend>{props.legend ?? 'What do you want to track?'}</legend>
      <For each={MODULES}>
        {(module) => (
          <label class="module-option">
            <input
              type="checkbox"
              checked={props.value.includes(module.id)}
              disabled={props.disabled}
              onChange={(e) => toggle(module.id, e.currentTarget.checked)}
            />
            <span>
              <strong>{module.label}</strong>
              <span class="module-blurb">{module.blurb}</span>
            </span>
          </label>
        )}
      </For>
    </fieldset>
  )
}
