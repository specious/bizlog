import { createSignal, createMemo, createEffect, onCleanup, For, Show, untrack } from 'solid-js'
import {
  state,
  session,
  activeBusiness,
  storageHealth,
  online,
  showToast,
  signInProblem,
} from '../lib/store.js'
import { signIn } from '../lib/google-auth.js'
import {
  fetchLedger,
  fetchEvidenceLinks,
  loadLedgerEntry,
  withAttachmentKinds,
} from '../lib/ledger.js'
import { loadLedgerCache, saveLedgerCache } from '../lib/ledger-cache.js'
import { listPendingEdits } from '../lib/pending-edits.js'
import { listEntries } from '../lib/outbox.js'
import { shortId } from '../lib/id.js'
import { compact } from '../lib/media.js'
import EntryCard from './EntryCard.jsx'
import { overlayPending, pendingLabel } from '../lib/pending-overlay.js'
import { missingReceipt } from '../lib/receipts.js'
import { monthKey, groupByMonth } from '../lib/group.js'
import { formatMoney, formatEntryDetail, formatFigure, formatMiles } from '../lib/format.js'
import { missingLabel } from '../lib/completeness.js'
import { addedLabel } from '../lib/lateness.js'
import { tripCents } from '../lib/money.js'
import { formatAgo } from '../lib/sync-status.js'
import TypeFilter from './TypeFilter.jsx'
import { visibleTypes } from '../lib/modules.js'
import { formFor } from './entry-forms.js'
import { iconClassOf, iconOf, titleOf } from '../lib/entry-types.js'
import PendingChange from './PendingChange.jsx'
import StorageNotice from './StorageNotice.jsx'
import Icon from './Icon.jsx'
import SignInLink from './SignInLink.jsx'
import { SignInHint, SignInSetupCard } from './SignInNotices.jsx'

// How many rows are drawn at first, and how many more each time the end of
// the list scrolls into view. The list is only ever as long as the person has
// scrolled, so a business with years of history opens as fast as one with a
// month of it.
const PAGE_SIZE = 50

//
// Everything logged for the active business, as the Sheet has it — newest
// first, by month, with each month's total.
//
// It's read in one request per tab (see fetchLedger) and kept on this device
// (ledger-cache.js): the copy saved last time is shown straight away while the
// fresh one loads, and it's what's shown when there's no connection, with a
// line saying how old it is. An entry is read again from the Sheet, in full,
// when it's opened — the list never has to be trusted for what's about to be
// edited. Changes made while the Sheet couldn't be reached are laid over the
// list (see pending-overlay.js) so it shows what the person last made it.
//
export default function Ledger(props) {
  const [entries, setEntries] = createSignal([])
  const [pending, setPending] = createSignal([])
  // { fetchedAt, live } — whether what's shown was just read, or is the saved copy.
  const [source, setSource] = createSignal(null)
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal(null)
  const [search, setSearch] = createSignal('')
  const [typeFilter, setTypeFilter] = createSignal('all')
  const [needsReceiptOnly, setNeedsReceiptOnly] = createSignal(false)
  const [needsDetailsOnly, setNeedsDetailsOnly] = createSignal(false)
  const [expanded, setExpanded] = createSignal(new Set())
  const [limit, setLimit] = createSignal(PAGE_SIZE)
  // The entry whose form is open, as the form wants it (see openEntry); the one
  // being read from the Sheet to open (so a second tap can't start a second
  // read); and the waiting change whose sheet is open.
  const [editingEntry, setEditingEntry] = createSignal(null)
  const [opening, setOpening] = createSignal(null)
  const [pendingView, setPendingView] = createSignal(null)
  let loadRun = 0

  const reachable = () => online() && state.signedIn

  async function refreshPending() {
    const business = activeBusiness()
    setPending(business ? await listPendingEdits(business.id) : [])
  }

  async function load() {
    const business = activeBusiness()
    if (!business) return
    const run = ++loadRun
    setError(null)
    refreshPending()

    // The saved copy first, so there's something to look at while the fresh one
    // loads — and when there's nothing to load it from.
    const cached = await loadLedgerCache(business.id)
    if (run !== loadRun) return
    if (cached && entries().length === 0) {
      setEntries(cached.entries)
      setSource({ fetchedAt: cached.fetchedAt, live: false })
      openNewest(cached.entries)
    }
    if (!reachable()) return

    setLoading(true)
    try {
      const [read, links] = await Promise.all([
        fetchLedger(business),
        // Only for saying how many files an entry has; without it they say
        // "Attachments", and the list itself is unaffected.
        fetchEvidenceLinks(business).catch(() => null),
      ])
      if (run !== loadRun) return
      const data = links ? withAttachmentKinds(read, links) : read
      setEntries(data)
      setSource({ fetchedAt: new Date().toISOString(), live: true })
      openNewest(data)
      saveLedgerCache(business.id, data)
    } catch (err) {
      if (run === loadRun) setError(err.message)
    }
    if (run === loadRun) setLoading(false)
  }

  const openNewest = (list) => {
    const firstKey = list[0] && monthKey(list[0].fields.date)
    if (firstKey && expanded().size === 0) setExpanded(new Set([firstKey]))
  }

  // The pictures this device still holds for entries it logged, by Entry ID. The
  // Sheet knows only that there's a file; a phone's card can show which.
  const [localFiles, setLocalFiles] = createSignal(new Map())
  createEffect(() => {
    const business = activeBusiness()
    if (!business || !compact()) return
    listEntries()
      .then((items) =>
        setLocalFiles(
          new Map(
            items
              .filter((i) => i.businessId === business.id && i.attachments?.length)
              .map((i) => [shortId(i.id), i.attachments]),
          ),
        ),
      )
      // Without them the cards show a tile for the kind of entry, as they would
      // for one logged on another device.
      .catch(() => {})
  })

  // Reacts to sign-in and to going back online rather than guessing with a
  // timer: this fires once on mount, and again the moment either changes.
  createEffect(() => {
    activeBusiness()
    state.signedIn
    online()
    untrack(load)
  })
  onCleanup(() => loadRun++)

  // A sync pass reports progress often, and each report would otherwise cost a
  // full re-read of the Ledger. Only the waiting changes are looked at again —
  // and the Ledger is re-read when one of them has been sent, since the Sheet
  // is now different.
  createEffect(() => {
    props.refreshTick
    untrack(async () => {
      const before = pending().length
      await refreshPending()
      if (pending().length < before && reachable()) load()
    })
  })

  // Google's raw error is no help when the cause is already named above.
  const driveProblem = () => storageHealth()[activeBusiness()?.id]?.diagnosis.status === 'problem'

  // The entries as the person last left them: waiting changes laid over what
  // the Sheet has.
  const shown = createMemo(() => overlayPending(entries(), pending()))

  function matchesSearch(e, q) {
    if (!q) return true
    const f = e.fields
    const haystack = {
      expense: `${f.vendor} ${f.category} ${f.description} ${f.notes} ${f.noReceiptReason ?? ''} ${f.businessAssociates ?? ''} ${f.travelDestination ?? ''}`,
      mileage: `${f.from} ${f.to} ${f.purpose} ${f.notes} ${f.vehicle ?? ''}`,
      income: `${f.payer} ${f.kind} ${f.receivedVia} ${f.form} ${f.description} ${f.notes}`,
    }[e.type]
    return haystack.toLowerCase().includes(q)
  }

  const doomed = (e) => e.pending?.op === 'delete'
  const needsReceipt = (e) => !doomed(e) && missingReceipt(e) !== null
  // Saved before its amount, name or miles were filled in (see completeness.js).
  const needsDetails = (e) => !doomed(e) && missingLabel(e) !== null
  const flagged = (e) =>
    (!needsReceiptOnly() || needsReceipt(e)) && (!needsDetailsOnly() || needsDetails(e))
  const filtering = () => search().trim() !== '' || needsReceiptOnly() || needsDetailsOnly()

  const filtered = createMemo(() => {
    const q = search().trim().toLowerCase()
    return shown().filter(
      (e) =>
        (typeFilter() === 'all' || e.type === typeFilter()) && matchesSearch(e, q) && flagged(e),
    )
  })

  // How many each toggle would show, ignoring the other toggles but not the
  // search — the numbers answer "what would I get if I tapped this".
  const typeCounts = createMemo(() => {
    const q = search().trim().toLowerCase()
    const matching = shown().filter((e) => matchesSearch(e, q) && flagged(e))
    return {
      all: matching.length,
      expense: matching.filter((e) => e.type === 'expense').length,
      mileage: matching.filter((e) => e.type === 'mileage').length,
      income: matching.filter((e) => e.type === 'income').length,
    }
  })

  const receiptCount = createMemo(() => shown().filter(needsReceipt).length)
  const detailsCount = createMemo(() => shown().filter(needsDetails).length)

  // Months, with totals over everything in them; then only as many rows as
  // have been scrolled to. A collapsed month costs a row (its header); an open
  // one its entries. A change of search or filter starts from the top again.
  const groups = createMemo(() => groupByMonth(filtered(), doomed))
  createEffect(() => {
    search()
    typeFilter()
    needsReceiptOnly()
    needsDetailsOnly()
    setLimit(PAGE_SIZE)
  })

  const isOpen = (key) => filtering() || expanded().has(key)

  const page = createMemo(() => {
    let budget = limit()
    const out = []
    for (const group of groups()) {
      if (budget <= 0) return { groups: out, more: true }
      budget--
      const open = isOpen(group.key)
      const rows = open ? group.entries.slice(0, budget) : []
      budget -= rows.length
      out.push({ group, rows, truncated: open && rows.length < group.entries.length })
      if (open && rows.length < group.entries.length) return { groups: out, more: true }
    }
    return { groups: out, more: false }
  })

  // The end of the list coming into view loads the next page. Where the browser
  // can't say (no IntersectionObserver) a button does the same.
  const canObserve = typeof IntersectionObserver !== 'undefined'
  let observer
  let endEl
  const watchEnd = (el) => {
    if (!canObserve) return
    endEl = el
    observer?.disconnect()
    observer = new IntersectionObserver(
      (hits) => {
        if (hits.some((h) => h.isIntersecting)) setLimit((n) => n + PAGE_SIZE)
      },
      { rootMargin: '600px 0px' },
    )
    observer.observe(el)
  }
  onCleanup(() => observer?.disconnect())
  // A page that doesn't push the end out of view (a tall screen, short rows)
  // would never be reported as newly visible, so look again after each one.
  createEffect(() => {
    page()
    if (endEl && observer) {
      observer.unobserve(endEl)
      observer.observe(endEl)
    }
  })

  function toggleMonth(key) {
    const next = new Set(expanded())
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setExpanded(next)
  }

  //
  // Opening a row. When the Sheet can be reached the entry is read from it
  // fresh — values and the receipt's link — which is also what notices a row
  // that has gone or moved. Otherwise the form opens from what the list has
  // (`offline`), and its changes wait to be sent. A change already waiting for
  // the entry also goes that way, so a second edit folds into the first.
  //
  async function openEntry(entry) {
    if (opening()) return
    if (entry.pending && entry.pending.status !== 'pending') {
      return setPendingView(entry.pending)
    }
    if (doomed(entry)) return setPendingView(entry.pending)

    if (reachable() && !entry.pending) {
      setOpening(entry)
      try {
        const fresh = await loadLedgerEntry(activeBusiness(), entry)
        if (!fresh) {
          showToast('That entry is no longer in your Sheet — the list has been refreshed.', 'error')
          return load()
        }
        return setEditingEntry(fresh)
      } catch (err) {
        return showToast(`Couldn’t open it: ${err.message}`, 'error')
      } finally {
        setOpening(null)
      }
    }
    if (!entry.id) {
      return showToast(
        'This entry was logged before entries had IDs, so it can only be changed while you’re online.',
        'error',
      )
    }
    // Plain fields, not the row as shown: a waiting change is what the form
    // is meant to start from, and the form folds the next one into it.
    setEditingEntry({ ...entry, offline: true })
  }

  function handleClosedEdit() {
    setEditingEntry(null)
  }

  async function handleSavedEdit(result) {
    setEditingEntry(null)
    await refreshPending()
    if (result?.queued) props.onQueued?.()
    else await load()
  }

  async function handleDeleted(result) {
    setEditingEntry(null)
    await refreshPending()
    if (result?.queued) props.onQueued?.()
    else await load()
  }

  // A lone file is linked directly and a folder means several (see
  // withAttachmentKinds); where that isn't known, no number is claimed.
  const attachmentLabel = (e) =>
    e.attachmentKind === 'file'
      ? '1 attachment'
      : e.attachmentKind === 'folder'
        ? 'Multiple attachments'
        : 'Attachments'

  const title = (e) => titleOf(e)

  // What a row or a card points out about an entry, in the order it matters.
  const flagsOf = (entry) => {
    const stuck = entry.pending?.status === 'conflict' || entry.pending?.status === 'error'
    return [
      entry.pending && {
        tone: stuck ? 'error' : 'wait',
        icon: stuck ? 'alert' : 'clock',
        text: pendingLabel(entry.pending),
      },
      needsDetails(entry) && { tone: 'warn', icon: 'alert', text: missingLabel(entry) },
      needsReceipt(entry) && { tone: 'warn', icon: 'alert', text: 'Needs receipt' },
    ].filter(Boolean)
  }

  const entryCard = (entry) => {
    // A file taken off in the Sheet since isn't shown from memory.
    const files = () => (entry.hasEvidence ? (localFiles().get(entry.id) ?? []) : [])
    return (
      <EntryCard
        entry={entry}
        files={files()}
        attached={entry.hasEvidence}
        doomed={doomed(entry)}
        busy={opening() === entry}
        disabled={opening() !== null && opening() !== entry}
        onOpen={() => openEntry(entry)}
        label={[
          `Open ${title(entry)}`,
          formatFigure(entry),
          formatEntryDetail(entry),
          entry.hasEvidence && attachmentLabel(entry),
          ...flagsOf(entry).map((f) => f.text),
        ]
          .filter(Boolean)
          .join(', ')}
        extraMeta={addedLabel(entry)}
        flags={flagsOf(entry)}
      />
    )
  }

  return (
    <main class="ledger">
      <Show when={!state.signedIn && signInProblem()}>
        <SignInSetupCard />
      </Show>
      <Show when={!state.signedIn && !signInProblem()}>
        <div class="card auth-card">
          <Show when={session().state === 'expired'}>
            <p class="account-status">
              <span class="status-dot status-dot-off" aria-hidden="true" />
              Google session expired
            </p>
          </Show>
          <p>
            {session().state === 'expired'
              ? 'Your sign-in timed out. Sign in again to refresh and edit everything you’ve logged.'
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
          <SignInHint />
        </div>
      </Show>

      <Show when={entries().length > 0 || state.signedIn}>
        <div class="ledger-toolbar">
          <input
            type="text"
            class="ledger-search"
            placeholder="Search vendor, purpose, notes…"
            value={search()}
            onInput={(e) => setSearch(e.target.value)}
            aria-label="Search entries"
          />
          <TypeFilter
            value={typeFilter()}
            onChange={setTypeFilter}
            counts={typeCounts()}
            types={visibleTypes(
              activeBusiness(),
              shown().map((e) => e.type),
            )}
          />
          <div class="filter-row">
            <button
              type="button"
              class="flag-toggle"
              classList={{ 'is-active': needsReceiptOnly() }}
              aria-pressed={needsReceiptOnly()}
              disabled={receiptCount() === 0 && !needsReceiptOnly()}
              onClick={() => setNeedsReceiptOnly(!needsReceiptOnly())}
              title="Expenses the IRS expects a receipt for, that don't have one"
            >
              <Icon name="alert" /> Needs receipt <span class="seg-count">{receiptCount()}</span>
            </button>
            {/* Only there when there's something to finish. */}
            <Show when={detailsCount() > 0 || needsDetailsOnly()}>
              <button
                type="button"
                class="flag-toggle"
                classList={{ 'is-active': needsDetailsOnly() }}
                aria-pressed={needsDetailsOnly()}
                onClick={() => setNeedsDetailsOnly(!needsDetailsOnly())}
                title="Entries saved before their amount, name or miles were filled in"
              >
                <Icon name="edit" /> Needs details <span class="seg-count">{detailsCount()}</span>
              </button>
            </Show>
            <button type="button" class="flag-toggle" onClick={() => props.onOpenSummary?.()}>
              <Icon name="summary" /> Year summary
            </button>
          </div>
        </div>

        <Show when={activeBusiness()}>
          <StorageNotice businessId={activeBusiness().id} />
        </Show>

        <Show when={source() && !source().live}>
          <p class="ledger-stale" role="status">
            <Icon name={online() ? 'key' : 'wifi-off'} />
            <span>
              Showing the copy saved {formatAgo(source().fetchedAt)}.{' '}
              {online() ? (
                <SignInLink>Sign in to refresh it.</SignInLink>
              ) : (
                'You’re offline — changes you make are sent when you’re back.'
              )}
            </span>
          </p>
        </Show>

        <Show when={loading() && entries().length === 0}>
          <p class="empty-hint">Loading your ledger…</p>
        </Show>
        <Show when={loading() && entries().length > 0}>
          <p class="ledger-updating" role="status">
            <span class="create-progress-icon">
              <Icon name="sync" />
            </span>{' '}
            Updating…
          </p>
        </Show>

        <Show when={error() && !driveProblem()}>
          <div class="card">
            <p class="empty-hint">Couldn't load the ledger: {error()}</p>
            <button class="btn btn-secondary btn-block" type="button" onClick={load}>
              Try again
            </button>
          </div>
        </Show>

        <Show when={!loading() && !error() && entries().length === 0 && source()?.live}>
          <p class="empty-hint">Nothing logged yet for this business.</p>
        </Show>

        <Show when={entries().length > 0 && filtered().length === 0}>
          <p class="empty-hint">
            {needsDetailsOnly() && detailsCount() === 0
              ? 'Every entry has its details filled in.'
              : needsReceiptOnly() && !needsDetailsOnly() && search().trim() === ''
                ? 'Every expense that needs a receipt has one.'
                : 'No entries match those filters.'}
          </p>
        </Show>

        <For each={page().groups}>
          {({ group, rows, truncated }) => (
            <section class="month-group">
              <button
                type="button"
                class="month-header"
                onClick={() => toggleMonth(group.key)}
                aria-expanded={isOpen(group.key)}
                aria-controls={`month-panel-${group.key}`}
                disabled={filtering()}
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
                  {group.incomeAmount !== 0 &&
                    `${group.totalAmount > 0 || group.totalMiles > 0 ? ' · ' : ''}${formatMoney(group.incomeAmount)} in`}
                </span>
              </button>

              <Show when={isOpen(group.key)}>
                <Show
                  when={!compact()}
                  fallback={
                    <ul class="card-list" id={`month-panel-${group.key}`}>
                      <For each={rows}>{entryCard}</For>
                    </ul>
                  }
                >
                  <ul class="entry-list" id={`month-panel-${group.key}`}>
                    <For each={rows}>
                      {(entry) => (
                        <li>
                          <button
                            type="button"
                            class="entry-row entry-row-button"
                            classList={{ 'is-doomed': doomed(entry) }}
                            aria-busy={opening() === entry || undefined}
                            disabled={opening() !== null && opening() !== entry}
                            onClick={() => openEntry(entry)}
                          >
                            <span class={`entry-icon ${iconClassOf(entry.type)}`}>
                              <Icon name={iconOf(entry.type)} />
                            </span>
                            <div class="entry-main">
                              <span class="entry-title">{title(entry)}</span>
                              <span class="entry-sub">
                                {formatEntryDetail(entry)}
                                {addedLabel(entry) ? ` · ${addedLabel(entry)}` : ''}
                                <Show when={entry.hasEvidence}>
                                  {' · '}
                                  <span class="entry-clip">
                                    <Icon name="paperclip" /> {attachmentLabel(entry)}
                                  </span>
                                </Show>
                              </span>
                              <Show
                                when={
                                  (entry.type === 'expense' || entry.type === 'income') &&
                                  entry.fields.description
                                }
                              >
                                <span class="entry-note">{entry.fields.description}</span>
                              </Show>
                              <Show when={flagsOf(entry).length > 0}>
                                <span class="entry-flags">
                                  <For each={flagsOf(entry)}>
                                    {(flag) => (
                                      <span class="entry-flag" data-tone={flag.tone}>
                                        <Icon name={flag.icon} /> {flag.text}
                                      </span>
                                    )}
                                  </For>
                                </span>
                              </Show>
                            </div>
                            <span class="entry-figures">
                              <span class="entry-amount">{formatFigure(entry)}</span>
                              <Show when={entry.type === 'mileage' && tripCents(entry.fields) > 0}>
                                <span class="entry-sub">
                                  {formatMoney(tripCents(entry.fields) / 100)}
                                </span>
                              </Show>
                            </span>
                            <span class="entry-edit-chevron">
                              <Icon name={opening() === entry ? 'sync' : 'chevron-right'} />
                            </span>
                          </button>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
                <Show when={truncated}>
                  <p class="month-more">More of {group.label} below…</p>
                </Show>
              </Show>
            </section>
          )}
        </For>

        <Show when={page().more}>
          <div class="ledger-end" ref={watchEnd}>
            <Show when={!canObserve}>
              <button
                type="button"
                class="btn btn-secondary"
                onClick={() => setLimit((n) => n + PAGE_SIZE)}
              >
                Show more
              </button>
            </Show>
            <Show when={canObserve}>
              <span class="empty-hint">Loading more…</span>
            </Show>
          </div>
        </Show>
      </Show>

      <Show when={editingEntry()} keyed>
        {(entry) => {
          const Form = formFor(entry.type)
          return (
            <Form
              business={activeBusiness()}
              entry={entry}
              onClose={handleClosedEdit}
              onSaved={handleSavedEdit}
              onDeleted={handleDeleted}
            />
          )
        }}
      </Show>
      <Show when={pendingView()}>
        <PendingChange
          record={pendingView()}
          business={activeBusiness()}
          onClose={() => setPendingView(null)}
          onChanged={refreshPending}
          onSync={() => props.onQueued?.()}
        />
      </Show>
    </main>
  )
}
