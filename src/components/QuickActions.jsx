import { Show } from 'solid-js'
import Icon from './Icon.jsx'

// A group of actions that open forms, not navigation — hence a labeled
// group rather than a <nav> landmark, which would announce it to
// screen-reader users as a set of links to other places.
//
// These are the app's "create" buttons, so they say so three ways: a verb
// in the label, a plus on the icon, and the brand gradient on that plus.
// A trip is always a mileage deduction (see the Mileage tab), and the
// label says that rather than leaving "Trip" to be read as travel in
// general.
//
// Only what the business tracks is offered (see modules.js); `modules` is its
// list of module ids.
export default function QuickActions(props) {
  const expenses = () => props.modules.includes('expenses')
  const mileage = () => props.modules.includes('mileage')
  const income = () => props.modules.includes('income')
  return (
    <div class="quick-actions" role="group" aria-label="Log a new entry">
      <Show when={expenses()}>
        <button class="quick-btn" disabled={props.disabled} onClick={props.onExpense} type="button">
          <span class="quick-icon">
            <Icon name="expense" />
            <span class="quick-plus">
              <Icon name="plus" />
            </span>
          </span>
          <span>Add expense</span>
        </button>
      </Show>
      <Show when={mileage()}>
        <button
          class="quick-btn quick-btn-trip"
          disabled={props.disabled}
          onClick={props.onTrip}
          type="button"
        >
          <span class="quick-icon">
            <Icon name="trip" />
            <span class="quick-plus">
              <Icon name="plus" />
            </span>
          </span>
          <span>Add mileage trip</span>
        </button>
      </Show>
      <Show when={income()}>
        <button
          class="quick-btn quick-btn-income"
          disabled={props.disabled}
          onClick={props.onIncome}
          type="button"
        >
          <span class="quick-icon">
            <Icon name="income" />
            <span class="quick-plus">
              <Icon name="plus" />
            </span>
          </span>
          <span>Add income</span>
        </button>
      </Show>
    </div>
  )
}
