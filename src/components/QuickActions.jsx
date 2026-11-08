// A group of actions that open forms, not navigation — hence a labeled
// group rather than a <nav> landmark, which would announce it to
// screen-reader users as a set of links to other places.
export default function QuickActions(props) {
  return (
    <div class="quick-actions" role="group" aria-label="Log a new entry">
      <button class="quick-btn" disabled={props.disabled} onClick={props.onExpense} type="button">
        <span class="quick-icon">💵</span>
        <span>Expense</span>
      </button>
      <button class="quick-btn" disabled={props.disabled} onClick={props.onTrip} type="button">
        <span class="quick-icon">🚗</span>
        <span>Trip</span>
      </button>
    </div>
  )
}
