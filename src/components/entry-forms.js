import ExpenseForm from './ExpenseForm.jsx'
import TripForm from './TripForm.jsx'
import IncomeForm from './IncomeForm.jsx'
import { entryType } from '../lib/entry-types.js'

// The form that creates and edits an entry of each type (see entry-types.js).
// Throws for a type with no form rather than quietly offering the wrong one.
const FORMS = { expense: ExpenseForm, mileage: TripForm, income: IncomeForm }

export function formFor(type) {
  entryType(type) // an unregistered type is a bug
  const form = FORMS[type]
  if (!form) throw new Error(`No form for entries of type "${type}"`)
  return form
}
