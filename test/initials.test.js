import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initials } from '../src/lib/format.js'

test('a full name yields the first and last initials', () => {
  assert.equal(initials('Ada Lovelace'), 'AL')
  assert.equal(initials('  ada  king  lovelace '), 'AL')
})

test('a single-word name yields one initial', () => {
  assert.equal(initials('Ada'), 'A')
})

test('an email stands in when there is no name', () => {
  assert.equal(initials('', 'ada@example.com'), 'A')
})

test('nothing at all yields a placeholder', () => {
  assert.equal(initials('', ''), '?')
  assert.equal(initials(), '?')
})
