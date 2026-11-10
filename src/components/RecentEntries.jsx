import { createSignal, createMemo, createEffect, For, Show } from 'solid-js'
import { createStore, reconcile, unwrap } from 'solid-js/store'
import { activeBusiness } from '../lib/store.js'
import { listEntries, patchEntry, deleteQueuedEntry } from '../lib/outbox.js'
import { updateBackup } from '../lib/backups.js'
import { formatMoney, formatDateShort, formatMiles } from '../lib/format.js'
import { storageBlocker } from '../lib/sync-status.js'
import Icon from './Icon.jsx'
import TypeFilter from './TypeFilter.jsx'
import EntryFiles from './EntryFiles.jsx'
import EntryFilesViewer from './EntryFilesViewer.jsx'
import EntryDetail from './EntryDetail.jsx'
import ExpenseForm from './ExpenseForm.jsx'
import TripForm from './TripForm.jsx'

const STATUS_ICON = { pending: 'clock', syncing: 'sync', synced: 'check', error: 'alert' }
const STATUS_TEXT = { pending: 'Waiting to sync', syncing: 'Syncing…' }
const FILTER_KEY = 'bizlog.logFilter'
const FILTERS = ['all', 'expense', 'mileage']
const EMPTY_FOR = { expense: 'expenses', mileage: 'trips' }

// The line under an entry's title: its date, then what a bookkeeper would
// want to know at a glance — category and payment method for an expense,
// the purpose for a trip.
function detailLine(item) {
  const f = item.fields
  const parts = [formatDateShort(f.date)]
  if (item.type === 'expense') {
    if (f.category) parts.push(f.category)
    if (f.paymentMethod) parts.push(f.paymentMethod)
  } else if (f.purpose) {
    parts.push(f.purpose)
  }
  return parts.join(' · ')
}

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
// removed; tapping a thumbnail goes straight to that file full size.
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
  // { id, version } while an entry's page is open; `version` is bumped
  // after an edit so the page rebuilds anything the edit may have changed.
  const [view, setView] = createSignal(null)
  // { kind: 'sheet' | 'queued', entry } while that entry's edit form is
  // open. Separate from `view` so the form is handed a fixed snapshot
  // (see the keyed Show below) and never reads state that has moved on
  // while it's being torn down.
  const [edit, setEdit] = createSignal(null)
  // { entry, index } while a thumbnail's viewer is open.
  const [viewing, setViewing] = createSignal(null)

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
    setItems(
      reconcile(business ? all.filter((i) => i.businessId === business.id) : [], { key: 'id' }),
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

  const counts = createMemo(() => ({
    all: items.length,
    expense: items.filter((i) => i.type === 'expense').length,
    mileage: items.filter((i) => i.type === 'mileage').length,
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
    setView({ id, version: (view()?.version ?? 0) + 1 })
    props.onChanged?.()
  }

  async function handleDeleted() {
    const id = view().id
    await deleteQueuedEntry(id)
    setEdit(null)
    setView(null)
    await refresh(activeBusiness())
    props.onChanged?.()
  }

  // What the edit forms report after saving a Sheet row: keep the local
  // record in step with it. New files make its remembered list of files
  // stale, so that is dropped and rebuilt from Drive next time it's shown.
  const afterSheetEdit = async (saved) => {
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

  async function handleDescribed(attachments) {
    await patchEntry(view().id, { attachments })
    await refresh(activeBusiness())
  }

  const sheetUrl = () =>
    activeBusiness() &&
    `https://docs.google.com/spreadsheets/d/${activeBusiness().spreadsheetId}/edit`
  const folderUrl = () =>
    activeBusiness() && `https://drive.google.com/drive/folders/${activeBusiness().driveFolderId}`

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
            Nothing logged from this device recently — tap Add expense or Add mileage trip below, or
            check the Ledger for your full history.
          </p>
        }
      >
        <TypeFilter value={filter()} onChange={setFilter} counts={counts()} />

        <Show
          when={visible().length > 0}
          fallback={
            <p class="empty-hint">No {EMPTY_FOR[filter()]} logged from this device lately.</p>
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
                      aria-label={`Open ${
                        item.type === 'expense' ? item.fields.vendor : 'trip'
                      }, ${item.status}`}
                    >
                      <span
                        class={`entry-icon ${item.type === 'expense' ? '' : 'entry-icon-trip'}`}
                      >
                        <Icon name={item.type === 'expense' ? 'expense' : 'trip'} />
                      </span>
                      <div class="entry-main">
                        <span class="entry-title">
                          {item.type === 'expense'
                            ? item.fields.vendor
                            : `${item.fields.from} → ${item.fields.to}`}
                        </span>
                        <span class="entry-sub">
                          {detailLine(item)}
                          {item.status === 'error'
                            ? ` · ${heldBy(item) ? `waiting — ${heldBy(item).reason}` : item.error}`
                            : STATUS_TEXT[item.status]
                              ? ` · ${STATUS_TEXT[item.status]}`
                              : ''}
                        </span>
                      </div>
                      <span class="entry-amount">
                        {item.type === 'expense'
                          ? formatMoney(item.fields.amount)
                          : formatMiles(item.fields.miles)}
                      </span>
                      <span class="entry-status" role="img" aria-label={item.status}>
                        <Icon name={STATUS_ICON[item.status]} />
                      </span>
                    </button>
                    <Show when={item.status === 'error'}>
                      <Show
                        when={heldBy(item)}
                        fallback={
                          <button
                            class="retry-btn"
                            type="button"
                            onClick={() => props.onAction('retry', item)}
                          >
                            Retry
                          </button>
                        }
                      >
                        <button
                          class="retry-btn"
                          type="button"
                          onClick={() => props.onAction('repair', item)}
                        >
                          Fix this
                        </button>
                      </Show>
                    </Show>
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

      <Show when={viewing()}>
        <EntryFilesViewer
          entry={viewing().entry}
          index={viewing().index}
          onClose={() => setViewing(null)}
        />
      </Show>

      <Show when={view() && current() && !edit()}>
        <EntryDetail
          item={current}
          business={activeBusiness()}
          ctx={props.ctx}
          version={view().version}
          onClose={() => setView(null)}
          onAction={(action) => props.onAction(action, current())}
          onEdit={(target) =>
            setEdit(target.kind === 'queued' ? { ...target, entry: unwrap(current()) } : target)
          }
          onDeleted={handleDeleted}
          onDescribed={handleDescribed}
        />
      </Show>

      <Show when={edit()} keyed>
        {(target) => {
          const Form = target.entry.type === 'expense' ? ExpenseForm : TripForm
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
