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
export default function QuickActions(props) {
  return (
    <div class="quick-actions" role="group" aria-label="Log a new entry">
      <button class="quick-btn" disabled={props.disabled} onClick={props.onExpense} type="button">
        <span class="quick-icon">
          <Icon name="expense" />
          <span class="quick-plus">
            <Icon name="plus" />
          </span>
        </span>
        <span>Add expense</span>
      </button>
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
    </div>
  )
}
