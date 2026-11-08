import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeId, shortId } from '../src/lib/id.js'

test('ids are unique and the short form is exactly 8 characters', () => {
  const ids = new Set(Array.from({ length: 500 }, makeId))
  assert.equal(ids.size, 500)
  for (const id of ids) assert.equal(shortId(id).length, 8)
})

test('the short form is a prefix of the full id, so file and row codes can be matched', () => {
  const id = makeId()
  assert.ok(id.startsWith(shortId(id)))
})
