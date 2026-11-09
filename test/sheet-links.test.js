import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sheetUrl } from '../src/lib/sheet-links.js'

test('with no tab known, the link opens the Sheet itself', () => {
  assert.equal(sheetUrl('abc'), 'https://docs.google.com/spreadsheets/d/abc/edit')
})

test('a known tab opens on that tab; a row selects its first cell', () => {
  assert.equal(sheetUrl('abc', { gid: 0 }), 'https://docs.google.com/spreadsheets/d/abc/edit#gid=0')
  assert.equal(
    sheetUrl('abc', { gid: 1234, row: 15 }),
    'https://docs.google.com/spreadsheets/d/abc/edit#gid=1234&range=A15',
  )
})
