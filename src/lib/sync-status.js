import { formatClockTime, formatDayOf } from './format.js'
import { checkClientId, describeClientIdProblem } from './client-id.js'

//
// Turns "what's the state of things" into words a person can act on. The
// app's sync can be held up by several unrelated things — no connection,
// Google has forgotten who you are, the build has no sign-in configured,
// an entry that failed on its own — and they all used to look the same:
// a row that said "Waiting to sync". Every one of them is named here, with
// what to do about it, so the home screen, the activity panel and an
// entry's own page all say the same thing. Pure, so it's tested.
//
// `ctx` is { configured, online, session, running, counts, lastSyncedAt }:
//   configured    — this build has a usable Google client ID
//   clientIdProblem — when it doesn't, what's wrong: { title, detail, fix }
//                   (see client-id.js); a missing ID is assumed if absent
//   online        — navigator.onLine
//   session       — 'ok' | 'expired' | 'signed-out' (see google-auth.js)
//   running       — a sync pass is in progress
//   counts        — { pending, syncing, failed } over the active business
//   lastSyncedAt  — ISO time of the last entry that reached the Sheet
//   storage       — businesses whose Drive files are in the trash or gone:
//                   [{ businessId, name, title, detail, reason, tone }],
//                   the active business first (see storage-health.js)
//
// Results are { tone, icon, title, detail, action }; `tone` is one of
// ok | busy | warn | error, and `action` is null or one of
// 'sign-in' | 'sync' | 'retry' | 'repair', which the caller wires to a button.
//

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// "Uploading 2 files" → "uploading 2 files", for use mid-sentence. Only
// the first letter: the rest may hold a proper noun ("…your Sheet").
export const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1)

// Drive files in the trash or gone, for one business or all of them. Unlike
// the rest this can be true while offline or signed out (it was found
// earlier), but then it's not what's in the way *now* — see blockerOf.
export function storageBlocker(ctx, businessId = null) {
  const broken = (ctx.storage || []).filter((b) => !businessId || b.businessId === businessId)
  if (broken.length > 0) {
    const [first] = broken
    return {
      kind: 'storage',
      reason: broken.length === 1 ? first.reason : 'Drive files need attention',
      tone: broken.some((b) => b.tone === 'error') ? 'error' : 'warn',
      icon: 'alert',
      title:
        broken.length === 1
          ? first.title
          : `${broken.length} businesses can’t reach their Drive files`,
      detail: broken.length === 1 ? first.detail : 'Tap to see what happened and how to fix it.',
      action: 'repair',
      businessId: first.businessId,
    }
  }
  return null
}

// Why nothing is being sent right now, if something is in the way.
// (Failures of individual entries aren't blockers — those are reported
// per entry.) `businessId`, when given, narrows the Drive-files blocker to
// that business — an entry only cares about its own.
export function blockerOf(ctx, businessId = null) {
  if (!ctx.configured) {
    const problem = ctx.clientIdProblem || describeClientIdProblem(checkClientId(undefined))
    return {
      kind: 'config',
      reason: 'sign-in is not set up',
      tone: 'error',
      icon: 'alert',
      title: problem.title,
      detail: `${problem.detail} ${problem.fix}`,
      action: null,
    }
  }
  if (!ctx.online) {
    return {
      kind: 'offline',
      reason: 'offline',
      tone: 'warn',
      icon: 'wifi-off',
      title: 'Offline',
      detail: "Entries are kept safely on this device and send when you're back online.",
      action: null,
    }
  }
  if (ctx.session !== 'ok') {
    const expired = ctx.session === 'expired'
    return {
      kind: 'session',
      reason: expired ? 'Google session expired' : 'not signed in to Google',
      tone: 'warn',
      icon: 'key',
      title: expired ? 'Google session expired' : 'Not signed in to Google',
      detail: expired
        ? 'Sign in again to send what’s waiting.'
        : 'Sign in with Google to send what’s waiting.',
      action: 'sign-in',
    }
  }
  return storageBlocker(ctx, businessId)
}

export function describeSync(ctx, now = Date.now()) {
  const { pending = 0, syncing = 0, failed = 0 } = ctx.counts
  const waiting = pending + syncing + failed

  if (ctx.running || syncing > 0) {
    return {
      tone: 'busy',
      icon: 'sync',
      title: `Syncing ${plural(Math.max(syncing, 1), 'entry', 'entries')}…`,
      detail: 'Sending to your Sheet and Drive.',
      action: null,
    }
  }

  if (waiting === 0) {
    // Nothing to send, but two things are still worth saying: sign-in that
    // can't work at all, and Drive files that have gone missing (better
    // heard now than at the next entry).
    const blocker = ctx.configured ? storageBlocker(ctx) : blockerOf(ctx)
    if (blocker) return blocker
    return {
      tone: 'ok',
      icon: 'check',
      title: 'All synced',
      detail: ctx.lastSyncedAt
        ? `Last sync ${formatAgo(ctx.lastSyncedAt, now)}`
        : 'Nothing waiting',
      action: null,
    }
  }

  const blocker = blockerOf(ctx)
  if (blocker) {
    return {
      ...blocker,
      title: `${blocker.title} · ${waiting} waiting`,
    }
  }

  if (failed > 0) {
    return {
      tone: 'error',
      icon: 'alert',
      title: `${plural(failed, 'entry', 'entries')} failed to sync`,
      detail: pending > 0 ? `${pending} more waiting. Tap for details.` : 'Tap for details.',
      action: 'retry',
    }
  }

  return {
    tone: 'warn',
    icon: 'clock',
    title: `${plural(pending, 'entry', 'entries')} waiting to sync`,
    detail: 'Ready to send.',
    action: 'sync',
  }
}

// The same idea for one entry, for its detail page: what state it's in
// and — if it isn't done — why, in terms of that entry.
export function describeEntry(item, ctx, now = Date.now()) {
  if (item.status === 'synced') {
    return {
      tone: 'ok',
      icon: 'check',
      title: 'Synced',
      detail: item.syncedAt ? `Reached your Sheet ${formatAgo(item.syncedAt, now)}.` : null,
      action: null,
    }
  }

  if (item.status === 'syncing') {
    return {
      tone: 'busy',
      icon: 'sync',
      title: 'Syncing now',
      detail: item.stage || 'Sending to your Sheet and Drive.',
      action: null,
    }
  }

  // An entry held up (or failed) because its business's Drive files are
  // missing is that, not a mystery error of its own.
  const storage = storageBlocker(ctx, item.businessId)
  if (storage) {
    return { ...storage, title: `Waiting — ${storage.reason}` }
  }

  if (item.status === 'error') {
    const where = item.errorStage ? ` while ${lowerFirst(item.errorStage)}` : ''
    return {
      tone: 'error',
      icon: 'alert',
      title: `Sync failed${where}`,
      detail: item.error || 'Unknown error',
      action: 'retry',
    }
  }

  const blocker = blockerOf(ctx, item.businessId)
  if (blocker) return { ...blocker, title: `Waiting — ${blocker.reason}` }
  return {
    tone: 'warn',
    icon: 'clock',
    title: 'Waiting to sync',
    detail: 'Saved on this device. It sends on the next sync.',
    action: 'sync',
  }
}

// "just now", "5 min ago", "3 h ago", "yesterday", "Nov 3".
export function formatAgo(iso, now = Date.now()) {
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return ''
  const seconds = Math.round((now - then) / 1000)
  if (seconds < 45) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  if (hours < 48) return 'yesterday'
  return formatDayOf(new Date(then))
}

export function formatClock(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return formatClockTime(date)
}

// A plain-text snapshot a person can paste into a message: the state of
// the connection and queue, then the recent activity, oldest first.
export function buildReport({ ctx, session, queue, events, version = '', now = new Date() }) {
  const lines = [
    `Bizlog diagnostics — ${now.toISOString()}`,
    '',
    `Version: ${version || 'unknown'}`,
    `Online: ${ctx.online ? 'yes' : 'no'}`,
    `Sign-in configured: ${ctx.configured ? 'yes' : `no (${ctx.clientIdProblem?.detail ?? 'this build has no Google client ID'})`}`,
    `Google session: ${session.state}${session.expiresAt ? ` (token expiry ${new Date(session.expiresAt).toISOString()})` : ''}`,
    `Last sign-in problem: ${session.error || 'none'}`,
    `Queue: ${queue.pending} pending, ${queue.syncing} syncing, ${queue.failed} failed`,
    `Last successful sync: ${ctx.lastSyncedAt || 'never on this device'}`,
    `Browser: ${typeof navigator === 'undefined' ? 'n/a' : navigator.userAgent}`,
    '',
    'Recent activity (oldest first):',
    ...[...events].reverse().map((e) => `${e.at}  ${e.level.toUpperCase().padEnd(5)} ${e.message}`),
  ]
  return lines.join('\n')
}
