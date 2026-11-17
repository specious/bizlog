import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_INCOME_KIND,
  FORMS_EXPECTED,
  INCOME_KINDS,
  RECEIVED_VIA,
  RETURN_KIND,
  formsHint,
  incomeLine,
  incomeParts,
  isReturn,
  kindOf,
} from '../src/lib/income.js'

test('each kind of income lands on a Schedule C line, and says what it is', () => {
  const ids = INCOME_KINDS.map((k) => k.id)
  assert.equal(new Set(ids).size, ids.length, 'no kind is listed twice')
  for (const k of INCOME_KINDS) {
    assert.ok(['1', '2', '6'].includes(k.line), `${k.id} is on line 1, 2 or 6`)
    assert.ok(k.hint.length > 20 && /[.)]$/.test(k.hint), `${k.id} has a sentence of explanation`)
  }
  assert.equal(incomeLine('Client or customer payment'), '1')
  assert.equal(incomeLine('Platform earnings'), '1')
  assert.equal(incomeLine('Tips'), '1')
  assert.equal(incomeLine('Refund or return given'), '2')
  assert.equal(incomeLine('Other business income'), '6')
})

test('the first kind is the default, and is a real one', () => {
  assert.equal(DEFAULT_INCOME_KIND, INCOME_KINDS[0].id)
  assert.ok(kindOf(DEFAULT_INCOME_KIND))
})

test('a kind that is not recognised has no line, but is still counted as income', () => {
  assert.equal(incomeLine('Mystery money'), null)
  assert.equal(kindOf('Mystery money'), null)
  assert.deepEqual(incomeParts({ kind: 'Mystery money' }, 5000), {
    line1: 5000,
    line2: 0,
    line6: 0,
  })
  assert.deepEqual(incomeParts({ kind: '' }, 5000), { line1: 5000, line2: 0, line6: 0 })
})

test('an amount goes to exactly one line', () => {
  assert.deepEqual(incomeParts({ kind: 'Tips' }, 1234), { line1: 1234, line2: 0, line6: 0 })
  assert.deepEqual(incomeParts({ kind: RETURN_KIND }, 1234), { line1: 0, line2: 1234, line6: 0 })
  assert.deepEqual(incomeParts({ kind: 'Other business income' }, 1234), {
    line1: 0,
    line2: 0,
    line6: 1234,
  })
  assert.equal(isReturn(RETURN_KIND), true)
  assert.equal(isReturn('Tips'), false)
})

test('how it was received, and which form to expect, are short lists with cash and no-form in them', () => {
  assert.ok(RECEIVED_VIA.includes('Cash'))
  assert.ok(RECEIVED_VIA.includes('Card or payment app'))
  assert.ok(FORMS_EXPECTED.includes('1099-NEC'))
  assert.ok(FORMS_EXPECTED.includes('1099-K'))
  assert.ok(FORMS_EXPECTED.includes('None expected'))
})

test('the 1099 hint quotes the thresholds from the rules table', () => {
  const hint = formsHint()
  assert.match(hint, /\$20,000/)
  assert.match(hint, /200 transactions/)
  assert.match(hint, /\$2,000/)
  assert.match(hint, /with no form, too/)
})
