import { RULES, contractorThresholdCents, usd } from './rules.js'

//
// What a sole proprietor is asked about income, as Schedule C's Part I frames it.
// Pure, so it's tested.
//
//   Line 1  Gross receipts or sales: all income from the business, from all sources
//           — cash, tips, payments through apps, and everything on a Form 1099-NEC
//           (if the 1099-NEC total is more than line 1, a statement explaining the
//           difference is attached).
//   Line 2  Returns and allowances: refunds and credits given to customers who
//           returned things, entered as a positive number and subtracted.
//   Line 6  Other business income not reported elsewhere in Part I: interest on
//           business accounts and notes, scrap sales, prizes and awards related to
//           the business, recovered bad debts, state fuel tax refunds.
//
// A Form 1099-K shows gross payments, before fees, credits, refunds and
// discounts; the IRS says the person works out what's deductible from their own
// records. So the simplest records to reconcile are the ones that log what was
// earned before a platform's fees, with the fees as an expense.
//
// (Schedule C instructions, lines 1, 2 and 6; IRS "What to do with Form 1099-K".)
//

export const INCOME_KINDS = [
  {
    id: 'Client or customer payment',
    line: '1',
    hint: 'Money a client or customer paid you for your work or your products.',
  },
  {
    id: 'Platform earnings',
    line: '1',
    hint: 'What a delivery, rideshare or marketplace app says you earned. A Form 1099-K shows payments before the platform’s fees, so it’s easiest to log your earnings before the fees and the fees as an expense (Commissions & fees).',
  },
  {
    id: 'Tips',
    line: '1',
    hint: 'Tips are income, in cash or on a card. (The tips deduction, if you qualify for it, is claimed on Schedule 1-A, not on Schedule C.)',
  },
  {
    id: 'Sales of goods',
    line: '1',
    hint: 'What you sold: products, items, or goods at a market or online.',
  },
  {
    id: 'Other business income',
    line: '6',
    hint: 'Business income that isn’t sales or services: interest on a business account or note, scrap sales, prizes and awards related to the business, bad debts you recovered, state fuel tax refunds.',
  },
  {
    id: 'Refund or return given',
    line: '2',
    hint: 'Money you gave back to a customer for a return or a refund. Enter it as a positive amount: it’s subtracted from your sales, on line 2.',
  },
]

export const DEFAULT_INCOME_KIND = INCOME_KINDS[0].id
export const RETURN_KIND = 'Refund or return given'

export const RECEIVED_VIA = [
  'Cash',
  'Check',
  'Bank transfer',
  'Card or payment app',
  'Platform payout',
]

// What the payer is expected to report it on. The payer decides what to send, so
// this is the person's own note of what to expect.
export const FORMS_EXPECTED = ['1099-NEC', '1099-K', '1099-MISC', 'None expected']

export const kindOf = (id) => INCOME_KINDS.find((k) => k.id === id) ?? null

// The Schedule C line a kind lands on ('1', '2' or '6'), or null for one that
// isn't known (an old or hand-typed row).
export const incomeLine = (kind) => kindOf(kind)?.line ?? null

export const isReturn = (kind) => kind === RETURN_KIND

//
// How an income entry counts toward the year, in cents:
//   { line1, line2, line6 }  — exactly one is non-zero. A kind that isn't
//   recognised is counted as line 1: the person called it income, and leaving it
//   out would understate it.
//
export function incomeParts(fields, cents) {
  const line = incomeLine(fields.kind) ?? '1'
  return {
    line1: line === '1' ? cents : 0,
    line2: line === '2' ? cents : 0,
    line6: line === '6' ? cents : 0,
  }
}

//
// The sentence for a form's hint about the "form expected" field, with the
// thresholds taken from the rules table so it can't drift from them.
//
export const formsHint = () =>
  `Whoever pays you decides what to send, so this is your note of what to expect. A Form 1099-NEC comes from a business that paid you ${usd(contractorThresholdCents(new Date().getFullYear()))} or more for services in a year; a Form 1099-K from a payment app or card processor once you pass ${usd(RULES.form1099KThresholdCents.value)} and ${RULES.form1099KTransactions.value} transactions. You owe the tax on income either way — with no form, too. If a 1099-NEC shows more than you report, the IRS asks for a statement of the difference.`
