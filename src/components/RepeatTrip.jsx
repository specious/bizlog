import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import ChipGroup from './ChipGroup.jsx'
import FieldLabel from './FieldLabel.jsx'
import Icon from './Icon.jsx'
import NumberField from './NumberField.jsx'
import { classifyTrips } from '../lib/catch-up.js'
import { formatMiles, formatWeekdayDate, todayISO } from '../lib/format.js'
import { WEEKDAYS, describeRepeat, repeatDates } from '../lib/trip-repeat.js'
import { knownVehicles } from '../lib/vehicles.js'

const HOW_OFTEN = [
  { id: 'weekly', label: 'Every week' },
  { id: 'every-other', label: 'Every other week' },
  { id: 'monthly', label: 'Once a month' },
]

// Monday first, the way a working week is read.
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]

const startOfThisYear = () => `${todayISO().slice(0, 4)}-01-01`
const yesterday = () => {
  const [y, m, d] = todayISO().split('-').map(Number)
  const day = new Date(y, m - 1, d - 1)
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
}

//
// A drive made again and again (to the same client every Tuesday, to the same
// supplier every month) brought in as a card for each date, instead of the same
// form a hundred times. It lists the dates a pattern falls on and nothing more:
// each is ticked, and the person unticks the ones the drive wasn't made, because
// a pattern isn't a record of what happened. The IRS asks for each use of the car
// (Pub. 463), and a log put together afterwards needs corroborating evidence, so
// the note says so. Every card still opens in the trip form to be checked.
//
// props: known (entries this device knows, with cards on the list among them
// marked `listed`), onAdd({ dates, template, label }), onClose.
//
export default function RepeatTrip(props) {
  const [from, setFrom] = createSignal('')
  const [to, setTo] = createSignal('')
  const [purpose, setPurpose] = createSignal('')
  const [miles, setMiles] = createSignal('')
  const [vehicle, setVehicle] = createSignal('')
  const [mode, setMode] = createSignal('weekly')
  const [weekdays, setWeekdays] = createSignal([])
  const [day, setDay] = createSignal('1')
  const [start, setStart] = createSignal(startOfThisYear())
  const [end, setEnd] = createSignal(yesterday())
  const [adding, setAdding] = createSignal(false)

  const pattern = () => ({
    mode: mode() === 'monthly' ? 'monthly' : 'weekly',
    every: mode() === 'every-other' ? 2 : 1,
    weekdays: weekdays(),
    day: Number(day()),
  })
  const generated = createMemo(() => repeatDates({ from: start(), to: end(), ...pattern() }))
  const dates = () => generated().dates

  // The dates as trips, to ask what's already known about each.
  const rows = createMemo(() =>
    classifyTrips(
      dates().map((date) => ({
        date,
        from: from(),
        to: to(),
        miles: Number(miles()) || 0,
        key: `repeat|${date}`,
      })),
      { known: props.known },
    ),
  )

  // Every date starts ticked, except those that are already there. The ticks start
  // over only when the dates themselves change, not when the route is typed.
  const [chosen, setChosen] = createSignal(new Set())
  createEffect(
    on(
      () => dates().join(','),
      () =>
        setChosen(
          new Set(
            rows()
              .filter((r) => r.status !== 'logged' && r.status !== 'queued')
              .map((r) => r.trip.date),
          ),
        ),
    ),
  )
  const toggleDate = (date) =>
    setChosen((set) => {
      const next = new Set(set)
      if (next.has(date)) next.delete(date)
      else next.add(date)
      return next
    })
  const toggleDay = (n) =>
    setWeekdays((list) => (list.includes(n) ? list.filter((d) => d !== n) : [...list, n]))

  const picked = () => dates().filter((d) => chosen().has(d))
  const ready = () =>
    from().trim() !== '' && to().trim() !== '' && Number(miles()) > 0 && picked().length > 0

  async function add() {
    if (adding() || !ready()) return
    setAdding(true)
    try {
      await props.onAdd({
        dates: picked(),
        template: {
          from: from().trim(),
          to: to().trim(),
          purpose: purpose().trim(),
          miles: Number(miles()),
          vehicle: vehicle().trim(),
        },
        label: describeRepeat(pattern()),
      })
    } catch {
      // The screen has said why; the choices stay here to try again.
      setAdding(false)
    }
  }

  return (
    <Sheet
      title="Repeat a trip"
      dirty={
        !adding() &&
        (weekdays().length > 0 || [from(), to(), purpose(), miles(), vehicle()].some(Boolean))
      }
      onClose={props.onClose}
    >
      <p class="hint">
        For a drive you made again and again: say what it was once, choose how often, and tick the
        dates you made it.
      </p>

      <div class="field-row">
        <div class="field">
          <FieldLabel for="repeat-from">From</FieldLabel>
          <input
            id="repeat-from"
            type="text"
            placeholder="e.g. home office"
            value={from()}
            onInput={(e) => setFrom(e.target.value)}
          />
        </div>
        <div class="field">
          <FieldLabel for="repeat-to">To</FieldLabel>
          <input
            id="repeat-to"
            type="text"
            placeholder="e.g. client site"
            value={to()}
            onInput={(e) => setTo(e.target.value)}
          />
        </div>
      </div>

      <NumberField
        id="repeat-miles"
        label="Miles each time"
        suffix="mi"
        decimals={1}
        placeholder="0"
        value={miles()}
        onInput={setMiles}
        onCommit={setMiles}
      />
      <p class="form-note" role="note">
        <Icon name="info" />
        <span>For a round trip, enter the miles of the whole thing and say so in the purpose.</span>
      </p>

      <div class="field">
        <FieldLabel for="repeat-purpose">Business purpose</FieldLabel>
        <input
          id="repeat-purpose"
          type="text"
          placeholder="e.g. weekly client site visit"
          value={purpose()}
          onInput={(e) => setPurpose(e.target.value)}
        />
      </div>

      <div class="field">
        <FieldLabel for="repeat-vehicle">Vehicle (optional)</FieldLabel>
        <input
          id="repeat-vehicle"
          type="text"
          list="repeat-vehicles"
          placeholder="e.g. Honda CR-V"
          value={vehicle()}
          onInput={(e) => setVehicle(e.target.value)}
        />
        <datalist id="repeat-vehicles">
          <For each={knownVehicles()}>{(name) => <option value={name} />}</For>
        </datalist>
      </div>

      <ChipGroup label="How often" options={HOW_OFTEN} value={mode()} onChange={setMode} />

      <Show
        when={mode() === 'monthly'}
        fallback={
          <fieldset class="field chip-fieldset">
            <FieldLabel as="legend">On</FieldLabel>
            <div class="chip-row">
              <For each={WEEK_ORDER}>
                {(n) => (
                  <button
                    type="button"
                    class="chip"
                    classList={{ 'chip-active': weekdays().includes(n) }}
                    aria-pressed={weekdays().includes(n)}
                    onClick={() => toggleDay(n)}
                  >
                    {WEEKDAYS[n].slice(0, 3)}
                  </button>
                )}
              </For>
            </div>
          </fieldset>
        }
      >
        <div class="field">
          <FieldLabel for="repeat-day">On the day of the month</FieldLabel>
          <input
            id="repeat-day"
            type="number"
            inputmode="numeric"
            min="1"
            max="31"
            value={day()}
            onInput={(e) => setDay(e.target.value)}
          />
        </div>
      </Show>

      <div class="field-row">
        <div class="field">
          <FieldLabel for="repeat-start">From</FieldLabel>
          <input
            id="repeat-start"
            type="date"
            value={start()}
            onInput={(e) => setStart(e.target.value)}
          />
        </div>
        <div class="field">
          <FieldLabel for="repeat-end">To</FieldLabel>
          <input
            id="repeat-end"
            type="date"
            value={end()}
            onInput={(e) => setEnd(e.target.value)}
          />
        </div>
      </div>

      <p class="receipt-note" role="note">
        <Icon name="info" />
        <span>
          A pattern isn’t a record. The IRS asks for each use of the car, and a log put together
          afterwards needs evidence to back it up: a calendar entry, a client’s invoice, a
          confirmation. Tick only the dates you really made the drive.{' '}
          <a href="https://www.irs.gov/publications/p463" target="_blank" rel="noopener noreferrer">
            What the IRS says
          </a>
        </span>
      </p>

      <Show
        when={dates().length > 0}
        fallback={
          <Show when={generated().problem}>
            <p class="hint" role="status">
              {generated().problem}
            </p>
          </Show>
        }
      >
        <div class="statement-bulk">
          <span aria-live="polite">
            {picked().length} of {dates().length} dates ticked
            <Show when={Number(miles()) > 0}>
              {' · '}
              {formatMiles(picked().length * Number(miles()))}
            </Show>
          </span>
          <span>
            <button
              type="button"
              class="text-btn"
              onClick={() =>
                setChosen(
                  new Set(
                    rows()
                      .filter((r) => r.status !== 'logged' && r.status !== 'queued')
                      .map((r) => r.trip.date),
                  ),
                )
              }
            >
              Tick all
            </button>
            <button type="button" class="text-btn" onClick={() => setChosen(new Set())}>
              Clear
            </button>
          </span>
        </div>
        <ul class="statement-lines">
          <For each={rows()}>
            {(row) => (
              <li>
                <label
                  class="statement-line"
                  classList={{ 'is-marked': row.status === 'logged' || row.status === 'queued' }}
                >
                  <input
                    type="checkbox"
                    checked={chosen().has(row.trip.date)}
                    onChange={() => toggleDate(row.trip.date)}
                  />
                  <span class="statement-line-main">
                    <span class="statement-line-name">{formatWeekdayDate(row.trip.date)}</span>
                    <Show when={row.status !== 'new'}>
                      <span class="statement-line-sub">
                        {row.status === 'logged'
                          ? 'Looks already logged'
                          : row.status === 'queued'
                            ? 'Already on your list'
                            : `A trip that day: ${row.match.fields.from} → ${row.match.fields.to}, ${formatMiles(row.match.fields.miles)}`}
                      </span>
                    </Show>
                  </span>
                </label>
              </li>
            )}
          </For>
        </ul>
      </Show>

      <div class="save-bar import-bar">
        <button
          type="button"
          class="btn btn-primary btn-block"
          disabled={!ready() || adding()}
          onClick={add}
        >
          {adding()
            ? 'Adding…'
            : picked().length === 0
              ? 'Tick the dates you made the drive'
              : `Add ${picked().length} ${picked().length === 1 ? 'trip' : 'trips'} to my list`}
        </button>
      </div>
    </Sheet>
  )
}
