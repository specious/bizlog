import { createSignal, createMemo, createEffect, For, Show } from 'solid-js'
import { createStore, reconcile, unwrap } from 'solid-js/store'
import { activeBusiness, online, showToast, state } from '../lib/store.js'
import { listEntries, patchEntry, deleteQueuedEntry } from '../lib/outbox.js'
import { listPendingEdits, queueDelete } from '../lib/pending-edits.js'
import { offlineEntryOf, overlayPendingOnOutbox, pendingLabel } from '../lib/pending-overlay.js'
import { deleteEntry, deleteSituation, locateSheetEntry } from '../lib/delete-entry.js'
import { entryEvidenceUrl } from '../lib/evidence.js'
import { updateBackup } from '../lib/backups.js'
import { formatEntryDetail, formatFigure } from '../lib/format.js'
import { missingLabel } from '../lib/completeness.js'
import { storageBlocker } from '../lib/sync-status.js'
import Icon from './Icon.jsx'
import TypeFilter from './TypeFilter.jsx'
import { iconClassOf, iconOf, titleOf } from '../lib/entry-types.js'
import { enabledModules, visibleTypes } from '../lib/modules.js'
import EntryFiles from './EntryFiles.jsx'
import EntryFilesViewer from './EntryFilesViewer.jsx'
import EntryDetail from './EntryDetail.jsx'
import ConfirmDelete from './ConfirmDelete.jsx'
import PendingChange from './PendingChange.jsx'
import EntryCard from './EntryCard.jsx'
import { formFor } from './entry-forms.js'
import { compact } from '../lib/media.js'
import { describeEntryFiles } from '../lib/entry-files.js'

const STATUS_ICON = { pending: 'clock', syncing: 'sync', synced: 'check', error: 'alert' }
const STATUS_TEXT = { pending: 'Waiting to sync', syncing: 'Syncing…' }
// A card says where every entry stands in words, not only the ones in transit.
const CARD_STATUS = { ...STATUS_TEXT, synced: 'Synced', error: 'Not sent' }
const CARD_TONE = { synced: 'ok', error: 'error' }
const FILTER_KEY = 'bizlog.logFilter'
const FILTERS = ['all', 'expense', 'mileage']
const EMPTY_FOR = { expense: 'expenses', mileage: 'trips' }

// What an entry is called to someone who can't see its row: for a button's
// accessible name.
const rowName = (item) => (item.type === 'mileage' ? 'trip' : titleOf(item))

function loadFilter() {
  try {
    const saved = localStorage.getItem(FILTER_KEY)
    return FILTERS.includes(saved) ? saved : 'all'
  } catch {
    return 'all'
  }
}

//
// The home screen's log: what this device has recorded, newest first, as
// rows that open. Tapping a row opens its detail page (EntryDetail), from
// which it can be inspected, jumped to in the Sheet or Drive, edited or
// removed; tapping a thumbnail goes straight to that file full size. Edit and
// Delete are also on the row itself, for when that's all that's wanted.
//
// `view` is what's open, kept here rather than in a row: the list is
// refreshed whenever a sync progresses, and anything owned by a row would
// be torn down with it.
//
export default function RecentEntries(props) {
  // Set when the entry's business has no Drive files to send to — its Retry
  // would only fail the same way, so it offers the fix instead.
  const heldBy = (item) => storageBlocker(props.ctx(), item.businessId)
  // A store reconciled by entry id, not a signal replaced wholesale: each
  // refresh then touches only what actually changed, so rows (and their
  // thumbnails) aren't rebuilt every time a sync reports progress.
  const [items, setItems] = createStore([])
  const [filter, setFilterSignal] = createSignal(loadFilter())
  // { id, version, fromRow } while an entry's page is open (or, with
  // `fromRow`, while an edit form opened straight from its row is — there's
  // no page behind it to return to); `version` is bumped after an edit so the
  // page rebuilds anything the edit may have changed.
  const [view, setView] = createSignal(null)
  // { kind: 'sheet' | 'queued', entry } while that entry's edit form is
  // open. Separate from `view` so the form is handed a fixed snapshot
  // (see the keyed Show below) and never reads state that has moved on
  // while it's being torn down.
  const [edit, setEdit] = createSignal(null)
  // { entry, index } while a thumbnail's viewer is open.
  const [viewing, setViewing] = createSignal(null)
  // The id of the entry whose Sheet row is being looked up for a row button —
  // one at a time, so a second tap can't start a second flow.
  const [locating, setLocating] = createSignal(null)
  // What a row's Delete asked about, fixed at that moment (see EntryDetail):
  // { item, situation, sheetEntry, evidenceUrl }, or null.
  const [confirming, setConfirming] = createSignal(null)
  // The waiting change whose sheet is open (see PendingChange), or null.
  const [pendingView, setPendingView] = createSignal(null)

  function setFilter(next) {
    setFilterSignal(next)
    try {
      localStorage.setItem(FILTER_KEY, next)
    } catch {
      // Not remembered; it just starts on All next time.
    }
  }

  async function refresh(business) {
    const all = await listEntries()
    // What the person last made each entry is shown, not what the Sheet still
    // has: changes waiting to be sent are laid over (see pending-overlay.js).
    const waiting = business ? await listPendingEdits(business.id) : []
    setItems(
      reconcile(
        overlayPendingOnOutbox(
          business ? all.filter((i) => i.businessId === business.id) : [],
          waiting,
        ),
        { key: 'id' },
      ),
    )
  }

  // Both reactive dependencies — the active business and the refresh
  // counter — must be read synchronously, before refresh()'s first
  // `await`, or Solid can't track them: a signal read after an await
  // happens outside the effect's tracked window and is invisible to it.
  createEffect(() => {
    const business = activeBusiness()
    props.refreshTick
    refresh(business)
  })

  // What to tap, in words, for the modules this business tracks.
  const addActions = () => {
    const on = enabledModules(activeBusiness())
    const names = [
      on.includes('expenses') && 'Add expense',
      on.includes('mileage') && 'Add mileage trip',
      on.includes('income') && 'Add income',
    ].filter(Boolean)
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0]
  }

  const counts = createMemo(() => ({
    all: items.length,
    expense: items.filter((i) => i.type === 'expense').length,
    mileage: items.filter((i) => i.type === 'mileage').length,
    income: items.filter((i) => i.type === 'income').length,
  }))
  const visible = createMemo(() =>
    filter() === 'all' ? items : items.filter((i) => i.type === filter()),
  )

  const open = (id) => setView({ id, version: 0 })
  const current = () => items.find((i) => i.id === view()?.id) ?? null
  // The open entry vanishing (deleted here, or pruned) closes its page.
  createEffect(() => {
    if (view() && !current()) {
      setEdit(null)
      setView(null)
    }
  })

  async function afterEdit(patch) {
    const id = view().id
    if (patch) await patchEntry(id, patch)
    await refresh(activeBusiness())
    setEdit(null)
    setView(view()?.fromRow ? null : { id, version: (view()?.version ?? 0) + 1 })
    props.onChanged?.()
  }

  async function handleDeleted(result) {
    const id = view().id
    // A delete that is waiting for the Sheet leaves the entry where it is,
    // marked: the record goes when the row has.
    if (!result?.queued) await deleteQueuedEntry(id)
    else props.onQueued?.()
    setEdit(null)
    setView(null)
    await refresh(activeBusiness())
    props.onChanged?.()
  }

  // What the edit forms report after saving a Sheet row: keep the local
  // record in step with it. New files make its remembered list of files
  // stale, so that is dropped and rebuilt from Drive next time it's shown.
  const afterSheetEdit = async (saved) => {
    // Kept for later (the Sheet couldn't be reached): the list already shows
    // it, laid over, and the local record changes once the Sheet has it.
    if (saved.queued) {
      await afterEdit()
      return props.onQueued?.()
    }
    // The on-device copy, if there is one, follows the edit — details, and
    // any files attached in it — so a rebuild restores what's true now.
    await updateBackup(view().id, { fields: saved.fields, addFiles: saved.files })
    return afterEdit({
      fields: saved.fields,
      evidenceUrl: saved.evidenceUrl,
      ...(saved.filesAdded ? { attachments: null } : {}),
    })
  }

  // A queued entry edited in place is pending again: let it try to go out.
  async function afterQueued() {
    await afterEdit()
    props.onAction('sync')
  }

  // Looks the entry up as it is now, after the slow part of a row button:
  // it may have started syncing, vanished, or moved on in the meantime.
  // Null (with the reason shown) when it's no longer fit for the action.
  function stillThere(id, status) {
    const fresh = items.find((i) => i.id === id)
    if (!fresh) return null
    if (fresh.status === 'syncing') {
      showToast('It’s syncing right now — try again in a moment.', 'error')
      return null
    }
    if (fresh.status !== status) {
      showToast('That entry just changed — have another look and try again.', 'error')
      return null
    }
    return unwrap(fresh)
  }

  async function locate(item) {
    setLocating(item.id)
    try {
      return await locateSheetEntry(activeBusiness(), unwrap(item), {
        online: online(),
        signedIn: state.signedIn,
      })
    } finally {
      setLocating(null)
    }
  }

  // Edit, from the row. An entry still on this device opens its form at once;
  // a synced one needs its row in the Sheet first. When that can't be found
  // the page explains why (and offers the way back), so that's where it goes.
  async function editFromRow(item) {
    if (locating() || item.status === 'syncing') return
    const status = item.status
    const located = await locate(item)
    const entry = stillThere(item.id, status)
    if (!entry) return
    if (located.phase === 'unsent') {
      setView({ id: entry.id, version: 0, fromRow: true })
      return setEdit({ kind: 'queued', entry })
    }
    // A change already waiting for this entry means the next one is folded into
    // it, not written over the Sheet's row, which that change is about to
    // update. Likewise when the Sheet can't be asked.
    if (located.phase === 'found' && !entry.pending) {
      setView({ id: entry.id, version: 0, fromRow: true })
      return setEdit({ kind: 'sheet', entry: located.entry })
    }
    if (located.phase === 'unavailable' || (located.phase === 'found' && entry.pending)) {
      if (entry.pending && entry.pending.status !== 'pending') return setPendingView(entry.pending)
      setView({ id: entry.id, version: 0, fromRow: true })
      return setEdit({ kind: 'sheet', entry: offlineEntryOf(entry) })
    }
    if (located.phase === 'missing') {
      showToast(
        'This entry’s row isn’t in your Sheet, so it can’t be edited — here’s why.',
        'error',
      )
    } else {
      showToast(`Couldn’t open it for editing: ${located.reason}.`, 'error')
    }
    open(entry.id)
  }

  // Delete, from the row: the same question, in the same words, as from the
  // entry's page — asked about where the entry actually is.
  async function deleteFromRow(item) {
    if (locating() || item.status === 'syncing') return
    const status = item.status
    const located = await locate(item)
    const entry = stillThere(item.id, status)
    if (!entry) return
    if (entry.pending?.op === 'delete') return setPendingView(entry.pending)
    if (located.phase === 'failed') {
      return showToast(
        `Couldn’t delete it: ${located.reason}. Deleting a synced entry removes its row from your Sheet, so it has to be able to reach it.`,
        'error',
      )
    }
    // The Sheet can't be reached: the delete is kept and made when it can be.
    if (located.phase === 'unavailable' || (located.phase === 'found' && entry.pending)) {
      return setConfirming({
        item: entry,
        situation: 'queued',
        sheetEntry: offlineEntryOf(entry),
        evidenceUrl: entry.evidenceUrl || entryEvidenceUrl(entry),
      })
    }
    setConfirming({
      item: entry,
      situation: deleteSituation(located),
      sheetEntry: located.entry,
      evidenceUrl: located.entry?.evidenceUrl || entry.evidenceUrl || entryEvidenceUrl(entry),
    })
  }

  // Runs inside the confirmation, which shows whatever it throws.
  async function performRowDelete({ trashFiles }) {
    const { item, ...asked } = confirming()
    if (asked.situation === 'queued') {
      await queueDelete({ businessId: item.businessId, entry: asked.sheetEntry, trashFiles })
      showToast('Marked for deletion — it’s removed from your Sheet when you’re back online')
      await refresh(activeBusiness())
      props.onChanged?.()
      return props.onQueued?.()
    }
    await deleteEntry(activeBusiness(), item, { ...asked, trashFiles })
    showToast(trashFiles ? 'Entry deleted — its files are in the Drive trash' : 'Entry deleted')
    await refresh(activeBusiness())
    props.onChanged?.()
  }

  async function handleDescribed(attachments) {
    await patchEntry(view().id, { attachments })
    await refresh(activeBusiness())
  }

  const sheetUrl = () =>
    activeBusiness() &&
    `https://docs.google.com/spreadsheets/d/${activeBusiness().spreadsheetId}/edit`
  const folderUrl = () =>
    activeBusiness() && `https://drive.google.com/drive/folders/${activeBusiness().driveFolderId}`

  // Why an entry that didn't go out didn't, in a phrase.
  const trouble = (item) => (heldBy(item) ? `waiting — ${heldBy(item).reason}` : item.error)

  // What Retry or "Fix this" does for one that failed, on a row or a card.
  const retryButton = (item) => (
    <Show when={item.status === 'error'}>
      <Show
        when={heldBy(item)}
        fallback={
          <button class="retry-btn" type="button" onClick={() => props.onAction('retry', item)}>
            Retry
          </button>
        }
      >
        <button class="retry-btn" type="button" onClick={() => props.onAction('repair', item)}>
          Fix this
        </button>
      </Show>
    </Show>
  )

  // Edit and Delete, on a row or a card. `spelled` writes the word beside Edit.
  const rowActions = (item, spelled) => (
    <div class="entry-actions">
      <button
        type="button"
        class="icon-btn"
        disabled={item.status === 'syncing' || locating() !== null}
        title={item.status === 'syncing' ? 'Syncing right now' : 'Edit'}
        aria-label={`Edit ${rowName(item)}`}
        onClick={() => editFromRow(item)}
      >
        <Icon name="edit" />
        <Show when={spelled}>
          <span>Edit</span>
        </Show>
      </button>
      <button
        type="button"
        class="icon-btn icon-btn-danger"
        disabled={item.status === 'syncing' || locating() !== null}
        title={item.status === 'syncing' ? 'Syncing right now' : 'Delete'}
        aria-label={`Delete ${rowName(item)}`}
        aria-busy={locating() === item.id || undefined}
        onClick={() => deleteFromRow(item)}
      >
        <Icon name={locating() === item.id ? 'sync' : 'trash'} />
      </button>
    </div>
  )

  const openLabel = (item) =>
    [`Open ${rowName(item)}`, item.status, missingLabel(item)].filter(Boolean).join(', ')

  // What a card has to point out: why it isn't sent, and what it still lacks.
  const cardFlags = (item) =>
    [
      item.status === 'error' && { tone: 'error', icon: 'alert', text: trouble(item) },
      missingLabel(item) && { tone: 'warn', icon: 'alert', text: missingLabel(item) },
      describeEntryFiles(item).lost && {
        tone: 'warn',
        icon: 'alert',
        text: 'Receipt not recovered',
      },
    ].filter(Boolean)

  const entryCard = (item) => {
    const files = () => describeEntryFiles(item)
    const waiting = () => item.pending
    return (
      <EntryCard
        entry={item}
        files={files().files}
        attached={files().unknownCount}
        lost={files().lost}
        onOpen={() => open(item.id)}
        onView={files().lost ? undefined : () => setViewing({ entry: unwrap(item), index: 0 })}
        label={openLabel(item)}
        flags={cardFlags(item)}
        footer={
          <>
            <span
              class="ecard-status"
              data-tone={waiting() ? 'busy' : (CARD_TONE[item.status] ?? 'busy')}
              data-status={item.status}
            >
              <Icon name={waiting() ? 'clock' : STATUS_ICON[item.status]} />
              {waiting() ? pendingLabel(waiting()) : CARD_STATUS[item.status]}
            </span>
            {retryButton(item)}
            {rowActions(item, true)}
          </>
        }
      />
    )
  }

  return (
    <div class="recent">
      <div class="quick-links">
        <a class="link-chip" href={sheetUrl()} target="_blank" rel="noopener noreferrer">
          <Icon name="sheet" />
          Sheet
        </a>
        <a class="link-chip" href={folderUrl()} target="_blank" rel="noopener noreferrer">
          <Icon name="folder" />
          Drive folder
        </a>
      </div>

      <Show
        when={items.length > 0}
        fallback={
          <p class="empty-hint">
            Nothing logged from this device recently — tap {addActions()} below, or check the Ledger
            for your full history.
          </p>
        }
      >
        <TypeFilter
          value={filter()}
          onChange={setFilter}
          counts={counts()}
          types={visibleTypes(
            activeBusiness(),
            items.map((i) => i.type),
          )}
        />

        <Show
          when={visible().length > 0}
          fallback={
            <p class="empty-hint">No {EMPTY_FOR[filter()]} logged from this device lately.</p>
          }
        >
          <Show
            when={!compact()}
            fallback={
              <ul class="card-list">
                <For each={visible()}>{entryCard}</For>
              </ul>
            }
          >
            <ul class="entry-list">
              <For each={visible()}>
                {(item) => (
                  <li class={`entry-row entry-row-split status-${item.status}`}>
                    <div class="entry-line">
                      <button
                        type="button"
                        class="entry-open"
                        onClick={() => open(item.id)}
                        aria-label={openLabel(item)}
                      >
                        <span class={`entry-icon ${iconClassOf(item.type)}`}>
                          <Icon name={iconOf(item.type)} />
                        </span>
                        <div class="entry-main">
                          <span class="entry-title">{titleOf(item)}</span>
                          <span class="entry-sub">
                            {formatEntryDetail(item)}
                            {item.status === 'error'
                              ? ` · ${trouble(item)}`
                              : STATUS_TEXT[item.status]
                                ? ` · ${STATUS_TEXT[item.status]}`
                                : ''}
                            {item.pending ? ` · ${pendingLabel(item.pending)}` : ''}
                          </span>
                          <Show when={missingLabel(item)}>
                            <span class="entry-flags">
                              <span class="entry-flag" data-tone="warn">
                                <Icon name="alert" /> {missingLabel(item)}
                              </span>
                            </span>
                          </Show>
                        </div>
                        <span class="entry-amount">{formatFigure(item)}</span>
                        <span class="entry-status" role="img" aria-label={item.status}>
                          <Icon name={STATUS_ICON[item.status]} />
                        </span>
                      </button>
                      {retryButton(item)}
                      {rowActions(item)}
                    </div>
                    <EntryFiles
                      item={item}
                      onOpen={(index) => setViewing({ entry: unwrap(item), index })}
                      onExplain={() => open(item.id)}
                    />
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </Show>

      <Show when={viewing()}>
        <EntryFilesViewer
          entry={viewing().entry}
          index={viewing().index}
          onClose={() => setViewing(null)}
        />
      </Show>

      <Show when={confirming()}>
        <ConfirmDelete
          situation={confirming().situation}
          noun="entry"
          business={activeBusiness()}
          type={confirming().item.type}
          evidenceUrl={confirming().evidenceUrl}
          onConfirm={performRowDelete}
          onClose={() => setConfirming(null)}
        />
      </Show>

      <Show when={pendingView()}>
        <PendingChange
          record={pendingView()}
          business={activeBusiness()}
          onClose={() => setPendingView(null)}
          onChanged={async () => {
            await refresh(activeBusiness())
            props.onChanged?.()
          }}
          onSync={() => props.onQueued?.()}
        />
      </Show>

      <Show when={view() && !view().fromRow && current() && !edit() && !pendingView()}>
        <EntryDetail
          item={current}
          business={activeBusiness()}
          ctx={props.ctx}
          version={view().version}
          onClose={() => setView(null)}
          onAction={(action) =>
            action === 'review'
              ? setPendingView(current().pending)
              : props.onAction(action, current())
          }
          onEdit={(target) =>
            setEdit(target.kind === 'queued' ? { ...target, entry: unwrap(current()) } : target)
          }
          onDeleted={handleDeleted}
          onDescribed={handleDescribed}
        />
      </Show>

      <Show when={edit()} keyed>
        {(target) => {
          const Form = formFor(target.entry.type)
          return (
            <Form
              business={activeBusiness()}
              entry={target.kind === 'sheet' ? target.entry : undefined}
              queued={target.kind === 'queued' ? target.entry : undefined}
              onClose={() => afterEdit()}
              onSaved={(saved) => (target.kind === 'sheet' ? afterSheetEdit(saved) : afterQueued())}
              onDeleted={handleDeleted}
            />
          )
        }}
      </Show>
    </div>
  )
}
