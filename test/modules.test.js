import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_MODULES,
  NEW_BUSINESS_MODULES,
  describeModules,
  enabledModules,
  isEnabled,
  normalizeModules,
  visibleTypes,
} from '../src/lib/modules.js'

test('a business made before modules existed uses what the app always did', () => {
  assert.deepEqual(enabledModules({}), DEFAULT_MODULES)
  assert.deepEqual(enabledModules(null), DEFAULT_MODULES)
  assert.deepEqual(enabledModules({ modules: undefined }), ['expenses', 'mileage'])
})

test('a saved list is used, in registry order, once each, with unknown ids dropped', () => {
  assert.deepEqual(enabledModules({ modules: ['mileage'] }), ['mileage'])
  assert.deepEqual(enabledModules({ modules: ['mileage', 'expenses', 'mileage'] }), [
    'expenses',
    'mileage',
  ])
  assert.deepEqual(enabledModules({ modules: ['expenses', 'teleportation'] }), ['expenses'])
})

test('a list with nothing usable in it falls back to the defaults, not to nothing', () => {
  assert.deepEqual(enabledModules({ modules: [] }), DEFAULT_MODULES)
  assert.deepEqual(enabledModules({ modules: ['nonsense'] }), DEFAULT_MODULES)
  assert.deepEqual(enabledModules({ modules: 'expenses' }), DEFAULT_MODULES)
})

test('a list to be saved must keep at least one module', () => {
  assert.equal(normalizeModules([]), null)
  assert.equal(normalizeModules(['nonsense']), null)
  assert.equal(normalizeModules(undefined), null)
  assert.deepEqual(normalizeModules(['mileage']), ['mileage'])
})

test('whether a module is on', () => {
  assert.equal(isEnabled({ modules: ['mileage'] }, 'mileage'), true)
  assert.equal(isEnabled({ modules: ['mileage'] }, 'expenses'), false)
  assert.equal(isEnabled({}, 'expenses'), true)
})

test('modules are described in a sentence', () => {
  assert.equal(describeModules(['expenses']), 'Expenses')
  assert.equal(describeModules(['expenses', 'mileage']), 'Expenses and mileage')
  assert.equal(describeModules(['expenses', 'mileage', 'income']), 'Expenses, mileage and income')
  assert.equal(describeModules(['income']), 'Income')
})

test('income is off for a business that existed before it, and on for a new one', () => {
  assert.equal(isEnabled({}, 'income'), false)
  assert.equal(NEW_BUSINESS_MODULES.includes('income'), true)
  assert.deepEqual(visibleTypes({ modules: ['income'] }), ['income'])
  assert.deepEqual(visibleTypes({ modules: ['expenses', 'income'] }), ['expense', 'income'])
})

test('only the types of modules that are on are offered', () => {
  assert.deepEqual(visibleTypes({ modules: ['mileage'] }), ['mileage'])
  assert.deepEqual(visibleTypes({ modules: ['expenses'] }), ['expense'])
  assert.deepEqual(visibleTypes({}), ['expense', 'mileage'])
})

test('switching a module off never hides entries that were already logged', () => {
  assert.deepEqual(visibleTypes({ modules: ['mileage'] }, ['expense', 'mileage']), [
    'expense',
    'mileage',
  ])
  assert.deepEqual(visibleTypes({ modules: ['expenses'] }, ['mileage']), ['expense', 'mileage'])
})
