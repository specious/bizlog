import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  anythingEntered,
  hasFigure,
  listInWords,
  missingBasics,
  missingLabel,
} from '../src/lib/completeness.js'
import { buildEvidenceFilename, buildRow } from '../src/lib/entry-format.js'
import { titleOf } from '../src/lib/entry-types.js'
import { figureText, formatFigure } from '../src/lib/format.js'
import { EXPENSE_HEADERS, INCOME_HEADERS, MILEAGE_HEADERS } from '../src/lib/google-api.js'
import { parseExpenseRow, parseMileageRow, sameFields } from '../src/lib/ledger.js'
import { findDuplicates } from '../src/lib/duplicates.js'
import { summarize } from '../src/lib/summary.js'
import { EXPENSE_CATEGORIES, shortCategoryList } from '../src/lib/categories.js'

const expense = (fields = {}) => ({
  type: 'expense',
  fields: { date: '2026-05-04', vendor: 'Staples', amount: 12, category: 'Supplies', ...fields },
})
const trip = (fields = {}) => ({
  type: 'mileage',
  fields: { date: '2026-05-04', from: 'Home', to: 'Client', miles: 8, rate: 0.7, ...fields },
})
const income = (fields = {}) => ({
  type: 'income',
  fields: { date: '2026-05-04', payer: 'Acme', amount: 500, ...fields },
})

// An entry as the form saves it when only one thing was put down.
const onlyAVendor = expense({ amount: '' })

test('a finished entry of each kind is missing nothing', () => {
  for (const entry of [expense(), trip(), income()]) {
    assert.deepEqual(missingBasics(entry), [])
    assert.equal(missingLabel(entry), null)
  }
})

test('what is missing is named in the words the forms use', () => {
  assert.equal(missingLabel(expense({ amount: '' })), 'Needs amount')
  assert.equal(missingLabel(expense({ amount: 0, vendor: ' ' })), 'Needs amount and vendor')
  assert.equal(missingLabel(expense({ category: '' })), 'Needs category')
  assert.equal(
    missingLabel(trip({ miles: '', from: '', to: '' })),
    'Needs miles, start and destination',
  )
  assert.equal(missingLabel(income({ payer: '', amount: '' })), 'Needs amount and payer')
  assert.equal(missingLabel(income({ date: '' })), 'Needs date')
})

test('a figure typed by hand in the Sheet below zero still counts as filled in', () => {
  assert.equal(hasFigure(-20), true)
  assert.equal(hasFigure('12.50'), true)
  for (const blank of ['', 0, '0', undefined, null, 'x']) assert.equal(hasFigure(blank), false)
})

test('words are listed the way a sentence would', () => {
  assert.equal(listInWords([]), '')
  assert.equal(listInWords(['a']), 'a')
  assert.equal(listInWords(['a', 'b', 'c']), 'a, b and c')
})

test('a form is blank until something is typed, attached or chosen', () => {
  assert.equal(anythingEntered(['', '  ', false]), false)
  assert.equal(anythingEntered(['', 'Staples']), true)
  assert.equal(anythingEntered(['', true]), true)
})

const at = (headers, row, name) => row[headers.indexOf(name)]

test('a figure not filled in is an empty cell, not a zero', () => {
  const e = buildRow('expense', { ...onlyAVendor.fields }, null, 'a1b2c3d4', 'now')
  assert.equal(at(EXPENSE_HEADERS, e, 'Amount'), '')
  const t = buildRow('mileage', trip({ miles: '' }).fields, null, 'a1b2c3d4', 'now')
  assert.equal(at(MILEAGE_HEADERS, t, 'Miles'), '')
  assert.equal(at(MILEAGE_HEADERS, t, 'Amount'), '')
  assert.equal(at(MILEAGE_HEADERS, t, 'Rate ($/mi)'), 0.7)
  const i = buildRow('income', income({ amount: '' }).fields, null, 'a1b2c3d4', 'now')
  assert.equal(at(INCOME_HEADERS, i, 'Amount'), '')
})

test('an empty cell read back is the same entry, and shows as a dash', () => {
  const read = parseExpenseRow(['2026-05-04', 'Staples', ''], [], 2)
  assert.equal(formatFigure(read), '—')
  assert.equal(figureText(read.fields.amount), '', 'the form opens with an empty box')
  assert.equal(
    sameFields('expense', { ...read.fields, amount: '' }, read.fields),
    true,
    'so an edit isn’t mistaken for a change made in the Sheet',
  )
  const readTrip = parseMileageRow(['2026-05-04', 'Home', '', '', '', 0.7], [], 2)
  assert.equal(formatFigure(readTrip), '— mi')
  assert.equal(formatFigure(expense(), 'en-US'), '$12.00')
  assert.equal(formatFigure(trip(), 'en-US'), '8 mi')
})

test('an entry with no name says so, and its file is named for its kind', () => {
  assert.equal(titleOf(expense({ vendor: '' })), 'No vendor yet')
  assert.equal(titleOf(income({ payer: '' })), 'No payer yet')
  assert.equal(titleOf(trip({ from: '', to: '' })), 'Trip, no route yet')
  assert.equal(titleOf(trip({ to: '' })), 'Home → …')
  const file = { name: 'photo.jpg' }
  assert.equal(
    buildEvidenceFilename({ id: 'a1b2c3d4', ...expense({ vendor: '' }) }, file),
    '2026-05-04 Expense [a1b2c3d4].jpg',
  )
  assert.equal(
    buildEvidenceFilename({ id: 'a1b2c3d4', ...trip({ to: '' }) }, file),
    '2026-05-04 Mileage trip [a1b2c3d4].jpg',
  )
})

test('two blank amounts are not the same amount', () => {
  const known = [{ id: 'x', ...expense({ vendor: 'Staples', amount: 0, date: '2026-05-01' }) }]
  assert.deepEqual(findDuplicates(expense({ amount: '', date: '2026-05-03' }), known), [])
})

test('an entry waiting to be finished is pointed out if it looks to be made again', () => {
  const unfinished = [{ id: 'x', ...expense({ amount: 0 }) }]
  const [match] = findDuplicates(expense(), unfinished)
  assert.equal(match.level, 'possible')
  const unfinishedTrip = [{ id: 'y', ...trip({ miles: 0 }) }]
  assert.equal(findDuplicates(trip(), unfinishedTrip)[0].level, 'possible')
  assert.deepEqual(findDuplicates(expense({ vendor: 'Home Depot' }), unfinished), [])
})

test('the year counts the entries still to be finished', () => {
  const entries = [expense(), onlyAVendor, trip({ miles: '' }), income()]
  const summary = summarize(entries, 2026)
  assert.equal(summary.incomplete, 2)
  assert.equal(summary.expenseCents, 1200, 'and leaves what is missing out of the totals')
})

test('the short category list keeps the list’s order and always holds the selected one', () => {
  assert.deepEqual(shortCategoryList('', [], 3), EXPENSE_CATEGORIES.slice(0, 3))
  assert.deepEqual(shortCategoryList('Utilities', ['Travel', 'Renamed long ago'], 3), [
    'Supplies',
    'Travel',
    'Utilities',
  ])
})
