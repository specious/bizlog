import { createSignal, createEffect, For, Show } from 'solid-js'
import { activeBusiness } from '../lib/store.js'
import { listEntries, retryEntry } from '../lib/outbox.js'
import { formatMoney, formatDateShort, formatMiles } from '../lib/format.js'
import Icon from './Icon.jsx'

const STATUS_ICON = { pending: 'clock', syncing: 'sync', synced: 'check', error: 'alert' }

export default function RecentEntries(props) {
  const [items, setItems] = createSignal([])

  async function refresh(business) {
    const all = await listEntries()
    setItems(business ? all.filter((i) => i.businessId === business.id) : [])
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

  async function handleRetry(id) {
    await retryEntry(id)
    await refresh(activeBusiness())
    props.onRetry?.()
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
        when={items().length > 0}
        fallback={
          <p class="empty-hint">
            Nothing logged from this device recently — tap Expense or Trip below, or check the
            Ledger for your full history.
          </p>
        }
      >
        <ul class="entry-list">
          <For each={items()}>
            {(item) => (
              <li class={`entry-row status-${item.status}`}>
                <span class={`entry-icon ${item.type === 'expense' ? '' : 'entry-icon-trip'}`}>
                  <Icon name={item.type === 'expense' ? 'expense' : 'trip'} />
                </span>
                <div class="entry-main">
                  <span class="entry-title">
                    {item.type === 'expense'
                      ? item.fields.vendor
                      : `${item.fields.from} → ${item.fields.to}`}
                  </span>
                  <span class="entry-sub">
                    {formatDateShort(item.fields.date)}
                    {item.status === 'error' ? ` · ${item.error}` : ''}
                  </span>
                </div>
                <span class="entry-amount">
                  {item.type === 'expense'
                    ? formatMoney(item.fields.amount)
                    : formatMiles(item.fields.miles)}
                </span>
                <Show
                  when={item.status === 'error'}
                  fallback={
                    <span class="entry-status" role="img" aria-label={item.status}>
                      <Icon name={STATUS_ICON[item.status]} />
                    </span>
                  }
                >
                  <button class="retry-btn" type="button" onClick={() => handleRetry(item.id)}>
                    Retry
                  </button>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  )
}
