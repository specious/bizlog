import { createMemo, createSignal, For, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import ChipGroup from './ChipGroup.jsx'
import ColumnPickers from './ColumnPickers.jsx'
import FieldLabel from './FieldLabel.jsx'
import Icon from './Icon.jsx'
import { classifyTrips, tripKeys, undecided } from '../lib/catch-up.js'
import { formatDateShort, formatMiles } from '../lib/format.js'
import { readTrips } from '../lib/trip-csv.js'

// How many rows are drawn at once; a log can have thousands.
const PAGE = 150

const STATUS_TEXT = {
  logged: 'Looks already logged',
  queued: 'Already on your list',
  'left-out': 'You left this out before',
}

const UNIT_OPTIONS = [
  { id: 'miles', label: 'Miles' },
  { id: 'km', label: 'Kilometres' },
]

const COLUMN_ROLES = [
  ['date', 'Date'],
  ['from', 'From'],
  ['to', 'To'],
  ['miles', 'Distance'],
  ['purpose', 'Purpose'],
  ['vehicle', 'Vehicle'],
  ['odometerStart', 'Odometer start'],
  ['odometerEnd', 'Odometer end'],
  ['category', 'Business or personal'],
]

//
// Going through a mileage log (from a mileage app or a spreadsheet) and choosing
// the drives that were for the business, before any of them becomes a card to
// finish. The same shape as a statement's lines (see StatementImport.jsx): what
// the file says is guessed and can be changed, each row is marked with what's
// known about it, rows dealt with before are tucked away, and unticked rows are
// left out only when the person says so.
//
// A file that says which drives were business and which personal is believed
// only so far as to start with those ticked; nothing else is, and every row can
// still be ticked or not.
//
// props: file { name, text }, known (entries this device knows, with cards on the
// list among them marked `listed`), queued and leftOut (sets of row keys),
// onAdd({ trips, leftOut, unmark, name }), onClose.
//
export default function TripImport(props) {
  const [columns, setColumns] = createSignal(null)
  const [unit, setUnit] = createSignal(null)
  const [query, setQuery] = createSignal('')
  const [from, setFrom] = createSignal('')
  const [to, setTo] = createSignal('')
  const [shown, setShown] = createSignal(PAGE)
  const [adding, setAdding] = createSignal(false)
  const [showDealt, setShowDealt] = createSignal(false)
  const [showColumns, setShowColumns] = createSignal(false)
  const [leaveRest, setLeaveRest] = createSignal(false)

  const read = createMemo(() =>
    readTrips(props.file.text, {
      columns: columns() ?? undefined,
      unit: unit() ?? undefined,
    }),
  )
  const keyed = createMemo(() => (read().ok ? tripKeys(read().trips) : []))

  // Where the file says a drive was for the business, those start ticked.
  const startTicked = new Set(
    read().hasCategory
      ? keyed()
          .filter((t) => t.business === true)
          .map((t) => t.key)
      : [],
  )
  const [chosen, setChosen] = createSignal(startTicked)
  const ticksChanged = () =>
    chosen().size !== startTicked.size || [...chosen()].some((key) => !startTicked.has(key))

  const span = createMemo(() => {
    const trips = keyed()
    return trips.length ? { min: trips[0].date, max: trips[trips.length - 1].date } : null
  })
  const rangeFrom = () => from() || span()?.min || ''
  const rangeTo = () => to() || span()?.max || ''

  const rows = createMemo(() =>
    classifyTrips(
      keyed().filter((t) => t.date >= rangeFrom() && t.date <= rangeTo()),
      { known: props.known, queued: props.queued, leftOut: props.leftOut },
    ),
  )
  const dealt = (r) => r.status === 'logged' || r.status === 'queued' || r.status === 'left-out'
  const dealtCount = () => rows().filter(dealt).length
  const visible = createMemo(() => {
    const q = query().trim().toLowerCase()
    return rows()
      .filter((r) => showDealt() || !dealt(r))
      .filter(
        (r) => !q || `${r.trip.from} ${r.trip.to} ${r.trip.purpose}`.toLowerCase().includes(q),
      )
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
  function tickShown() {
    setChosen((set) => {
      const next = new Set(set)
      for (const r of visible()) {
        if (r.status !== 'logged' && r.status !== 'queued') next.add(r.trip.key)
      }
      return next
    })
  }
  function clearShown() {
    setChosen((set) => {
      const next = new Set(set)
      for (const r of visible()) next.delete(r.trip.key)
      return next
    })
  }

  const picked = createMemo(() =>
    rows()
      .filter((r) => isChosen(r.trip.key) && r.status !== 'queued')
      .map((r) => r.trip),
  )
  const pickedMiles = () => picked().reduce((sum, t) => sum + t.miles, 0)

  const rest = createMemo(() => undecided(rows(), new Set(picked().map((t) => t.key))))
  const leaving = () => (leaveRest() ? rest() : [])
  const ready = () => picked().length > 0 || leaving().length > 0

  async function add() {
    if (adding() || !ready()) return
    setAdding(true)
    try {
      await props.onAdd({
        trips: picked(),
        leftOut: leaving(),
        unmark: picked().map((t) => t.key),
        name: props.file.name,
      })
    } catch {
      // The screen has said why; the choices stay here to try again.
      setAdding(false)
    }
  }

  const setColumn = (role, index) => setColumns({ ...(columns() ?? read().columns), [role]: index })

  return (
    <Sheet
      title="Import a trip log"
      dirty={!adding() && (ticksChanged() || leaveRest())}
      onClose={props.onClose}
    >
      <p class="hint">
        <strong>{props.file.name}</strong>
        <Show when={read().ok}>
          {' '}
          · {read().trips.length.toLocaleString('en-US')} trips, {formatDateShort(span().min)} –{' '}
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
                idPrefix="trips"
                roles={COLUMN_ROLES.slice(0, 5)}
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
              distance (a total, say) and {read().unreadable === 1 ? 'was' : 'were'} left out.
            </span>
          </p>
        </Show>

        <ChipGroup
          label="Distances in this file are in"
          options={UNIT_OPTIONS}
          value={read().unit}
          onChange={setUnit}
        />
        <Show when={read().unit === 'km'}>
          <p class="form-note" role="note">
            <Icon name="info" />
            <span>
              Converted to miles, to a tenth, since the IRS rate and Schedule C count miles.
            </span>
          </p>
        </Show>

        <details
          class="more-details"
          open={showColumns()}
          onToggle={(e) => setShowColumns(e.currentTarget.open)}
        >
          <summary>Columns Bizlog found</summary>
          <ColumnPickers
            idPrefix="trips"
            roles={COLUMN_ROLES}
            columns={read().columns}
            headers={read().headers}
            onPick={setColumn}
          />
        </details>

        <div class="field-row">
          <div class="field">
            <FieldLabel for="trips-from">From</FieldLabel>
            <input
              id="trips-from"
              type="date"
              value={rangeFrom()}
              onInput={(e) => {
                setFrom(e.target.value)
                setShown(PAGE)
              }}
            />
          </div>
          <div class="field">
            <FieldLabel for="trips-to">To</FieldLabel>
            <input
              id="trips-to"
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
          <FieldLabel for="trips-search">Find a trip</FieldLabel>
          <input
            id="trips-search"
            type="text"
            inputmode="search"
            enterkeyhint="search"
            placeholder="e.g. Acme"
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
              Show the {dealtCount()} {dealtCount() === 1 ? 'trip' : 'trips'} I’ve dealt with
              <span class="hint"> (already logged, on your list, or left out before)</span>
            </span>
          </label>
        </Show>

        <div class="statement-bulk">
          <span aria-live="polite">
            {visible().length} {visible().length === 1 ? 'trip' : 'trips'}
            {query().trim() ? ' match' : ''}
          </span>
          <span>
            <button type="button" class="text-btn" onClick={tickShown}>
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
                ? `Nothing new here: ${dealtCount() === 1 ? 'the 1 trip is' : `all ${dealtCount()} trips are`} already logged, on your list, or left out before.`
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
                      checked={isChosen(row.trip.key)}
                      onChange={() => toggle(row.trip.key)}
                    />
                    <span class="statement-line-main">
                      <span class="statement-line-name">
                        {row.trip.from || row.trip.to
                          ? `${row.trip.from || '?'} → ${row.trip.to || '?'}`
                          : row.trip.purpose || '(no route)'}
                      </span>
                      <span class="statement-line-sub">
                        {formatDateShort(row.trip.date)}
                        <Show when={row.trip.purpose && (row.trip.from || row.trip.to)}>
                          {' · '}
                          {row.trip.purpose}
                        </Show>
                        <Show when={row.trip.business === false}>
                          {' · Marked personal in the file'}
                        </Show>
                        <Show when={STATUS_TEXT[row.status]}>
                          {' · '}
                          {STATUS_TEXT[row.status]}
                        </Show>
                        <Show when={row.status === 'maybe'}>
                          {' · '}A trip that day: {row.match.fields.from} → {row.match.fields.to},{' '}
                          {formatMiles(row.match.fields.miles)}
                        </Show>
                      </span>
                    </span>
                    <span class="statement-line-amount">{formatMiles(row.trip.miles)}</span>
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
            Each trip you add still opens as a card to check, where you can add the business purpose
            (the IRS asks why you made each drive) and fix anything the file got wrong. Drives you
            don’t tick aren’t added, and are offered again next time unless you leave them out
            below.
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
                Leave out the {rest().length} unticked {rest().length === 1 ? 'trip' : 'trips'}, so{' '}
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
                ? `Add ${picked().length} ${picked().length === 1 ? 'trip' : 'trips'} to my list · ${formatMiles(pickedMiles())}`
                : leaving().length > 0
                  ? `Leave out ${leaving().length} ${leaving().length === 1 ? 'trip' : 'trips'}`
                  : 'Tick the trips for your business'}
          </button>
        </div>
      </Show>
    </Sheet>
  )
}
