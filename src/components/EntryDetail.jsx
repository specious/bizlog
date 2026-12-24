import { iconClassOf, iconOf, labelOf, tabOf, titleOf } from '../lib/entry-types.js'
import { incomeLine } from '../lib/income.js'
import { createSignal, createEffect, onCleanup, untrack, For, Show } from 'solid-js'
import { unwrap } from 'solid-js/store'
import Sheet from './Sheet.jsx'
import Icon from './Icon.jsx'
import StorageNotice from './StorageNotice.jsx'
import ConfirmDelete from './ConfirmDelete.jsx'
import AttachmentTile from './AttachmentTile.jsx'
import AttachmentViewer from './AttachmentViewer.jsx'
import { session, online, showToast, storageHealth } from '../lib/store.js'
import { shortId } from '../lib/id.js'
import {
  formatFigure,
  formatMoney,
  formatMiles,
  formatDateShort,
  formatRatePerMile,
  formatStamp,
} from '../lib/format.js'
import { tripCents } from '../lib/money.js'
import { listInWords, missingBasics } from '../lib/completeness.js'
import { gapNote, loggedAtOf } from '../lib/lateness.js'
import { KIND_META, displayName, formatBytes, kindOf } from '../lib/attachments.js'
import { localFilesOf, receiptsLost } from '../lib/entry-files.js'
import { createEntryEvidence } from '../lib/entry-evidence.js'
import { activityTick, listActivity } from '../lib/activity.js'
import { describeEntry, formatClock } from '../lib/sync-status.js'
import { findLedgerEntry } from '../lib/ledger.js'
import { queueDelete } from '../lib/pending-edits.js'
import { offlineEntryOf, pendingLabel } from '../lib/pending-overlay.js'
import { deleteEntry } from '../lib/delete-entry.js'
import { entryEvidenceUrl } from '../lib/evidence.js'
import { MAX_AUTO_ATTEMPTS } from '../lib/retry.js'
import { cachedTabGid, sheetUrl, tabGid } from '../lib/sheet-links.js'

const ACTION_LABEL = {
  'sign-in': 'Sign in',
  sync: 'Sync now',
  retry: 'Retry now',
  repair: 'Fix this',
  review: 'Review',
}

// "Sep 16 – Sep 18" for a trip's dates, or what's there if only one is.
function tripDates(f) {
  if (f.travelStart && f.travelEnd) {
    return `${formatDateShort(f.travelStart)} – ${formatDateShort(f.travelEnd)}`
  }
  return f.travelStart || f.travelEnd ? formatDateShort(f.travelStart || f.travelEnd) : ''
}

// "48,210.5 → 48,222.9" when both readings were logged; just the one otherwise.
function odometerRange(f) {
  const show = (v) => (v === '' || v === undefined ? '' : Number(v).toLocaleString())
  const a = show(f.odometerStart)
  const b = show(f.odometerEnd)
  return a && b ? `${a} → ${b}` : a || b
}

// The facts of an entry as label/value pairs, in the order a bookkeeper
// would read them. Empty ones are left out.
function fieldRows(item) {
  const f = item.fields
  const rows =
    item.type === 'income'
      ? [
          ['Date', formatDateShort(f.date)],
          ['Kind', f.kind],
          ['Schedule C line', incomeLine(f.kind) ? `Line ${incomeLine(f.kind)}` : ''],
          ['Received by', f.receivedVia],
          ['Form expected', f.form],
          ['For', f.description],
          ['Notes', f.notes],
        ]
      : item.type === 'expense'
        ? [
            ['Date', formatDateShort(f.date)],
            ['Category', f.category],
            ['Paid with', f.paymentMethod],
            ['Purpose', f.description],
            ['Kind of meal', f.mealType === 'Travel' ? 'Away from home overnight' : f.mealType],
            ['With', f.businessAssociates],
            ['Trip to', f.travelDestination],
            ['Trip dates', tripDates(f)],
            ['No receipt', f.noReceiptReason],
            ['Notes', f.notes],
          ]
        : [
            ['Date', formatDateShort(f.date)],
            ['From', f.from],
            ['To', f.to],
            ['Purpose', f.purpose],
            ['Distance', Number(f.miles) ? formatMiles(f.miles) : ''],
            ['Rate', formatRatePerMile(f.rate)],
            ['Deduction', Number(f.miles) ? formatMoney(tripCents(f) / 100) : ''],
            ['Vehicle', f.vehicle],
            ['Odometer', odometerRange(f)],
            ['Notes', f.notes],
          ]
  return rows.filter(([, value]) => value)
}

// Where a change waiting to be sent stands, in the shape the status panel wants.
function pendingStatus(record) {
  const label = pendingLabel(record)
  if (record.status === 'conflict') {
    return {
      tone: 'warn',
      icon: 'alert',
      title: label,
      detail: record.conflict?.gone
        ? 'This entry was deleted from your Sheet, so your change wasn’t applied.'
        : 'The Sheet’s row was changed after you edited it. Nothing was overwritten — choose which version stands.',
      action: 'review',
    }
  }
  if (record.status === 'error') {
    return { tone: 'error', icon: 'alert', title: label, detail: record.error, action: 'review' }
  }
  return {
    tone: 'warn',
    icon: 'clock',
    title: label,
    detail: 'Saved on this device. It reaches your Sheet as soon as it can be reached.',
    action: 'review',
  }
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
    item().pending
      ? pendingStatus(item().pending)
      : synced() && lookup().phase === 'missing'
        ? {
            tone: 'warn',
            icon: 'alert',
            title: 'Missing from your Sheet',
            detail:
              'This entry synced earlier, but no row with its ID is in the Sheet now. It can be added back from this device.',
            action: 'resend',
          }
        : describeEntry(item(), props.ctx())
  const synced = () => item().status === 'synced'
  // When a failed entry will be sent again by itself, if it will (see retry.js);
  // an entry that needs a person says nothing here, and its button says Retry.
  const retryingAt = () => {
    const i = item()
    const coming = i.status === 'error' && i.retryAt && Date.parse(i.retryAt) > Date.now()
    return coming && (i.transient || (i.attempts || 0) < MAX_AUTO_ATTEMPTS) ? i.retryAt : null
  }
  // When the cause is already named by the notice, Google's raw error is noise.
  const driveProblem = () => storageHealth()[item().businessId]?.diagnosis.status === 'problem'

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
  const tabName = () => tabOf(item().type)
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

  // A synced entry is changed in the Sheet when it can be asked, and otherwise —
  // or when a change is already waiting for it — kept to be sent (see
  // pending-edits.js). An entry with no ID can't be, having nothing to find its
  // row by later.
  const keepsForLater = () =>
    synced() && (Boolean(item().pending) || lookup().phase === 'unavailable')
  const canEdit = () => {
    if (item().status === 'syncing') return false
    if (item().pending?.op === 'delete') return false
    return !synced() || found() !== null || keepsForLater()
  }
  // Why Edit is greyed out, in words — a button that silently does nothing
  // is the worst answer. Null when it's available.
  const editBlocked = () => {
    if (canEdit()) return null
    if (item().status === 'syncing') return 'It’s syncing right now — try again in a moment.'
    const phase = lookup().phase
    if (phase === 'missing') {
      return 'Edit needs this entry’s row in your Sheet, and it isn’t there right now (see above).'
    }
    if (phase === 'failed')
      return 'Edit needs to find this entry in your Sheet, and checking failed.'
    return 'Checking your Sheet — Edit is available once the entry is found.'
  }

  function editEntry() {
    if (!canEdit() || busy()) return
    if (!synced()) return props.onEdit({ kind: 'queued' })
    props.onEdit({
      kind: 'sheet',
      entry: keepsForLater() || !found() ? offlineEntryOf(unwrap(item())) : found().entry,
    })
  }

  const canDelete = () => {
    if (item().status === 'syncing') return false
    if (item().pending?.op === 'delete') return false
    return !synced() || found() !== null || lookup().phase === 'missing' || keepsForLater()
  }

  // What the person was told about when they asked — the situation (see
  // delete-copy.js) and where the entry's files are — or null when no
  // question is open. Fixed at that moment: the Sheet lookup can change
  // under an open dialog, and what's done must match what was said.
  const [confirmingDelete, setConfirmingDelete] = createSignal(null)
  const askDelete = () =>
    setConfirmingDelete({
      situation: !synced()
        ? 'unsent'
        : keepsForLater()
          ? 'queued'
          : found() !== null
            ? 'in-sheet'
            : 'gone',
      evidenceUrl: evidenceUrl() || entryEvidenceUrl(item()),
    })

  // Runs inside the confirmation, which shows whatever it throws.
  async function performDelete({ trashFiles }) {
    const { situation, evidenceUrl } = confirmingDelete()
    if (situation === 'in-sheet' && found() === null) {
      throw new Error('Your Sheet is being checked again — close this and try in a moment.')
    }
    setBusy(true)
    try {
      if (situation === 'queued') {
        await queueDelete({
          businessId: item().businessId,
          entry: offlineEntryOf(unwrap(item())),
          trashFiles,
        })
      } else {
        await deleteEntry(props.business, item(), {
          situation,
          sheetEntry: found()?.entry,
          evidenceUrl,
          trashFiles,
        })
      }
    } catch (err) {
      setBusy(false)
      throw err
    }
    if (situation === 'queued') {
      showToast('Marked for deletion — it’s removed from your Sheet when you’re back online')
      setBusy(false)
      return props.onDeleted({ queued: true })
    }
    showToast(trashFiles ? 'Entry deleted — its files are in the Drive trash' : 'Entry deleted')
    props.onDeleted({ queued: false })
  }

  const title = () => titleOf(item())

  return (
    <Sheet title={labelOf(item().type)} onClose={props.onClose}>
      <header class="detail-hero">
        <span class={`entry-icon ${iconClassOf(item().type)}`}>
          <Icon name={iconOf(item().type)} />
        </span>
        <div class="detail-hero-main">
          <strong>{title()}</strong>
          <span>{formatDateShort(item().fields.date)}</span>
        </div>
        <span class="detail-amount">{formatFigure(item())}</span>
      </header>

      <Show when={missingBasics(item()).length > 0}>
        <p class="receipt-note" role="note">
          <Icon name="alert" />
          <span>
            Still to fill in: {listInWords(missingBasics(item()))}. Tap Edit below whenever you’re
            ready.
          </span>
        </p>
      </Show>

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
        {() => (
          <DetailFiles
            entry={unwrap(untrack(item))}
            onDescribed={props.onDescribed}
            canAttach={canEdit() && !busy()}
            onAttach={editEntry}
          />
        )}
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
        <StorageNotice businessId={item().businessId} compact />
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
          <Show when={lookup().phase === 'failed' && !driveProblem()}>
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
          <dd>
            {formatStamp(loggedAtOf(item()))}
            <Show when={gapNote(item())}>{(note) => <> · {note()}</>}</Show>
          </dd>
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
        <Show when={retryingAt()}>
          <div>
            <dt>Next automatic try</dt>
            <dd>{formatStamp(retryingAt())}</dd>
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
          onClick={editEntry}
        >
          <Icon name="edit" /> Edit
        </button>
        <button
          type="button"
          class="btn btn-danger-outline"
          disabled={!canDelete() || busy()}
          onClick={askDelete}
        >
          <Icon name="trash" /> {busy() ? 'Deleting…' : 'Delete'}
        </button>
      </div>
      <Show when={editBlocked()}>
        <p class="detail-note">{editBlocked()}</p>
      </Show>
      <Show when={confirmingDelete()}>
        <ConfirmDelete
          situation={confirmingDelete().situation}
          noun="entry"
          business={props.business}
          type={item().type}
          evidenceUrl={confirmingDelete().evidenceUrl}
          onConfirm={performDelete}
          onClose={() => setConfirmingDelete(null)}
        />
      </Show>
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

  // What a rebuilt entry remembers of receipts that exist nowhere now: the
  // names and small previews, shown as what they are.
  const lost = receiptsLost(props.entry)
  const remembered = (props.entry.attachments ?? []).map((a) => ({
    meta: a,
    url: a.thumb ? URL.createObjectURL(a.thumb) : undefined,
  }))
  onCleanup(() => remembered.forEach((r) => r.url && URL.revokeObjectURL(r.url)))

  return (
    <>
      <Show when={lost}>
        <div class="lost-receipt" role="note">
          <Icon name="alert" />
          <div>
            <strong>The receipt{remembered.length === 1 ? '' : 's'} couldn’t be recovered</strong>
            <p>
              This entry was added back to a rebuilt Sheet after its Drive folder was deleted. Its
              receipt lived only in that folder, and this device didn’t have a copy to upload again
              — backups were off, the copy had been deleted, or the entry was sent before backups
              existed. Nothing can bring the original back.
            </p>
            <p>
              <Show when={remembered.length > 0}>
                What’s shown below is only the small preview this entry kept.{' '}
              </Show>
              If you still have the receipt, you can attach it again.
            </p>
            <button
              type="button"
              class="btn btn-secondary"
              disabled={!props.canAttach}
              onClick={props.onAttach}
            >
              <Icon name="paperclip" /> Attach the receipt again
            </button>
            <Show when={!props.canAttach}>
              <p>
                Available once this entry is in your Sheet — if it says it’s missing, add it back
                first.
              </p>
            </Show>
          </div>
        </div>
        <Show when={remembered.length > 0}>
          <ul class="att-grid is-lost">
            <For each={remembered}>
              {(r) => (
                <li class="att-item">
                  <div class="att-cell">
                    <span class="att-preview">
                      <AttachmentTile file={r.meta} thumbUrl={r.url} />
                    </span>
                  </div>
                  <div class="att-caption">
                    <strong title={r.meta.name}>{displayName(r.meta.name)}</strong>
                    <span>Preview only</span>
                  </div>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>
      <Show when={!lost}>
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
                        aria-label={`View ${item.name}`}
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
                      <strong title={item.name}>{displayName(item.name)}</strong>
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
