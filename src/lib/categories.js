//
// Mirrors the expense categories on IRS Schedule C (Form 1040), Part II,
// trimmed to the ones a small service business actually uses day to day.
// "Other" covers anything that doesn't fit — Schedule C has a line for
// that too.
//
// Rename or reorder freely going forward, but renaming a value that's
// already sitting in old Sheet rows has a real consequence: editing one
// of those rows compares the stored string against this list to decide
// which chip to pre-select (see ExpenseForm's reverse lookup for
// PAYMENT_METHODS, and the equivalent for category), and a value no
// longer in the list just won't match anything — the row keeps its
// original value untouched, but the edit form opens with no chip
// selected for that field until you pick one.
//
export const EXPENSE_CATEGORIES = [
  'Supplies',
  'Equipment & tools',
  'Vehicle & gas',
  'Advertising',
  'Contract labor',
  'Insurance',
  'Legal & professional',
  'Office expense',
  'Software & subscriptions',
  'Travel',
  'Meals (50%)',
  'Utilities',
  'Other',
]

export const PAYMENT_METHODS = [
  { id: 'card', label: 'Card' },
  { id: 'cash', label: 'Cash' },
  { id: 'online', label: 'Online / transfer' },
  { id: 'check', label: 'Check' },
]
