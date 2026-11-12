import { createSignal, createMemo, createEffect, For, Show, untrack } from 'solid-js'
import { state, activeBusiness, online, showToast } from '../lib/store.js'
import { fetchLedger } from '../lib/ledger.js'
import { loadLedgerCache, saveLedgerCache } from '../lib/ledger-cache.js'
import { itemize, summarize, yearsWithEntries, entriesOfYear } from '../lib/summary.js'
import { dollars } from '../lib/money.js'
import { formatMoney, formatMiles } from '../lib/format.js'
import { formatAgo } from '../lib/sync-status.js'
import { saveBlob, safeFilename } from '../lib/download.js'
import ReceiptBundle from './ReceiptBundle.jsx'
import Icon from './Icon.jsx'
import SignInLink from './SignInLink.jsx'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const money = (cents) => formatMoney(dollars(cents))

//
// A year at a glance: what was spent by category (with where each usually
// lands on Schedule C), month by month, the mileage deduction, and what's worth
// a second look — and the same as a PDF to hand to someone, and the year's
// receipts as ZIP files.
//
// It's worked out from the Ledger's entries (summary.js), so like the Ledger it
// shows the saved copy while the fresh one loads, and works offline from it.
// Nothing here is advice on what to deduct: it adds up what was logged.
//
export default function Summary(props) {
  const [entries, setEntries] = createSignal([])
  const [source, setSource] = createSignal(null)
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal(null)
  const [year, setYear] = createSignal(null)
  const [making, setMaking] = createSignal(false)
  let run = 0

  async function load() {
    const business = activeBusiness()
    if (!business) return
    const mine = ++run
    setError(null)
    const cached = await loadLedgerCache(business.id)
    if (mine !== run) return
    if (cached && entries().length === 0) {
      setEntries(cached.entries)
      setSource({ fetchedAt: cached.fetchedAt, live: false })
    }
    if (!online() || !state.signedIn) return
    setLoading(true)
    try {
      const data = await fetchLedger(business)
      if (mine !== run) return
      setEntries(data)
      setSource({ fetchedAt: new Date().toISOString(), live: true })
      saveLedgerCache(business.id, data)
    } catch (err) {
      if (mine === run) setError(err.message)
    }
    if (mine === run) setLoading(false)
  }

  createEffect(() => {
    activeBusiness()
    state.signedIn
    online()
    untrack(load)
  })

  const years = createMemo(() => yearsWithEntries(entries()))
  // The newest year with entries, until one is picked — and if the picked one
  // vanishes (the business changed), back to that.
  const chosen = () => (years().includes(year()) ? year() : (years()[0] ?? null))
  const summary = createMemo(() => (chosen() ? summarize(entries(), chosen()) : null))
  const monthMax = createMemo(() =>
    Math.max(1, ...(summary()?.byMonth ?? []).map((m) => m.expenseCents + m.mileageCents)),
  )

  async function makePdf() {
    if (making()) return
    setMaking(true)
    try {
      const { buildSummaryPdf } = await import('../lib/summary-pdf.js')
      const bytes = await buildSummaryPdf({
        business: activeBusiness(),
        summary: summary(),
        items: itemize(entries(), chosen()),
      })
      saveBlob(
        new Blob([bytes], { type: 'application/pdf' }),
        `${safeFilename(activeBusiness().name)} ${chosen()} summary.pdf`,
      )
    } catch (err) {
      showToast(`Couldn’t make the PDF: ${err.message}`, 'error')
    }
    setMaking(false)
  }

  return (
    <main class="summary">
      <Show when={source() && !source().live}>
        <p class="ledger-stale" role="status">
          <Icon name={online() ? 'key' : 'wifi-off'} />
          <span>
            Worked out from the copy saved {formatAgo(source().fetchedAt)}.{' '}
            {online() ? <SignInLink>Sign in to refresh it.</SignInLink> : 'You’re offline.'}
          </span>
        </p>
      </Show>
      <Show when={loading() && entries().length === 0}>
        <p class="empty-hint">Adding it up…</p>
      </Show>
      <Show when={error()}>
        <div class="card">
          <p class="empty-hint">Couldn’t load your entries: {error()}</p>
          <button class="btn btn-secondary btn-block" type="button" onClick={load}>
            Try again
          </button>
        </div>
      </Show>
      <Show when={!loading() && !error() && entries().length === 0}>
        <p class="empty-hint">
          {source() || state.signedIn ? (
            'Nothing logged yet for this business.'
          ) : (
            <SignInLink>Sign in with Google to see your summary.</SignInLink>
          )}
        </p>
      </Show>

      <Show when={summary()}>
        <div class="summary-head">
          <label class="summary-year">
            <span class="visually-hidden">Year</span>
            <select value={chosen()} onChange={(e) => setYear(Number(e.currentTarget.value))}>
              <For each={years()}>{(y) => <option value={y}>{y}</option>}</For>
            </select>
          </label>
          <button type="button" class="btn btn-primary" disabled={making()} onClick={makePdf}>
            <Icon name="download" /> {making() ? 'Making…' : 'Download PDF'}
          </button>
        </div>

        <div class="summary-tiles">
          <div class="summary-tile">
            <span class="summary-tile-label">Expenses</span>
            <strong>{money(summary().expenseCents)}</strong>
            <span>{summary().expenseCount} entries</span>
          </div>
          <div class="summary-tile">
            <span class="summary-tile-label">Mileage</span>
            <strong>{money(summary().mileage.cents)}</strong>
            <span>
              {formatMiles(summary().mileage.miles)} · {summary().mileage.trips}{' '}
              {summary().mileage.trips === 1 ? 'trip' : 'trips'}
            </span>
          </div>
          <div class="summary-tile">
            <span class="summary-tile-label">Together</span>
            <strong>{money(summary().expenseCents + summary().mileage.cents)}</strong>
            <span>
              {summary().deductibleExpenseCents !== summary().expenseCents
                ? `${money(summary().deductibleExpenseCents + summary().mileage.cents)} after the meals limit`
                : 'as recorded'}
            </span>
          </div>
        </div>

        <Show
          when={
            summary().missingReceipts.count > 0 ||
            summary().excusedReceipts.count > 0 ||
            summary().vehicleOverlap
          }
        >
          <section class="card summary-card" aria-label="Worth a second look">
            <h2>Worth a second look</h2>
            <Show when={summary().missingReceipts.count > 0}>
              <p class="receipt-note">
                <Icon name="alert" />
                <span>
                  {summary().missingReceipts.count}{' '}
                  {summary().missingReceipts.count === 1 ? 'expense' : 'expenses'} (
                  {money(summary().missingReceipts.cents)}){' '}
                  {summary().missingReceipts.count === 1 ? 'has' : 'have'} no receipt, though the
                  IRS asks for one on lodging and on expenses of $75 or more.{' '}
                  <button type="button" class="text-btn" onClick={() => props.onOpenLedger?.()}>
                    Find them in the Ledger
                  </button>
                </span>
              </p>
            </Show>
            <Show when={summary().excusedReceipts.count > 0}>
              <p class="receipt-note">
                <Icon name="info" />
                <span>
                  {summary().excusedReceipts.count}{' '}
                  {summary().excusedReceipts.count === 1 ? 'expense' : 'expenses'} (
                  {money(summary().excusedReceipts.cents)}){' '}
                  {summary().excusedReceipts.count === 1 ? 'has' : 'have'} no receipt, with the
                  reason you gave kept on {summary().excusedReceipts.count === 1 ? 'it' : 'each'}.
                  The PDF report lists them for your accountant.
                </span>
              </p>
            </Show>
            <Show when={summary().vehicleOverlap}>
              <p class="receipt-note">
                <Icon name="info" />
                <span>
                  You have mileage trips and {money(summary().vehicleOverlap.cents)} logged as
                  Vehicle &amp; gas. The standard mileage rate is in place of the actual cost of
                  running the car (gas, repairs, insurance) — parking and tolls are the exception.
                  Worth confirming which method applies.
                </span>
              </p>
            </Show>
          </section>
        </Show>

        <section class="card summary-card" aria-labelledby="cat-title">
          <h2 id="cat-title">By category</h2>
          <table class="summary-table">
            <thead>
              <tr>
                <th scope="col">Category</th>
                <th scope="col" class="num">
                  Spent
                </th>
                <th scope="col" class="num hide-narrow">
                  Deductible
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={summary().byCategory}>
                {(row) => (
                  <tr>
                    <th scope="row">
                      {row.category}
                      <span class="summary-sub">
                        {row.count} {row.count === 1 ? 'entry' : 'entries'}
                        {row.line ? ` · Sched. C line ${row.line}` : ''}
                      </span>
                    </th>
                    <td class="num">{money(row.cents)}</td>
                    <td class="num hide-narrow">{money(row.deductibleCents)}</td>
                  </tr>
                )}
              </For>
              <Show when={summary().byCategory.length === 0}>
                <tr>
                  <td colspan="3" class="summary-empty">
                    No expenses this year.
                  </td>
                </tr>
              </Show>
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <td class="num">{money(summary().expenseCents)}</td>
                <td class="num hide-narrow">{money(summary().deductibleExpenseCents)}</td>
              </tr>
            </tfoot>
          </table>
          <p class="hint">
            The Schedule C lines are where each category usually goes — a pointer for your tax
            professional, not a filing position. Meals count at half.
          </p>
        </section>

        <section class="card summary-card" aria-labelledby="month-title">
          <h2 id="month-title">By month</h2>
          <ol class="summary-months">
            <For each={summary().byMonth}>
              {(m) => (
                <li class="summary-month" classList={{ 'is-empty': m.count === 0 }}>
                  <span class="summary-month-name">{MONTHS[m.month - 1]}</span>
                  <span class="summary-bar" aria-hidden="true">
                    <span
                      class="summary-bar-fill"
                      style={{
                        width: `${((m.expenseCents + m.mileageCents) / monthMax()) * 100}%`,
                      }}
                    />
                  </span>
                  <span class="summary-month-total">
                    {m.count === 0 ? '—' : money(m.expenseCents + m.mileageCents)}
                  </span>
                </li>
              )}
            </For>
          </ol>
        </section>

        <ReceiptBundle
          business={activeBusiness()}
          year={chosen()}
          entries={entriesOfYear(entries(), chosen())}
        />

        <p class="hint summary-disclaimer">
          Bizlog is a record-keeping tool, not tax advice. These are the entries as logged, grouped
          by category — not a determination of what’s deductible.
        </p>
      </Show>
    </main>
  )
}
