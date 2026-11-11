import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deleteCopy } from '../src/lib/delete-copy.js'

test('an entry that has not synced says it is the only copy and final', () => {
  const c = deleteCopy('unsent', 'expense')
  assert.equal(c.title, 'Discard this expense?')
  assert.match(c.lead, /only copy/)
  assert.ok(c.points.some((p) => /can’t be undone/.test(p)))
  assert.equal(c.confirmLabel, 'Discard')
})

test('an entry in the Sheet says its row goes, that files stay, and how to recover it', () => {
  const c = deleteCopy('in-sheet', 'trip')
  assert.equal(c.title, 'Delete this trip?')
  assert.match(c.lead, /row is removed from your Sheet/)
  assert.ok(c.points.some((p) => /version history/.test(p)))
})

test('an entry with no files in Drive says nothing about them', () => {
  for (const s of ['unsent', 'in-sheet', 'gone']) {
    assert.ok(!deleteCopy(s, 'entry').points.some((p) => /Drive/.test(p) && !/version/.test(p)))
  }
})

const one = { phase: 'ok', count: 1, name: 'receipt.jpg', trash: false }

test('files kept in Drive are said to stay there, by name when there is one', () => {
  const kept = deleteCopy('in-sheet', 'expense', one).points.join(' ')
  assert.match(kept, /“receipt.jpg” stays in Drive/)
  const several = deleteCopy('in-sheet', 'expense', { ...one, count: 3 }).points.join(' ')
  assert.match(several, /The 3 attached files and their folder stay in Drive/)
})

test('trashing says where they go, for how long, and what is lost with the on-device copy', () => {
  const points = deleteCopy('in-sheet', 'expense', { ...one, trash: true }).points.join(' ')
  assert.match(points, /moved to Google Drive’s trash/)
  assert.match(points, /30 days/)
  assert.match(points, /no copy will exist anywhere/)
  assert.match(points, /tax records/)
})

test('files that can’t be vouched for or checked are left alone, and the text says so', () => {
  const foreign = deleteCopy('in-sheet', 'trip', { phase: 'foreign', reason: 'it’s elsewhere' })
  assert.match(
    foreign.points.join(' '),
    /stay in Drive — Bizlog won’t delete them because it’s elsewhere/,
  )
  assert.match(
    deleteCopy('unsent', 'trip', { phase: 'unavailable' }).points.join(' '),
    /left where they are/,
  )
  assert.match(
    deleteCopy('gone', 'trip', { phase: 'gone' }).points.join(' '),
    /already been deleted/,
  )
  // Until it's known, nothing is claimed about the files either way.
  assert.deepEqual(
    deleteCopy('gone', 'trip', { phase: 'checking' }).points,
    deleteCopy('gone', 'trip').points,
  )
})

test('an entry already gone from the Sheet only clears the device record', () => {
  const c = deleteCopy('gone')
  assert.match(c.lead, /no longer in your Sheet/)
  assert.equal(c.confirmLabel, 'Remove')
  assert.ok(!c.points.some((p) => /version history/.test(p)))
})

test('every situation has a label for the working state too', () => {
  for (const s of ['unsent', 'in-sheet', 'gone']) assert.ok(deleteCopy(s).busyLabel)
})

test('an entry whose Sheet can’t be reached says the delete waits, and that it can be taken back', () => {
  const c = deleteCopy('queued', 'expense')
  assert.equal(c.title, 'Delete this expense when you’re back online?')
  assert.equal(c.confirmLabel, 'Delete when online')
  assert.ok(c.points.some((p) => /stays in the Sheet/.test(p)))
  assert.ok(c.points.some((p) => /Undo/.test(p)))
  assert.ok(
    deleteCopy('queued', 'expense', { phase: 'unavailable' }).points.some((p) =>
      /left where they are/.test(p),
    ),
  )
})
