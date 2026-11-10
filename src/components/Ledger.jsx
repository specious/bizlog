import { createSignal, createMemo, createEffect, For, Show } from 'solid-js'
import { state, session, activeBusiness, storageHealth } from '../lib/store.js'
import { signIn } from '../lib/google-auth.js'
import { fetchLedger } from '../lib/ledger.js'
import { monthKey, groupByMonth } from '../lib/group.js'
import { formatMoney, formatDateShort, formatMiles } from '../lib/format.js'
import TypeFilter from './TypeFilter.jsx'
import ExpenseForm from './ExpenseForm.jsx'
import TripForm from './TripForm.jsx'
import StorageNotice from './StorageNotice.jsx'
import Icon from './Icon.jsx'

export default function Ledger() {
  const [entries, setEntries] = createSignal([])
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal(null)
  const [search, setSearch] = createSignal('')
  const [typeFilter, setTypeFilter] = createSignal('all')
  const [expanded, setExpanded] = createSignal(new Set())
  const [editingEntry, setEditingEntry] = createSignal(null)

  async function load() {
    const business = activeBusiness()
    if (!business) return
    setLoading(true)
    setError(null)
    try {
      const data = await fetchLedger(business)
      setEntries(data)
      const firstKey = data[0] && monthKey(data[0].fields.date)
      if (firstKey) setExpanded(new Set([firstKey]))
    } catch (err) {
      setError(err.message)
    }
    setLoading(false)
  }

  // Reacts to sign-in rather than guessing with a timer: this fires
  // once on mount if already signed in, and again the moment signIn()
  // elsewhere actually completes — the auth callback flips
  // state.signedIn, which is this effect's only tracked dependency.
  createEffect(() => {
    if (state.signedIn) load()
  })

  // Google's raw error is no help when the cause is already named above.
  const driveProblem = () => storageHealth()[activeBusiness()?.id]?.diagnosis.status === 'problem'

  function matchesSearch(e, q) {
    if (!q) return true
    const haystack =
      e.type === 'expense'
        ? `${e.fields.vendor} ${e.fields.category} ${e.fields.description} ${e.fields.notes}`
        : `${e.fields.from} ${e.fields.to} ${e.fields.purpose} ${e.fields.notes}`
    return haystack.toLowerCase().includes(q)
  }

  const filtered = createMemo(() => {
    const q = search().trim().toLowerCase()
    return entries().filter(
      (e) => (typeFilter() === 'all' || e.type === typeFilter()) && matchesSearch(e, q),
    )
  })

  // How many each toggle would show, ignoring the other toggles but not the
  // search — the numbers answer "what would I get if I tapped this".
  const typeCounts = createMemo(() => {
    const q = search().trim().toLowerCase()
    const matching = entries().filter((e) => matchesSearch(e, q))
    return {
      all: matching.length,
      expense: matching.filter((e) => e.type === 'expense').length,
      mileage: matching.filter((e) => e.type === 'mileage').length,
    }
  })

  const groups = createMemo(() => groupByMonth(filtered()))

  function toggleMonth(key) {
    const next = new Set(expanded())
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setExpanded(next)
  }

  function handleClosedEdit() {
    setEditingEntry(null)
  }

  async function handleSavedEdit() {
    setEditingEntry(null)
    await load()
  }

  return (
    <main class="ledger">
      <Show when={!state.signedIn}>
        <div class="card auth-card">
          <Show when={session().state === 'expired'}>
            <p class="account-status">
              <span class="status-dot status-dot-off" aria-hidden="true" />
              Google session expired
            </p>
          </Show>
          <p>
            {session().state === 'expired'
              ? 'Your sign-in timed out. Sign in again to view and edit everything you’ve logged.'
              : 'Sign in with Google to view and edit everything you’ve logged.'}
          </p>
          <button
            class="btn btn-primary btn-block"
            type="button"
            disabled={!state.authReady}
            onClick={() => signIn()}
          >
            {state.authReady
              ? session().state === 'expired'
                ? 'Sign in again'
                : 'Sign in with Google'
              : 'Loading…'}
          </button>
        </div>
      </Show>

      <Show when={state.signedIn}>
        <div class="ledger-toolbar">
          <input
            type="text"
            class="ledger-search"
            placeholder="Search vendor, purpose, notes…"
            value={search()}
            onInput={(e) => setSearch(e.target.value)}
            aria-label="Search entries"
          />
          <TypeFilter value={typeFilter()} onChange={setTypeFilter} counts={typeCounts()} />
        </div>

        <Show when={activeBusiness()}>
          <StorageNotice businessId={activeBusiness().id} />
        </Show>

        <Show when={loading()}>
          <p class="empty-hint">Loading your ledger…</p>
        </Show>

        <Show when={error() && !driveProblem()}>
          <div class="card">
            <p class="empty-hint">Couldn't load the ledger: {error()}</p>
            <button class="btn btn-secondary btn-block" type="button" onClick={load}>
              Try again
            </button>
          </div>
        </Show>

        <Show when={!loading() && !error() && entries().length === 0}>
          <p class="empty-hint">Nothing logged yet for this business.</p>
        </Show>

        <Show when={!loading() && !error() && entries().length > 0 && filtered().length === 0}>
          <p class="empty-hint">No entries match that search.</p>
        </Show>

        <For each={groups()}>
          {(group) => (
            <section class="month-group">
              <button
                type="button"
                class="month-header"
                onClick={() => toggleMonth(group.key)}
                aria-expanded={expanded().has(group.key)}
                aria-controls={`month-panel-${group.key}`}
              >
                <span class="month-header-title">
                  <span class="month-chevron">
                    <Icon name="chevron-down" />
                  </span>
                  {group.label}
                </span>
                <span class="month-header-totals">
                  {group.totalAmount > 0 && formatMoney(group.totalAmount)}
                  {group.totalMiles > 0 && ` · ${formatMiles(group.totalMiles)}`}
                </span>
              </button>

              <Show when={expanded().has(group.key)}>
                <ul class="entry-list" id={`month-panel-${group.key}`}>
                  <For each={group.entries}>
                    {(entry) => (
                      <li>
                        <button
                          type="button"
                          class="entry-row entry-row-button"
                          onClick={() => setEditingEntry(entry)}
                        >
                          <span
                            class={`entry-icon ${entry.type === 'expense' ? '' : 'entry-icon-trip'}`}
                          >
                            <Icon name={entry.type === 'expense' ? 'expense' : 'trip'} />
                          </span>
                          <div class="entry-main">
                            <span class="entry-title">
                              {entry.type === 'expense'
                                ? entry.fields.vendor
                                : `${entry.fields.from} → ${entry.fields.to}`}
                            </span>
                            <span class="entry-sub">
                              {formatDateShort(entry.fields.date)}
                              {entry.type === 'expense' && entry.fields.category
                                ? ` · ${entry.fields.category}`
                                : ''}
                            </span>
                          </div>
                          <span class="entry-amount">
                            {entry.type === 'expense'
                              ? formatMoney(entry.fields.amount)
                              : formatMiles(entry.fields.miles)}
                          </span>
                          <span class="entry-edit-chevron">
                            <Icon name="chevron-right" />
                          </span>
                        </button>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </section>
          )}
        </For>
      </Show>

      <Show when={editingEntry()?.type === 'expense'}>
        <ExpenseForm
          business={activeBusiness()}
          entry={editingEntry()}
          onClose={handleClosedEdit}
          onSaved={handleSavedEdit}
          onDeleted={handleSavedEdit}
        />
      </Show>
      <Show when={editingEntry()?.type === 'mileage'}>
        <TripForm
          business={activeBusiness()}
          entry={editingEntry()}
          onClose={handleClosedEdit}
          onSaved={handleSavedEdit}
          onDeleted={handleSavedEdit}
        />
      </Show>
    </main>
  )
}
