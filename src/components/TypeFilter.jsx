import { For, Show } from 'solid-js'
import Icon from './Icon.jsx'

// 'mileage' is what a trip is called everywhere in the data (see
// entry-format.js and the Sheet's tab); "Trips" is only the word on screen.
const OPTIONS = [
  { id: 'all', label: 'All', icon: null },
  { id: 'expense', label: 'Expenses', icon: 'expense' },
  { id: 'mileage', label: 'Trips', icon: 'trip' },
  { id: 'income', label: 'Income', icon: 'income' },
]

//
// All / Expenses / Trips as buttons side by side, always visible —
// a filter you can see and change with one tap, not one tucked behind a
// drop-down. The buttons are toggles (aria-pressed), exactly one of which is
// on. `counts`, when given, is { all, expense, mileage, income }: how many each
// would show. `types`, when given, is which of the entry types to offer
// (see modules.js); with fewer than two there's nothing to choose between, and
// nothing is drawn.
//
export default function TypeFilter(props) {
  return (
    <Show when={!props.types || props.types.length > 1}>
      <div class="seg" role="group" aria-label="Show">
        <For
          each={OPTIONS.filter((o) => o.id === 'all' || !props.types || props.types.includes(o.id))}
        >
          {(option) => (
            <button
              type="button"
              class="seg-btn"
              classList={{ 'is-active': props.value === option.id }}
              aria-pressed={props.value === option.id}
              onClick={() => props.onChange(option.id)}
            >
              <Show when={option.icon}>
                <Icon name={option.icon} />
              </Show>
              <span>{option.label}</span>
              <Show when={props.counts}>
                <span class="seg-count">{props.counts[option.id]}</span>
              </Show>
            </button>
          )}
        </For>
      </div>
    </Show>
  )
}
