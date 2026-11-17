import { createSignal, createMemo, createEffect, For, Show, untrack } from 'solid-js'
import { state, activeBusiness, online, showToast } from '../lib/store.js'
import { fetchLedger } from '../lib/ledger.js'
import {
  loadLedgerCache,
  loadVehicleCache,
  saveLedgerCache,
  saveVehicleCache,
} from '../lib/ledger-cache.js'
import { fetchVehicleRecords } from '../lib/vehicle-store.js'
import { suggestRecord } from '../lib/vehicle-records.js'
import { itemize, summarize, yearsWithEntries, entriesOfYear } from '../lib/summary.js'
import { dollars } from '../lib/money.js'
import { formatMoney, formatMiles } from '../lib/format.js'
import { formatAgo } from '../lib/sync-status.js'
import { saveBlob, safeFilename } from '../lib/download.js'
import ReceiptBundle from './ReceiptBundle.jsx'
import VehicleForm from './VehicleForm.jsx'
import Icon from './Icon.jsx'
import { RULES, usd } from '../lib/rules.js'
import { isEnabled } from '../lib/modules.js'
import { incomeLine } from '../lib/income.js'
import SignInLink from './SignInLink.jsx'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const money = (cents) => formatMoney(dollars(cents))

// Schedule C, Part IV for one vehicle, line by line: what's known, and a dash
// where it still has to be added. `vehicle.partIV` is null until a record exists.
function PartIVLines(props) {
  const p = () => props.vehicle.partIV
  const yesNo = (v) => v || '—'
  const miles = (v) => (v === null || v === undefined ? '—' : formatMiles(v))
  const rows = () => [
    ['43', 'Placed in service for business', p()?.placedInService || '—'],
    ['44a', 'Business miles', `${formatMiles(props.vehicle.miles)} (from your trips)`],
    ['44b', 'Commuting miles', miles(p()?.commutingMiles)],
    ['44c', 'Other miles', miles(p()?.otherMiles)],
    ['45', 'Available for personal use off-duty', yesNo(p()?.availableOffDuty)],
    ['46', 'Another vehicle available', yesNo(p()?.otherVehicle)],
    ['47a', 'Evidence to support the deduction', yesNo(p()?.hasEvidence)],
    ['47b', 'Evidence is written', yesNo(p()?.evidenceWritten)],
  ]
  return (
    <For each={rows()}>
      {([line, label, value]) => (
        <div class="part-iv-row">
          <dt>
            <span class="part-iv-line">{line}</span> {label}
          </dt>
          <dd classList={{ 'is-missing': value === '—' }}>{value}</dd>
        </div>
      )}
    </For>
  )
}

// What's missing, in words: "3 meals with no kind or associate noted, 1 trip with no dates".
function gapSummary(gaps) {
  const parts = []
  if (gaps['meal-type']) parts.push(`${gaps['meal-type']} with no kind of meal chosen`)
  if (gaps.associates) parts.push(`${gaps.associates} with no business associate noted`)
  if (gaps.destination) parts.push(`${gaps.destination} with no trip destination`)
  if (gaps['gift-recipient']) parts.push(`${gaps['gift-recipient']} with no gift recipient`)
  if (gaps['vehicle-info']) parts.push(`${gaps['vehicle-info']} with vehicle details to finish`)
  if (gaps['travel-dates']) parts.push(`${gaps['travel-dates']} with no trip dates`)
  return parts.join(', ')
}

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
  // The Schedule C, Part IV records (see vehicle-records.js), and the one being
  // added or changed: { vehicle, record } while its form is open.
  const [vehicleRecords, setVehicleRecords] = createSignal([])
  const [editingVehicle, setEditingVehicle] = createSignal(null)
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
    const cachedVehicles = await loadVehicleCache(business.id)
    if (mine !== run) return
    if (cachedVehicles && vehicleRecords().length === 0) setVehicleRecords(cachedVehicles)
    if (!online() || !state.signedIn) return
    setLoading(true)
    try {
      const data = await fetchLedger(business)
      if (mine !== run) return
      setEntries(data)
      setSource({ fetchedAt: new Date().toISOString(), live: true })
      saveLedgerCache(business.id, data)
      await refreshVehicles(business, mine)
    } catch (err) {
      if (mine === run) setError(err.message)
    }
    if (mine === run) setLoading(false)
  }

  // The vehicle records are read after the Ledger, and a failure to read them
  // (a Sheet shared view-only can't get the tab made, say) leaves the rest of
  // the summary as it was, with the records last seen.
  async function refreshVehicles(business, mine = run) {
    try {
      const records = await fetchVehicleRecords(business)
      if (mine !== run) return
      setVehicleRecords(records)
      saveVehicleCache(business.id, records)
    } catch (err) {
      console.warn('Could not read the vehicle records', err)
    }
  }

  createEffect(() => {
    activeBusiness()
    state.signedIn
    online()
    untrack(load)
  })

  // What to show: a part the business tracks, or one that has entries anyway
  // (turning a module off hides nothing that was logged).
  const show = () => ({
    expenses: isEnabled(activeBusiness(), 'expenses') || (summary()?.expenseCount ?? 0) > 0,
    mileage: isEnabled(activeBusiness(), 'mileage') || (summary()?.mileage.trips ?? 0) > 0,
    income: isEnabled(activeBusiness(), 'income') || (summary()?.income.count ?? 0) > 0,
  })
  // The headline figures: whatever parts the business tracks (or has entries for).
  // With income and something to take from it, a profit figure; with only
  // spending and driving, the two together.
  const tiles = () => {
    const x = summary()
    const list = []
    if (show().income) {
      list.push({
        label: 'Income',
        value: money(x.income.grossIncomeCents),
        note: `${x.income.count} ${x.income.count === 1 ? 'entry' : 'entries'}`,
      })
    }
    if (show().expenses) {
      list.push({
        label: 'Expenses',
        value: money(x.expenseCents),
        note: `${x.expenseCount} entries`,
      })
    }
    if (show().mileage) {
      list.push({
        label: 'Mileage',
        value: money(x.mileage.cents),
        note: `${formatMiles(x.mileage.miles)} · ${x.mileage.trips} ${x.mileage.trips === 1 ? 'trip' : 'trips'}`,
      })
    }
    if (show().income && (show().expenses || show().mileage)) {
      list.push({
        label: x.profitCents < 0 ? 'Loss' : 'Profit',
        value: money(Math.abs(x.profitCents)),
        note: 'income less deductible expenses and mileage',
      })
    } else if (show().expenses && show().mileage) {
      list.push({
        label: 'Together',
        value: money(x.expenseCents + x.mileage.cents),
        note:
          x.deductibleExpenseCents !== x.expenseCents
            ? `${money(x.deductibleExpenseCents + x.mileage.cents)} after the meals limit`
            : 'as recorded',
      })
    }
    return list
  }
  const reportablePayees = () => summary()?.contractors.payees.filter((p) => p.reportable) ?? []
  const years = createMemo(() => yearsWithEntries(entries()))
  // The newest year with entries, until one is picked — and if the picked one
  // vanishes (the business changed), back to that.
  const chosen = () => (years().includes(year()) ? year() : (years()[0] ?? null))
  const summary = createMemo(() =>
    chosen() ? summarize(entries(), chosen(), vehicleRecords()) : null,
  )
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
        show: show(),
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

        <div class="summary-tiles" style={{ '--tiles': tiles().length }}>
          <For each={tiles()}>
            {(tile) => (
              <div class="summary-tile">
                <span class="summary-tile-label">{tile.label}</span>
                <strong>{tile.value}</strong>
                <span>{tile.note}</span>
              </div>
            )}
          </For>
        </div>

        <Show
          when={
            summary().missingReceipts.count > 0 ||
            summary().excusedReceipts.count > 0 ||
            summary().vehicleOverlap ||
            summary().gaps.total > 0 ||
            reportablePayees().length > 0 ||
            summary().bigPurchases.length > 0 ||
            summary().gifts.over.length > 0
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
                  IRS asks for one on lodging and on expenses of{' '}
                  {usd(RULES.receiptThresholdCents.value)} or more.{' '}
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
            <Show when={summary().gaps.total > 0}>
              <p class="receipt-note">
                <Icon name="alert" />
                <span>
                  {summary().gaps.total}{' '}
                  {summary().gaps.total === 1 ? 'expense is' : 'expenses are'} missing something the
                  IRS asks about — {gapSummary(summary().gaps)}. Add it by opening the entry.{' '}
                  <button type="button" class="text-btn" onClick={() => props.onOpenLedger?.()}>
                    Open the Ledger
                  </button>
                </span>
              </p>
            </Show>
            <Show when={reportablePayees().length > 0}>
              <p class="receipt-note">
                <Icon name="info" />
                <span>
                  You paid{' '}
                  {reportablePayees()
                    .map((p) => `${p.payee || 'someone'} (${money(p.cents)})`)
                    .join(', ')}{' '}
                  in contract labor in {chosen()}. Paying one contractor{' '}
                  {money(summary().contractors.thresholdCents)} or more in a year generally means
                  filing a Form 1099-NEC with the IRS, due January 31, and it helps to have their
                  Form W-9. Payments to corporations are generally exempt.{' '}
                  <a
                    href="https://www.irs.gov/businesses/small-businesses-self-employed/am-i-required-to-file-a-form-1099-or-other-information-return"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Learn more
                  </a>
                </span>
              </p>
            </Show>
            <Show when={summary().bigPurchases.length > 0}>
              <p class="receipt-note">
                <Icon name="info" />
                <span>
                  {summary().bigPurchases.length}{' '}
                  {summary().bigPurchases.length === 1
                    ? 'equipment purchase is'
                    : 'equipment purchases are'}{' '}
                  over {usd(RULES.deMinimisSafeHarborCents.value)} (
                  {money(summary().bigPurchases.reduce((n, p) => n + p.cents, 0))}). Larger
                  purchases are often depreciated over several years, or expensed in the first year
                  under Section 179, rather than deducted outright. Worth asking your tax preparer
                  which applies.
                </span>
              </p>
            </Show>
            <Show when={summary().gifts.over.length > 0}>
              <p class="receipt-note">
                <Icon name="info" />
                <span>
                  Only {usd(RULES.giftLimitCents.value)} per person per year is deductible for
                  business gifts, and you gave{' '}
                  {summary()
                    .gifts.over.map((g) => `${g.recipient} (${money(g.cents)})`)
                    .join(', ')}{' '}
                  more than that. The Deductible column below counts the first{' '}
                  {usd(RULES.giftLimitCents.value)} each.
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

        <Show when={show().income}>
          <section class="card summary-card" aria-labelledby="income-title">
            <h2 id="income-title">Income</h2>
            <table class="summary-table">
              <thead>
                <tr>
                  <th scope="col">Kind</th>
                  <th scope="col" class="num">
                    Received
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={summary().income.byKind}>
                  {(row) => (
                    <tr>
                      <th scope="row">
                        {row.kind}
                        <span class="summary-sub">
                          {row.count} {row.count === 1 ? 'entry' : 'entries'}
                          {incomeLine(row.kind) ? ` · Sched. C line ${incomeLine(row.kind)}` : ''}
                        </span>
                      </th>
                      <td class="num">{money(row.cents)}</td>
                    </tr>
                  )}
                </For>
                <Show when={summary().income.byKind.length === 0}>
                  <tr>
                    <td colspan="2" class="summary-empty">
                      No income logged this year.
                    </td>
                  </tr>
                </Show>
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Gross income</th>
                  <td class="num">{money(summary().income.grossIncomeCents)}</td>
                </tr>
              </tfoot>
            </table>
            <p class="hint">
              Sales and tips are gross receipts (line 1), less any refunds you gave (line 2), plus
              other business income (line 6). No cost of goods sold is taken off.
            </p>
            <Show when={summary().income.byPayer.length > 0}>
              <h3 class="summary-subhead">Who paid you</h3>
              <ul class="summary-list">
                <For each={summary().income.byPayer.slice(0, 8)}>
                  {(p) => (
                    <li>
                      <strong>{p.payer || 'Unnamed'}</strong> — {money(p.cents)}
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <Show when={summary().income.byForm.length > 0}>
              <h3 class="summary-subhead">What you expect on Forms 1099</h3>
              <ul class="summary-list">
                <For each={summary().income.byForm}>
                  {(f) => (
                    <li>
                      <strong>{f.form}</strong> — {money(f.cents)} logged as expected on it
                    </li>
                  )}
                </For>
              </ul>
              <p class="hint">
                When the forms arrive in January, compare each with what you logged. If the Forms
                1099-NEC you receive total more than the gross receipts you report, the IRS asks you
                to attach a statement explaining the difference.
              </p>
            </Show>
          </section>
        </Show>

        <Show when={show().expenses}>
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
        </Show>

        <Show when={summary().meals.count > 0}>
          <section class="card summary-card" aria-labelledby="meals-title">
            <h2 id="meals-title">Meals</h2>
            <p>
              {summary().meals.count} {summary().meals.count === 1 ? 'meal' : 'meals'},{' '}
              {money(summary().meals.cents)} spent —{' '}
              <strong>{money(summary().meals.deductibleCents)}</strong> after the 50% limit.{' '}
              {summary().meals.withAssociate} with a business associate, {summary().meals.onTravel}{' '}
              while away from home overnight.
            </p>
            <p class="hint">
              Only those two kinds of meal count. A meal you ate alone near home doesn’t, however
              long the day; neither does entertainment (tickets, golf, a night out). Tax and tip are
              part of the meal.
            </p>
          </section>
        </Show>

        <Show when={summary().vehicles.length > 0}>
          <section class="card summary-card" aria-labelledby="car-title">
            <h2 id="car-title">Your vehicle</h2>
            <p class="hint">
              If you claim the standard mileage rate, Schedule C (Part IV) asks about your vehicle
              every year: when it began business use, how many of the year’s miles were business,
              commuting and other, and a few yes-or-no questions. The business miles come from your
              trips; the rest you add here. A drive between home and a regular workplace is
              commuting and doesn’t count. Keep the records for at least three years after you file.
            </p>
            <For each={summary().vehicles}>
              {(v) => (
                <div class="vehicle-block">
                  <h3>{v.vehicle || 'Your vehicle'}</h3>
                  <p class="summary-sub vehicle-sub">
                    {v.trips > 0
                      ? `${formatMiles(v.miles)} of business driving over ${v.trips} ${v.trips === 1 ? 'trip' : 'trips'}`
                      : 'No trips logged this year'}
                    <Show when={v.odometer}>
                      {' · '}trip odometer readings run {v.odometer.first.toLocaleString()} to{' '}
                      {v.odometer.last.toLocaleString()}
                    </Show>
                  </p>
                  <dl class="part-iv">
                    <PartIVLines vehicle={v} />
                  </dl>
                  <Show when={v.partIV?.problems.length > 0}>
                    <p class="field-error" role="alert">
                      {v.partIV.problems[0]}
                    </p>
                  </Show>
                  <button
                    type="button"
                    class="btn btn-secondary"
                    onClick={() => setEditingVehicle({ vehicle: v })}
                  >
                    {v.record ? 'Edit these details' : `Add the ${chosen()} details`}
                  </button>
                </div>
              )}
            </For>
          </section>
        </Show>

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
                    <Show when={m.incomeCents !== 0}>
                      <span class="summary-sub"> {money(m.incomeCents)} in</span>
                    </Show>
                  </span>
                </li>
              )}
            </For>
          </ol>
        </section>

        <details class="card summary-card more-details">
          <summary>What else the IRS expects of a business owner</summary>
          <ul class="summary-list">
            <li>
              <strong>Report all your income.</strong> Bizlog tracks what you spend. Income counts
              even when the work is part-time, paid in cash, or comes with no Form 1099.{' '}
              <a
                href="https://www.irs.gov/businesses/small-businesses-self-employed/manage-taxes-for-your-gig-work"
                target="_blank"
                rel="noopener noreferrer"
              >
                Learn more
              </a>
            </li>
            <li>
              <strong>Self-employment tax.</strong> If you net{' '}
              {usd(RULES.selfEmploymentTaxThresholdCents.value)} or more from self-employment, you
              generally owe self-employment tax (Social Security and Medicare) as well as income
              tax.
            </li>
            <li>
              <strong>Estimated tax.</strong> Nothing is withheld from self-employment income, so
              payments are generally due four times a year — April 15, June 15, September 15 and
              January 15 — if you expect to owe {usd(RULES.estimatedTaxThresholdCents.value)} or
              more. A date that lands on a weekend or holiday moves to the next business day.{' '}
              <a
                href="https://www.irs.gov/faqs/estimated-tax"
                target="_blank"
                rel="noopener noreferrer"
              >
                Learn more
              </a>
            </li>
            <li>
              <strong>Keep your records.</strong> Generally at least three years after you file the
              return that uses them, and longer in some cases.{' '}
              <a
                href="https://www.irs.gov/businesses/small-businesses-self-employed/how-long-should-i-keep-records"
                target="_blank"
                rel="noopener noreferrer"
              >
                Learn more
              </a>
            </li>
            <li>
              <strong>Keep business and personal money apart.</strong> A card or account used only
              for the business makes every record above easier to back up.
            </li>
          </ul>
        </details>

        <Show when={show().expenses}>
          <ReceiptBundle
            business={activeBusiness()}
            year={chosen()}
            entries={entriesOfYear(entries(), chosen())}
          />
        </Show>

        <Show when={editingVehicle()}>
          <VehicleForm
            business={activeBusiness()}
            year={chosen()}
            record={editingVehicle().vehicle.record}
            suggestion={suggestRecord(vehicleRecords(), chosen(), editingVehicle().vehicle.vehicle)}
            trips={editingVehicle().vehicle}
            onClose={() => setEditingVehicle(null)}
            onSaved={async () => {
              setEditingVehicle(null)
              await refreshVehicles(activeBusiness())
            }}
            onDeleted={async () => {
              setEditingVehicle(null)
              await refreshVehicles(activeBusiness())
            }}
          />
        </Show>

        <p class="hint summary-disclaimer">
          Bizlog is a record-keeping tool, not tax advice. These are the entries as logged, grouped
          by category — not a determination of what’s deductible.
        </p>
      </Show>
    </main>
  )
}
