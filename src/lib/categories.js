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

//
// Where each category usually lands on Schedule C (Form 1040), for the
// year-end summary. "Usually" is the word: Equipment can be depreciated
// (line 13) or expensed as supplies, software can be office expense or other,
// and it's an accountant's call — the summary shows the line as a pointer
// for them, not as a filing position. A category that isn't here (an old
// Sheet row with a renamed one) is listed without a line.
//
export const SCHEDULE_C_LINES = {
  Supplies: '22',
  'Equipment & tools': '13 or 22',
  'Vehicle & gas': '9',
  Advertising: '8',
  'Contract labor': '11',
  Insurance: '15',
  'Legal & professional': '17',
  'Office expense': '18',
  'Software & subscriptions': '18 or 27a',
  Travel: '24a',
  'Meals (50%)': '24b',
  Utilities: '25',
  Other: '27a',
}

// Meals are deductible at half (the category says so), so the summary shows
// the deductible half beside what was spent.
export const MEALS_CATEGORY = 'Meals (50%)'
export const VEHICLE_CATEGORY = 'Vehicle & gas'
