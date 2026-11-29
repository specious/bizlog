import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  blockerOf,
  describeSync,
  describeEntry,
  formatAgo,
  buildReport,
} from '../src/lib/sync-status.js'
import { checkClientId, describeClientIdProblem } from '../src/lib/client-id.js'

const NOW = Date.parse('2026-11-09T12:00:00Z')
const ready = {
  configured: true,
  online: true,
  session: 'ok',
  running: false,
  counts: { pending: 0, syncing: 0, failed: 0 },
  lastSyncedAt: null,
}
const ctx = (over = {}) => ({ ...ready, ...over, counts: { ...ready.counts, ...over.counts } })

test('nothing waiting reads as all synced, with when the last sync was', () => {
  const s = describeSync(ctx({ lastSyncedAt: '2026-11-09T11:55:00Z' }), NOW)
  assert.equal(s.tone, 'ok')
  assert.equal(s.title, 'All synced')
  assert.equal(s.detail, 'Last sync 5 min ago')
  assert.equal(s.action, null)
})

test('an expired session is named as the reason entries are waiting, and offers sign-in', () => {
  const s = describeSync(ctx({ session: 'expired', counts: { pending: 2 } }))
  assert.equal(s.title, 'Google session expired · 2 waiting')
  assert.equal(s.action, 'sign-in')
  assert.equal(s.tone, 'warn')
})

test('never having signed in reads differently from having expired', () => {
  const s = describeSync(ctx({ session: 'signed-out', counts: { pending: 1 } }))
  assert.match(s.title, /^Not signed in to Google/)
  assert.equal(s.action, 'sign-in')
})

test('being offline takes priority over the session, since signing in could not help', () => {
  const s = describeSync(ctx({ online: false, session: 'expired', counts: { pending: 1 } }))
  assert.match(s.title, /^Offline/)
  assert.equal(s.action, null)
})

test('a build with no client ID says so, even with nothing waiting', () => {
  const s = describeSync(ctx({ configured: false }))
  assert.equal(s.tone, 'error')
  assert.match(s.title, /isn't set up/)
  // It says what to do, and offers no Sign in button that could not work.
  assert.match(s.detail, /VITE_GOOGLE_CLIENT_ID/)
  assert.equal(s.action, null)
})

test('a build with a client ID that is plainly wrong says that, and what is wrong with it', () => {
  const clientIdProblem = describeClientIdProblem(checkClientId('GOCSPX-abcdef'))
  const s = describeSync(ctx({ configured: false, clientIdProblem }))
  assert.equal(s.tone, 'error')
  assert.match(s.title, /looks wrong/)
  assert.match(s.detail, /is a client secret/)
  assert.match(s.detail, /VITE_GOOGLE_CLIENT_ID/)
  assert.equal(s.action, null)
})

test('entries waiting on a build that cannot sign in are counted, and nothing else is blamed', () => {
  const clientIdProblem = describeClientIdProblem(checkClientId(undefined))
  const s = describeSync(
    ctx({ configured: false, clientIdProblem, session: 'signed-out', counts: { pending: 2 } }),
  )
  assert.equal(s.title, "Sign-in isn't set up · 2 waiting")
  assert.equal(s.action, null)
  const entry = describeEntry({ status: 'pending', businessId: 'b1' }, ctx({ configured: false }))
  assert.match(entry.title, /sign-in is not set up/)
})

test('failed entries offer a retry; waiting ones offer a sync', () => {
  assert.equal(describeSync(ctx({ counts: { failed: 1 } })).action, 'retry')
  assert.equal(describeSync(ctx({ counts: { pending: 3 } })).action, 'sync')
})

test('a running pass wins over everything else', () => {
  const s = describeSync(ctx({ running: true, session: 'expired', counts: { pending: 1 } }))
  assert.equal(s.tone, 'busy')
})

test('a pending entry blamed on the connection, not on itself', () => {
  const e = describeEntry({ status: 'pending' }, ctx({ session: 'expired' }))
  assert.equal(e.title, 'Waiting — Google session expired')
  assert.equal(e.action, 'sign-in')
})

test('a failed entry reports where it failed and the error', () => {
  const e = describeEntry(
    { status: 'error', error: 'Request timed out', errorStage: 'Uploading 2 files' },
    ctx(),
  )
  assert.equal(e.title, 'Sync failed while uploading 2 files')
  assert.equal(e.detail, 'Request timed out')
  assert.equal(e.action, 'retry')
})

test('a failed stage keeps its proper nouns', () => {
  const e = describeEntry(
    { status: 'error', error: 'x', errorStage: 'Adding the row to your Sheet' },
    ctx(),
  )
  assert.equal(e.title, 'Sync failed while adding the row to your Sheet')
})

test('a healthy pending entry says it will go on the next sync', () => {
  const e = describeEntry({ status: 'pending' }, ctx())
  assert.equal(e.action, 'sync')
  assert.equal(blockerOf(ctx()), null)
})

test('relative times', () => {
  const ago = (ms) => formatAgo(new Date(NOW - ms).toISOString(), NOW)
  assert.equal(ago(10_000), 'just now')
  assert.equal(ago(5 * 60_000), '5 min ago')
  assert.equal(ago(3 * 3_600_000), '3 h ago')
  assert.equal(ago(30 * 3_600_000), 'yesterday')
  assert.equal(formatAgo('not a date', NOW), '')
})

test('the report lists events oldest first and states the connection facts', () => {
  const text = buildReport({
    ctx: { ...ready, online: false },
    session: { state: 'expired', expiresAt: null, error: 'popup_failed_to_open' },
    queue: { pending: 1, syncing: 0, failed: 0 },
    events: [
      { at: '2026-11-09T11:59:00Z', level: 'warn', message: 'second' },
      { at: '2026-11-09T11:58:00Z', level: 'info', message: 'first' },
    ],
    now: new Date(NOW),
  })
  assert.match(text, /Online: no/)
  assert.match(text, /Google session: expired/)
  assert.match(text, /Last sign-in problem: popup_failed_to_open/)
  assert.match(text, /Sign-in configured: yes/)
  assert.ok(text.indexOf('first') < text.indexOf('second'))
})

test('the report says which build it came from, or that it does not know', () => {
  const base = {
    ctx: ready,
    session: { state: 'signed-out', expiresAt: null, error: null },
    queue: { pending: 0, syncing: 0, failed: 0 },
    events: [],
    now: new Date(NOW),
  }
  assert.match(
    buildReport({ ...base, version: '1.0.0+14.a1b2c3d' }),
    /^Version: 1\.0\.0\+14\.a1b2c3d$/m,
  )
  assert.match(buildReport(base), /^Version: unknown$/m)
})

test('the report says why sign-in is not configured, for whoever is helping', () => {
  const clientIdProblem = describeClientIdProblem(
    checkClientId('"123-abc.apps.googleusercontent.com"'),
  )
  const base = {
    session: { state: 'signed-out', expiresAt: null, error: null },
    queue: { pending: 0, syncing: 0, failed: 0 },
    events: [],
    now: new Date(NOW),
  }
  const wrong = buildReport({ ...base, ctx: { ...ready, configured: false, clientIdProblem } })
  assert.match(wrong, /Sign-in configured: no \(The client ID in this build has quotation marks/)
  // The ID itself is not echoed into a report people paste into messages.
  assert.doesNotMatch(wrong, /123-abc/)
  const missing = buildReport({ ...base, ctx: { ...ready, configured: false } })
  assert.match(missing, /Sign-in configured: no \(this build has no Google client ID\)/)
})

const broken = (over = {}) => ({
  businessId: 'b1',
  name: 'Acme',
  title: 'Your business is in the Drive trash',
  detail: 'Nothing is lost yet.',
  reason: 'its Drive files are in the trash',
  tone: 'warn',
  ...over,
})

test('Drive files in the trash are named as the reason entries wait, with a fix', () => {
  const s = describeSync(ctx({ counts: { pending: 2 }, storage: [broken()] }))
  assert.equal(s.title, 'Your business is in the Drive trash · 2 waiting')
  assert.equal(s.action, 'repair')
  assert.equal(s.businessId, 'b1')
})

test('Drive trouble is reported even with nothing waiting', () => {
  const s = describeSync(ctx({ storage: [broken({ tone: 'error' })] }))
  assert.equal(s.tone, 'error')
  assert.equal(s.action, 'repair')
})

test('several businesses in trouble are counted, not listed', () => {
  const s = describeSync(ctx({ storage: [broken(), broken({ businessId: 'b2' })] }))
  assert.match(s.title, /^2 businesses can’t reach their Drive files/)
})

test('being offline still outranks Drive trouble when entries wait', () => {
  const s = describeSync(ctx({ online: false, counts: { pending: 1 }, storage: [broken()] }))
  assert.match(s.title, /^Offline/)
})

test('an entry says its own business’s files are the problem, even after it failed', () => {
  const failed = { status: 'error', businessId: 'b1', error: 'Google API error (404)' }
  const s = describeEntry(failed, ctx({ storage: [broken()] }))
  assert.equal(s.title, 'Waiting — its Drive files are in the trash')
  assert.equal(s.action, 'repair')
  const other = describeEntry({ ...failed, businessId: 'b2' }, ctx({ storage: [broken()] }))
  assert.equal(other.title, 'Sync failed')
})
