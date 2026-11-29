import { For } from 'solid-js'
import FieldLabel from './FieldLabel.jsx'

//
// Choosing which column of a CSV holds what, for the imports that guess (see
// statement-csv.js and trip-csv.js). `roles` is [[role, label], …]; `columns`
// what each role is now ({ date: 0, … } with -1 for none); `headers` the file's
// column names; `onPick(role, index)` is told the person's choice.
//
export default function ColumnPickers(props) {
  const choices = () => [
    { id: -1, label: '— none —' },
    ...props.headers.map((h, i) => ({ id: i, label: h || `Column ${i + 1}` })),
  ]
  return (
    <div class="statement-columns">
      <For each={props.roles}>
        {([role, label]) => (
          <div class="field">
            <FieldLabel for={`${props.idPrefix}-col-${role}`}>{label}</FieldLabel>
            <select
              id={`${props.idPrefix}-col-${role}`}
              onChange={(e) => props.onPick(role, Number(e.currentTarget.value))}
            >
              <For each={choices()}>
                {(choice) => (
                  <option value={String(choice.id)} selected={choice.id === props.columns[role]}>
                    {choice.label}
                  </option>
                )}
              </For>
            </select>
          </div>
        )}
      </For>
    </div>
  )
}
