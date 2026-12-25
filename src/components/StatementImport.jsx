import { createMemo, createSignal, For, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import ChipGroup from './ChipGroup.jsx'
import ColumnPickers from './ColumnPickers.jsx'
import FieldLabel from './FieldLabel.jsx'
import Icon from './Icon.jsx'
import { PAYMENT_METHODS } from '../lib/categories.js'
import { classifyLines, lineKeys, undecided } from '../lib/catch-up.js'
import { formatDateShort, formatMoney } from '../lib/format.js'
import { readStatement } from '../lib/statement-csv.js'

// How many lines are drawn at once; a statement can have thousands.
const PAGE = 150

const STATUS_TEXT = {
  logged: 'Looks already logged',
  queued: 'Already on your list',
  'left-out': 'You left this out before',
  done: 'You logged this before',
}

// Which columns can be chosen, for a file with a single amount, with a column each
// for money out and in, or when nothing at all could be found.
const COLUMN_ROLES = {
  amount: [
    ['date', 'Date'],
    ['description', 'Description'],
    ['amount', 'Amount'],
  ],
  split: [
    ['date', 'Date'],
    ['description', 'Description'],
    ['debit', 'Money out'],
    ['credit', 'Money in'],
  ],
  all: [
    ['date', 'Date'],
    ['description', 'Description'],
    ['amount', 'Amount'],
    ['debit', 'Money out'],
    ['credit', 'Money in'],
  ],
}

const SIGN_OPTIONS = [
  { id: 'negative', label: 'Negative numbers' },
  { id: 'positive', label: 'Positive numbers' },
]

//
// Going through a card or bank statement and choosing the lines that were for
// the business — before any of them becomes a card to fill in. Ticking is far
// quicker than a form per line, and most lines on most statements aren't the
// business's, so nothing is ticked to begin with and nothing is added that
// wasn't.
//
// What the file says is only guessed (see statement-csv.js): which column is
// which, and which sign is spending. Both guesses are shown and can be changed.
//
// Each line is marked with what's already known about it, as information and not
// as a rule: one that looks already logged, one that's already on the list, one
// logged or left out from an earlier import. Any of them can still be ticked. A
// second export that overlaps the first shows only what's new; the rest is one
// tap away. A line is left out only when the person says so: an unticked one is
// offered again otherwise, since a statement is often gone through a few names
// at a time.
//
// props: statement { name, text }, known (entries this device knows), queued,
// leftOut and done (sets of line keys), business, onAdd({ lines, leftOut,
// unmark, paymentId, statement }), onClose.
//
export default function StatementImport(props) {
  const [columns, setColumns] = createSignal(null)
  const [spendingIs, setSpendingIs] = createSignal(null)
  const [paymentId, setPaymentId] = createSignal('card')
  const [direction, setDirection] = createSignal(props.modules.includes('expenses') ? 'out' : 'in')
  const [query, setQuery] = createSignal('')
  const [from, setFrom] = createSignal('')
  const [to, setTo] = createSignal('')
  const [shown, setShown] = createSignal(PAGE)
  const [chosen, setChosen] = createSignal(new Set())
  const [adding, setAdding] = createSignal(false)
  const [showColumns, setShowColumns] = createSignal(false)
  const [showDealt, setShowDealt] = createSignal(false)
  const [leaveRest, setLeaveRest] = createSignal(false)
  // Which of money out and in has been looked at: only those can be left out.
  const [sides, setSides] = createSignal(new Set([direction()]))
  const showSide = (side) => {
    setDirection(side)
    setSides((seen) => new Set([...seen, side]))
  }

  const read = createMemo(() =>
    readStatement(props.statement.text, {
      columns: columns() ?? undefined,
      spendingIs: spendingIs() ?? undefined,
    }),
  )
  const keyed = createMemo(() => (read().ok ? lineKeys(read().lines) : []))

  // The dates the file spans, as the starting range.
  const span = createMemo(() => {
    const lines = keyed()
    return lines.length ? { min: lines[0].date, max: lines[lines.length - 1].date } : null
  })
  const rangeFrom = () => from() || span()?.min || ''
  const rangeTo = () => to() || span()?.max || ''

  const inRange = createMemo(() =>
    keyed().filter((l) => l.date >= rangeFrom() && l.date <= rangeTo()),
  )
  const dealtWith = () => ({
    known: props.known,
    queued: props.queued,
    leftOut: props.leftOut,
    done: props.done,
  })
  const out = createMemo(() =>
    classifyLines(
      inRange().filter((l) => l.direction === 'out'),
      'expense',
      dealtWith(),
    ),
  )
  const into = createMemo(() =>
    classifyLines(
      inRange().filter((l) => l.direction === 'in'),
      'income',
      dealtWith(),
    ),
  )
  const incomeOn = () => props.modules.includes('income')
  const expensesOn = () => props.modules.includes('expenses')
  const side = () => (direction() === 'out' ? out() : into())

  // Lines dealt with before are tucked away unless asked for.
  const dealt = (r) => r.status !== 'new' && r.status !== 'maybe'
  const dealtCount = () => side().filter(dealt).length
  const visible = createMemo(() => {
    const q = query().trim().toLowerCase()
    return side()
      .filter((r) => showDealt() || !dealt(r))
      .filter((r) => !q || r.line.description.toLowerCase().includes(q))
  })
  const rendered = createMemo(() => visible().slice(0, shown()))

  const isChosen = (key) => chosen().has(key)
  function toggle(key) {
    setChosen((set) => {
      const next = new Set(set)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }
  // "Select shown" takes what hasn't been dealt with; the marked ones stay as
  // they were unless ticked by hand.
  function selectShown() {
    setChosen((set) => {
      const next = new Set(set)
      for (const r of visible())
        if (!['logged', 'done', 'queued'].includes(r.status)) next.add(r.line.key)
      return next
    })
  }
  function clearShown() {
    setChosen((set) => {
      const next = new Set(set)
      for (const r of visible()) next.delete(r.line.key)
      return next
    })
  }

  // What would be added: ticked lines in range, that can become a card (money
  // out needs the expenses module, money in the income one).
  const picked = createMemo(() =>
    [...out(), ...into()]
      .filter((r) => isChosen(r.line.key) && r.status !== 'queued')
      .filter((r) => (r.line.direction === 'out' ? expensesOn() : incomeOn()))
      .map((r) => r.line),
  )
  const pickedOut = () => picked().filter((l) => l.direction === 'out').length
  const pickedIn = () => picked().length - pickedOut()

  // The lines still undecided, on the sides looked at: what "leave out the
  // rest" covers.
  const rest = createMemo(() =>
    undecided(
      [
        ...(sides().has('out') && expensesOn() ? out() : []),
        ...(sides().has('in') && incomeOn() ? into() : []),
      ],
      new Set(picked().map((l) => l.key)),
    ),
  )
  const leaving = () => (leaveRest() ? rest() : [])
  const ready = () => picked().length > 0 || leaving().length > 0

  async function add() {
    if (adding() || !ready()) return
    setAdding(true)
    try {
      await props.onAdd({
        lines: picked(),
        leftOut: leaving(),
        unmark: picked().map((l) => l.key),
        paymentId: paymentId(),
        statement: props.statement.name,
      })
    } catch {
      // The screen has said why; the choices stay here to try again.
      setAdding(false)
    }
  }

  const setColumn = (role, index) => setColumns({ ...(columns() ?? read().columns), [role]: index })

  const countOf = (rows) => rows.length

  return (
    <Sheet
      title="Import a statement"
      dirty={!adding() && (chosen().size > 0 || leaveRest())}
      onClose={props.onClose}
    >
      <p class="hint">
        <strong>{props.statement.name}</strong>
        <Show when={read().ok}>
          {' '}
          · {read().lines.length.toLocaleString('en-US')} lines, {formatDateShort(span().min)} –{' '}
          {formatDateShort(span().max)}
        </Show>
      </p>

      <Show
        when={read().ok}
        fallback={
          <div class="statement-problem">
            <p class="receipt-note" role="alert">
              <Icon name="alert" />
              <span>{read().problem}</span>
            </p>
            <Show when={read().headers.length > 0}>
              <p class="hint">Tell Bizlog which columns hold what:</p>
              <ColumnPickers
                idPrefix="statement"
                roles={COLUMN_ROLES.all}
                columns={read().columns}
                headers={read().headers}
                onPick={setColumn}
              />
            </Show>
          </div>
        }
      >
        <Show when={read().unreadable > 0}>
          <p class="form-note" role="note">
            <Icon name="info" />
            <span>
              {read().unreadable} {read().unreadable === 1 ? 'row' : 'rows'} had no usable date or
              amount (a total, say, or a charge that hasn’t posted yet) and{' '}
              {read().unreadable === 1 ? 'was' : 'were'} left out.
            </span>
          </p>
        </Show>

        <Show when={read().spendingIs !== 'separate'}>
          <ChipGroup
            label="In this file, money you spent shows as"
            options={SIGN_OPTIONS}
            value={read().spendingIs}
            onChange={setSpendingIs}
          />
        </Show>

        <ChipGroup
          label="Paid with"
          options={PAYMENT_METHODS}
          value={paymentId()}
          onChange={setPaymentId}
        />

        <details
          class="more-details"
          open={showColumns()}
          onToggle={(e) => setShowColumns(e.currentTarget.open)}
        >
          <summary>Columns Bizlog found</summary>
          <ColumnPickers
            idPrefix="statement"
            roles={read().spendingIs === 'separate' ? COLUMN_ROLES.split : COLUMN_ROLES.amount}
            columns={read().columns}
            headers={read().headers}
            onPick={setColumn}
          />
        </details>

        <div class="statement-tabs" role="tablist" aria-label="Which lines">
          <button
            type="button"
            role="tab"
            aria-selected={direction() === 'out'}
            class="statement-tab"
            classList={{ 'is-active': direction() === 'out' }}
            disabled={!expensesOn()}
            onClick={() => showSide('out')}
          >
            Money out ({countOf(out())})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={direction() === 'in'}
            class="statement-tab"
            classList={{ 'is-active': direction() === 'in' }}
            disabled={!incomeOn()}
            onClick={() => showSide('in')}
          >
            Money in ({countOf(into())})
          </button>
        </div>

        <div class="field-row">
          <div class="field">
            <FieldLabel for="statement-from">From</FieldLabel>
            <input
              id="statement-from"
              type="date"
              value={rangeFrom()}
              onInput={(e) => {
                setFrom(e.target.value)
                setShown(PAGE)
              }}
            />
          </div>
          <div class="field">
            <FieldLabel for="statement-to">To</FieldLabel>
            <input
              id="statement-to"
              type="date"
              value={rangeTo()}
              onInput={(e) => {
                setTo(e.target.value)
                setShown(PAGE)
              }}
            />
          </div>
        </div>

        <div class="field">
          <FieldLabel for="statement-search">Find a line</FieldLabel>
          <input
            id="statement-search"
            type="text"
            inputmode="search"
            enterkeyhint="search"
            placeholder="e.g. Home Depot"
            value={query()}
            onInput={(e) => {
              setQuery(e.target.value)
              setShown(PAGE)
            }}
          />
        </div>

        <Show when={dealtCount() > 0}>
          <label class="repair-check">
            <input
              type="checkbox"
              checked={showDealt()}
              onChange={(e) => {
                setShowDealt(e.currentTarget.checked)
                setShown(PAGE)
              }}
            />
            <span>
              Show the {dealtCount()} {dealtCount() === 1 ? 'line' : 'lines'} I’ve dealt with
              <span class="hint"> (already logged, on your list, or left out before)</span>
            </span>
          </label>
        </Show>

        <div class="statement-bulk">
          <span aria-live="polite">
            {visible().length} {visible().length === 1 ? 'line' : 'lines'}
            {query().trim() ? ' match' : ''}
          </span>
          <span>
            <button type="button" class="text-btn" onClick={selectShown}>
              Tick all shown
            </button>
            <button type="button" class="text-btn" onClick={clearShown}>
              Clear shown
            </button>
          </span>
        </div>

        <Show
          when={visible().length > 0}
          fallback={
            <p class="hint" role="status">
              {dealtCount() > 0 && !showDealt() && !query().trim()
                ? `Nothing new on this side: ${dealtCount() === 1 ? 'the 1 line here is' : `all ${dealtCount()} lines here are`} already logged, on your list, or left out before.`
                : `Nothing in this range${query().trim() ? ' matches' : ''}.`}
            </p>
          }
        >
          <ul class="statement-lines">
            <For each={rendered()}>
              {(row) => (
                <li>
                  <label
                    class="statement-line"
                    classList={{ 'is-marked': row.status !== 'new' && row.status !== 'maybe' }}
                  >
                    <input
                      type="checkbox"
                      checked={isChosen(row.line.key)}
                      onChange={() => toggle(row.line.key)}
                    />
                    <span class="statement-line-main">
                      <span class="statement-line-name">
                        {row.line.description || '(no description)'}
                      </span>
                      <span class="statement-line-sub">
                        {formatDateShort(row.line.date)}
                        <Show when={STATUS_TEXT[row.status]}>
                          {' · '}
                          {STATUS_TEXT[row.status]}
                        </Show>
                        <Show when={row.status === 'maybe'}>
                          {' · '}
                          Same amount on {formatDateShort(row.match.fields.date)}:{' '}
                          {row.match.type === 'income'
                            ? row.match.fields.payer
                            : row.match.fields.vendor}
                        </Show>
                      </span>
                    </span>
                    <span class="statement-line-amount">{formatMoney(row.line.cents / 100)}</span>
                  </label>
                </li>
              )}
            </For>
          </ul>
          <Show when={visible().length > shown()}>
            <button
              type="button"
              class="btn btn-secondary btn-block"
              onClick={() => setShown((n) => n + PAGE)}
            >
              Show {Math.min(PAGE, visible().length - shown())} more
            </button>
          </Show>
        </Show>

        <p class="form-note" role="note">
          <Icon name="info" />
          <span>
            A statement shows that you paid, not what it was for, so each line you add still asks
            for its business purpose — and a receipt, where the IRS asks for one. Lines you don’t
            tick aren’t added, and are offered again next time unless you leave them out below.
          </span>
        </p>

        <div class="save-bar import-bar">
          <Show when={rest().length > 0}>
            <label class="repair-check">
              <input
                type="checkbox"
                checked={leaveRest()}
                onChange={(e) => setLeaveRest(e.currentTarget.checked)}
              />
              <span>
                Leave out the {rest().length} unticked {rest().length === 1 ? 'line' : 'lines'}, so{' '}
                {rest().length === 1 ? 'it isn’t' : 'they aren’t'} asked about again
              </span>
            </label>
          </Show>
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={!ready() || adding()}
            onClick={add}
          >
            {adding()
              ? 'Adding…'
              : picked().length > 0
                ? `Add ${picked().length} ${picked().length === 1 ? 'line' : 'lines'} to my list${
                    pickedOut() > 0 && pickedIn() > 0
                      ? ` (${pickedOut()} out, ${pickedIn()} in)`
                      : ''
                  }`
                : leaving().length > 0
                  ? `Leave out ${leaving().length} ${leaving().length === 1 ? 'line' : 'lines'}`
                  : 'Tick the lines for your business'}
          </button>
        </div>
      </Show>
    </Sheet>
  )
}
