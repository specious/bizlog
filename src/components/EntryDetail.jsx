import { createSignal, createEffect, untrack, For, Show } from 'solid-js'
import { unwrap } from 'solid-js/store'
import Sheet from './Sheet.jsx'
import Icon from './Icon.jsx'
import AttachmentTile from './AttachmentTile.jsx'
import AttachmentViewer from './AttachmentViewer.jsx'
import { session, online, showToast } from '../lib/store.js'
import { shortId } from '../lib/id.js'
import { formatMoney, formatMiles, formatDateShort, formatStamp } from '../lib/format.js'
import { KIND_META, displayName, formatBytes, kindOf } from '../lib/attachments.js'
import { localFilesOf } from '../lib/entry-files.js'
import { createEntryEvidence } from '../lib/entry-evidence.js'
import { activityTick, listActivity } from '../lib/activity.js'
import { describeEntry, formatClock } from '../lib/sync-status.js'
import { findLedgerEntry, deleteLedgerEntry } from '../lib/ledger.js'
import { deleteQueuedEntry } from '../lib/outbox.js'
import { cachedTabGid, sheetUrl, tabGid } from '../lib/sheet-links.js'

const ACTION_LABEL = { 'sign-in': 'Sign in', sync: 'Sync now', retry: 'Retry now' }

// The facts of an entry as label/value pairs, in the order a bookkeeper
// would read them. Empty ones are left out.
function fieldRows(item) {
  const f = item.fields
  const rows =
    item.type === 'expense'
      ? [
          ['Date', formatDateShort(f.date)],
          ['Category', f.category],
          ['Paid with', f.paymentMethod],
          ['Purpose', f.description],
          ['Notes', f.notes],
        ]
      : [
          ['Date', formatDateShort(f.date)],
          ['From', f.from],
          ['To', f.to],
          ['Purpose', f.purpose],
          ['Distance', formatMiles(f.miles)],
          ['Rate', `$${Number(f.rate)}/mi`],
          ['Deduction', formatMoney(Number(f.miles) * Number(f.rate))],
          ['Notes', f.notes],
        ]
  return rows.filter(([, value]) => value)
}

//
// One logged entry, opened up: what it is, where it stands (and, if it's
// stuck, exactly why), its files with real previews, direct links to its
// row in the Sheet and its files in Drive, and the controls to change or
// remove it. Everything the home list can only hint at.
//
// For an entry that has synced, it also *checks the Sheet*: finds the row
// by the entry's ID. That is what makes "synced" a verified claim rather
// than a status flag — and what gives the row link, the Sheet's own
// version of the evidence link, and an entry to edit.
//
export default function EntryDetail(props) {
  const item = () => props.item()
  // A synced entry whose row can't be found in the Sheet isn't "synced" in
  // any sense the person cares about, whatever the local record says.
  const status = () =>
    synced() && lookup().phase === 'missing'
      ? {
          tone: 'warn',
          icon: 'alert',
          title: 'Missing from your Sheet',
          detail: 'This entry synced earlier, but no row with its ID is in the Sheet now.',
          action: null,
        }
      : describeEntry(item(), props.ctx())
  const synced = () => item().status === 'synced'

  // idle → checking → found | missing | failed, or 'unavailable' when
  // there's no way to ask (offline, signed out).
  const [lookup, setLookup] = createSignal({ phase: 'idle' })
  let lookupRun = 0

  async function check() {
    const run = ++lookupRun
    setLookup({ phase: 'checking' })
    try {
      const entry = await findLedgerEntry(props.business, item().type, shortId(item().id))
      if (run !== lookupRun) return
      if (!entry) return setLookup({ phase: 'missing' })
      const gid = await tabGid(props.business.spreadsheetId, entry.tab).catch(() => null)
      if (run === lookupRun) setLookup({ phase: 'found', entry, gid })
    } catch (err) {
      if (run === lookupRun) setLookup({ phase: 'failed', error: err.message })
    }
  }

  createEffect(() => {
    if (!synced()) return
    if (!online()) return setLookup({ phase: 'unavailable', reason: "You're offline" })
    if (session().state === 'signed-out') {
      return setLookup({ phase: 'unavailable', reason: 'Sign in to check your Sheet' })
    }
    untrack(check)
  })

  const found = () => (lookup().phase === 'found' ? lookup() : null)
  const evidenceUrl = () => found()?.entry.evidenceUrl || item().evidenceUrl
  const tabName = () => (item().type === 'expense' ? 'Expenses' : 'Mileage')
  const rowHref = () =>
    sheetUrl(props.business.spreadsheetId, {
      gid: found()?.gid ?? cachedTabGid(props.business.spreadsheetId, tabName()),
      row: found()?.entry.rowNumber,
    })

  const [events, setEvents] = createSignal([])
  createEffect(() => {
    activityTick()
    listActivity({ entryId: item().id, limit: 50 }).then(setEvents)
  })

  const [busy, setBusy] = createSignal(false)

  const canEdit = () => {
    if (item().status === 'syncing') return false
    return !synced() || found() !== null
  }
  const canDelete = () => {
    if (item().status === 'syncing') return false
    return !synced() || found() !== null || lookup().phase === 'missing'
  }

  async function handleDelete() {
    const inSheet = found() !== null
    const message = !synced()
      ? 'Discard this entry? It hasn’t reached your Sheet yet, so it will be gone for good.'
      : inSheet
        ? 'Delete this entry? This removes its row from your Sheet — any files stay in Drive.'
        : 'This entry is no longer in your Sheet. Remove it from this list?'
    if (!window.confirm(message)) return
    setBusy(true)
    try {
      if (inSheet) await deleteLedgerEntry(props.business, found().entry)
      await deleteQueuedEntry(item().id)
      showToast('Entry deleted')
      props.onDeleted()
    } catch (err) {
      showToast(`Couldn't delete: ${err.message}`, 'error')
      setBusy(false)
    }
  }

  const title = () =>
    item().type === 'expense' ? item().fields.vendor : `${item().fields.from} → ${item().fields.to}`

  return (
    <Sheet title={item().type === 'expense' ? 'Expense' : 'Mileage trip'} onClose={props.onClose}>
      <header class="detail-hero">
        <span class={`entry-icon ${item().type === 'expense' ? '' : 'entry-icon-trip'}`}>
          <Icon name={item().type === 'expense' ? 'expense' : 'trip'} />
        </span>
        <div class="detail-hero-main">
          <strong>{title()}</strong>
          <span>{formatDateShort(item().fields.date)}</span>
        </div>
        <span class="detail-amount">
          {item().type === 'expense'
            ? formatMoney(item().fields.amount)
            : formatMiles(item().fields.miles)}
        </span>
      </header>

      <section class="detail-status" data-tone={status().tone} aria-live="polite">
        <span class="detail-status-icon" classList={{ 'is-spinning': status().tone === 'busy' }}>
          <Icon name={status().icon} />
        </span>
        <div class="detail-status-text">
          <strong>{status().title}</strong>
          <Show when={status().detail}>
            <p classList={{ 'is-error': item().status === 'error' }}>{status().detail}</p>
          </Show>
        </div>
        <Show when={status().action}>
          <button
            type="button"
            class="sync-status-btn"
            onClick={() => props.onAction(status().action)}
          >
            {ACTION_LABEL[status().action]}
          </button>
        </Show>
      </section>

      <h3 class="panel-heading">Details</h3>
      <dl class="kv">
        <For each={fieldRows(item())}>
          {([label, value]) => (
            <div>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          )}
        </For>
      </dl>

      <h3 class="panel-heading">Files</h3>
      {/* Rebuilt whenever `version` changes — the parent bumps it after an edit
          that may have changed the files — and not on a mere refresh. */}
      <Show when={{ v: props.version }} keyed>
        {() => <DetailFiles entry={unwrap(untrack(item))} onDescribed={props.onDescribed} />}
      </Show>

      <h3 class="panel-heading">Open in Google</h3>
      <div class="detail-links">
        <a class="link-chip" href={rowHref()} target="_blank" rel="noopener noreferrer">
          <Icon name="sheet" />
          {found() ? `Sheet · row ${found().entry.rowNumber}` : 'Sheet'}
        </a>
        <Show when={evidenceUrl()}>
          <a class="link-chip" href={evidenceUrl()} target="_blank" rel="noopener noreferrer">
            <Icon name="folder" />
            Files in Drive
          </a>
        </Show>
      </div>
      <Show when={synced()}>
        <p class="detail-check" data-phase={lookup().phase}>
          <Show when={lookup().phase === 'checking'}>Checking your Sheet…</Show>
          <Show when={lookup().phase === 'found'}>
            <Icon name="check" /> Found in the {found()?.entry.tab} tab, row{' '}
            {found()?.entry.rowNumber}.
          </Show>
          <Show when={lookup().phase === 'missing'}>
            <Icon name="alert" /> Not found in your Sheet. It may have been deleted there, or moved
            to another tab.
          </Show>
          <Show when={lookup().phase === 'failed'}>
            <Icon name="alert" /> Couldn't check your Sheet: {lookup().error}{' '}
            <button type="button" class="text-btn" onClick={check}>
              Try again
            </button>
          </Show>
          <Show when={lookup().phase === 'unavailable'}>{lookup().reason}.</Show>
        </p>
      </Show>

      <h3 class="panel-heading">Record</h3>
      <dl class="kv">
        <div>
          <dt>Logged</dt>
          <dd>{formatStamp(item().createdAt)}</dd>
        </div>
        <Show when={item().syncedAt}>
          <div>
            <dt>Synced</dt>
            <dd>{formatStamp(item().syncedAt)}</dd>
          </div>
        </Show>
        <Show when={item().lastAttemptAt && !synced()}>
          <div>
            <dt>Last attempt</dt>
            <dd>{formatStamp(item().lastAttemptAt)}</dd>
          </div>
        </Show>
        <Show when={item().attempts}>
          <div>
            <dt>Failed attempts</dt>
            <dd>{item().attempts}</dd>
          </div>
        </Show>
        <div>
          <dt>Entry ID</dt>
          <dd class="mono">{shortId(item().id)}</dd>
        </div>
      </dl>

      <Show when={events().length > 0}>
        <details class="detail-history">
          <summary>Activity for this entry ({events().length})</summary>
          <ol class="act-list">
            <For each={events()}>
              {(event) => (
                <li class="act-item" data-level={event.level}>
                  <span class="act-icon">
                    <Icon name={event.level === 'info' ? 'check' : 'alert'} />
                  </span>
                  <span class="act-message">{event.message}</span>
                  <time class="act-time" datetime={event.at}>
                    {formatClock(event.at)}
                  </time>
                </li>
              )}
            </For>
          </ol>
        </details>
      </Show>

      <div class="detail-actions">
        <button
          type="button"
          class="btn btn-secondary"
          disabled={!canEdit() || busy()}
          onClick={() =>
            props.onEdit(synced() ? { kind: 'sheet', entry: found().entry } : { kind: 'queued' })
          }
        >
          <Icon name="edit" /> Edit
        </button>
        <button
          type="button"
          class="btn btn-danger-outline"
          disabled={!canDelete() || busy()}
          onClick={handleDelete}
        >
          <Icon name="trash" /> {busy() ? 'Deleting…' : 'Delete'}
        </button>
      </div>
    </Sheet>
  )
}

//
// The entry's files as a grid of previews — pictures where there are
// pictures, colour-coded type tiles where there aren't — each opening the
// full viewer. Entries whose thumbnails were lost (synced before they were
// kept) have them fetched from Drive here and handed back (`onDescribed`)
// to be remembered, so the home list gets them too.
//
function DetailFiles(props) {
  const hasPictures = props.entry.attachments?.length || localFilesOf(props.entry).length
  const evidence = createEntryEvidence(props.entry, {
    eager: !hasPictures,
    onDescribed: props.onDescribed,
  })
  const [viewing, setViewing] = createSignal(null)

  const meta = (item) => item.file || item.meta

  return (
    <>
      <Show
        when={evidence.phase() !== 'failed'}
        fallback={
          <p class="detail-note">
            <Icon name="alert" /> {evidence.error()}{' '}
            <Show when={props.entry.evidenceUrl}>
              <a href={props.entry.evidenceUrl} target="_blank" rel="noopener noreferrer">
                Open in Drive
              </a>
            </Show>
          </p>
        }
      >
        <Show
          when={evidence.items.length > 0}
          fallback={<p class="detail-note">No files attached.</p>}
        >
          <ul class="att-grid">
            <For each={evidence.items}>
              {(item, i) => (
                <li class="att-item">
                  <div class="att-cell">
                    <button
                      type="button"
                      class="att-preview"
                      onClick={() => setViewing(i())}
                      aria-label={`View ${meta(item).name}`}
                    >
                      <AttachmentTile
                        file={meta(item)}
                        thumbUrl={item.thumbUrl}
                        previewUrl={item.previewUrl}
                        busy={item.status === 'loading' && !item.thumbUrl}
                      />
                    </button>
                  </div>
                  <div class="att-caption">
                    <strong title={meta(item).name}>{displayName(meta(item).name)}</strong>
                    <span>
                      {KIND_META[kindOf(meta(item))].label}
                      <Show when={meta(item).size}> · {formatBytes(meta(item).size)}</Show>
                    </span>
                  </div>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>

      <Show when={viewing() !== null}>
        <AttachmentViewer
          items={evidence.items}
          index={viewing()}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
          onLoad={evidence.load}
        />
      </Show>
    </>
  )
}
