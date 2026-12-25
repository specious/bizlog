import { RULES, contractorThresholdCents, usd } from './rules.js'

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
  'Parking & tolls',
  'Advertising',
  'Contract labor',
  'Commissions & fees',
  'Insurance',
  'Legal & professional',
  'Office expense',
  'Software & subscriptions',
  'Repairs & maintenance',
  'Rent or lease',
  'Taxes & licenses',
  'Travel',
  'Meals (50%)',
  'Business gifts',
  'Phone & internet',
  'Utilities',
  'Other',
]

//
// The same categories in the order a phone's chips show them: arranged by the
// length of their names, so that the rows of a 360 to 412px screen come out
// full, and with related ones side by side where that fits. All of them are
// shown, and each stays put. A category added above has to be added here too
// (a test says so).
//
export const PHONE_CATEGORY_ORDER = [
  'Supplies',
  'Office expense',
  'Insurance',
  'Equipment & tools',
  'Repairs & maintenance',
  'Rent or lease',
  'Utilities',
  'Phone & internet',
  'Vehicle & gas',
  'Parking & tolls',
  'Travel',
  'Meals (50%)',
  'Software & subscriptions',
  'Taxes & licenses',
  'Commissions & fees',
  'Contract labor',
  'Legal & professional',
  'Business gifts',
  'Advertising',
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
  // On top of the standard mileage rate, not instead of it (see below).
  'Parking & tolls': '9',
  Advertising: '8',
  'Contract labor': '11',
  // What a platform or payment processor keeps: a delivery or rideshare app's
  // service fee, a card reader's per-sale fee.
  'Commissions & fees': '10',
  Insurance: '15',
  'Legal & professional': '17',
  'Office expense': '18',
  'Software & subscriptions': '18 or 27a',
  'Repairs & maintenance': '21',
  'Rent or lease': '20a or 20b',
  'Taxes & licenses': '23',
  Travel: '24a',
  'Meals (50%)': '24b',
  // Gifts have no line of their own: they go with Other expenses.
  'Business gifts': '27a',
  // Only the business share of a phone or home internet — see the Summary.
  'Phone & internet': '25',
  Utilities: '25',
  Other: '27a',
}

// Meals are deductible at half (the category says so), so the summary shows
// the deductible half beside what was spent.
export const MEALS_CATEGORY = 'Meals (50%)'
export const VEHICLE_CATEGORY = 'Vehicle & gas'
// Lodging and transportation on a trip away from home (Schedule C line 24a);
// the meals on it are Meals.
export const TRAVEL_CATEGORY = 'Travel'
// Deductible up to $25 per person per year (see expense-details.js and summary.js).
export const GIFTS_CATEGORY = 'Business gifts'
export const GIFT_LIMIT_CENTS = RULES.giftLimitCents.value
// Contract labor and equipment, which the summary watches for the IRS's thresholds.
export const CONTRACT_LABOR_CATEGORY = 'Contract labor'
export const EQUIPMENT_CATEGORY = 'Equipment & tools'

//
// A sentence of what's worth knowing about a category, shown when it's picked —
// the rule people most often don't know until it costs them, with where to read
// it. Each is a pointer, not advice, and says "generally" where the rule has
// exceptions. Categories with nothing worth saying have no entry. Meals and
// Travel have their own questions in the form (see expense-details.js).
//
const P463 = 'https://www.irs.gov/publications/p463'
const SCHEDULE_C = 'https://www.irs.gov/instructions/i1040sc'
const TANGIBLE =
  'https://www.irs.gov/businesses/small-businesses-self-employed/tangible-property-final-regulations'

// `year` is the expense's year: the 1099-NEC threshold changed for 2026.
export function categoryTip(category, year = new Date().getFullYear()) {
  const threshold = usd(contractorThresholdCents(year))
  const gift = usd(RULES.giftLimitCents.value)
  const safeHarbor = usd(RULES.deMinimisSafeHarborCents.value)
  const rate = usd(RULES.homeOfficeSimplifiedRateCents.value)
  return (
    {
      Supplies: {
        text: 'Things used up in the business. Something you’ll keep using for more than a year is equipment, which is treated differently.',
        href: TANGIBLE,
      },
      'Equipment & tools': {
        text: `Equipment you’ll use for more than a year is usually depreciated over several years. Purchases of ${safeHarbor} or less per item or invoice can generally be deducted in full under the de minimis safe harbor election, and Section 179 can allow more in the first year. Which applies is for you and your tax preparer.`,
        href: TANGIBLE,
      },
      'Vehicle & gas': {
        text: 'If you use the standard mileage rate, don’t log gas, repairs or insurance for the same car — the rate already covers them. Log them only if you use actual expenses instead.',
        href: P463,
      },
      'Parking & tolls': {
        text: 'Business parking and tolls are deductible on top of the standard mileage rate. Parking at your regular place of business is commuting, and isn’t deductible.',
        href: P463,
      },
      'Contract labor': {
        text: `Paying one contractor ${threshold} or more in a year generally means filing a Form 1099-NEC with the IRS by January 31, and it’s easiest to have their Form W-9 on file before you pay. Payments to corporations are generally exempt.`,
        href: 'https://www.irs.gov/businesses/small-businesses-self-employed/am-i-required-to-file-a-form-1099-or-other-information-return',
      },
      'Commissions & fees': {
        text: 'What a platform or payment processor keeps: a delivery app’s service fee, a card reader’s per-sale fee. If your 1099 shows your earnings before those fees, this is where you take them out.',
        href: SCHEDULE_C,
      },
      Insurance: {
        text: 'Business insurance. Health insurance for yourself isn’t entered here — it has its own deduction elsewhere on your return.',
        href: SCHEDULE_C,
      },
      'Software & subscriptions': {
        text: 'If a subscription is partly personal, log only the business share.',
        href: 'https://www.irs.gov/businesses/small-businesses-self-employed/recordkeeping',
      },
      'Repairs & maintenance': {
        text: 'Repairs that keep something working are deductible now. Improvements that add value or extend its life are generally depreciated instead.',
        href: TANGIBLE,
      },
      'Rent or lease': {
        text: `Rent for business space or equipment. Rent or utilities for a space in your home is the home-office deduction instead, which has its own rules: the space must be used regularly and exclusively for business, and the simplified method is ${rate} a square foot, up to ${RULES.homeOfficeSimplifiedMaxSquareFeet.value} square feet.`,
        href: 'https://www.irs.gov/businesses/small-businesses-self-employed/simplified-option-for-home-office-deduction',
      },
      'Taxes & licenses': {
        text: 'Business licenses, permits, and state and local business taxes. Your federal income tax and self-employment tax aren’t deductible here.',
        href: SCHEDULE_C,
      },
      'Business gifts': {
        text: `Gifts to customers and clients are deductible up to ${gift} per person per year; anything above that isn’t. Note who it was for and what it was. A gift that could also be entertainment (tickets, say) is treated as entertainment and isn’t deductible.`,
        href: P463,
      },
      'Phone & internet': {
        text: 'Only the business share counts. If a phone or internet line is used for both, log the business part of the bill and say in Notes how you worked it out.',
        href: 'https://www.irs.gov/businesses/small-businesses-self-employed/recordkeeping',
      },
      Utilities: {
        text: 'Utilities for a business location. For a space in your home, the home-office deduction works differently (see Rent or lease).',
        href: 'https://www.irs.gov/businesses/small-businesses-self-employed/simplified-option-for-home-office-deduction',
      },
      Other: {
        text: 'If it doesn’t fit a category, Other is fine. Say what it was in the business purpose.',
        href: SCHEDULE_C,
      },
    }[category] ?? null
  )
}
