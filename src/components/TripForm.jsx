import { createSignal, createEffect, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import PhotoPicker from './PhotoPicker.jsx'
import NumberField from './NumberField.jsx'
import FieldLabel from './FieldLabel.jsx'
import InfoHint from './InfoHint.jsx'
import { todayISO, formatMoney } from '../lib/format.js'
import { mileageRateFor } from '../lib/mileage-rate.js'
import { enqueueEntry } from '../lib/outbox.js'
import { updateLedgerEntry, deleteLedgerEntry } from '../lib/ledger.js'
import { showToast } from '../lib/store.js'

//
// Doubles as both the quick-capture form (no `entry` prop, offline-safe,
// goes through the local outbox) and the Ledger's edit form (`entry`
// provided, requires being online, writes straight to the existing Sheet
// row) — see the matching comment in ExpenseForm.jsx.
//
export default function TripForm(props) {
  const isEdit = Boolean(props.entry)
  const initial = props.entry?.fields

  const [date, setDate] = createSignal(initial?.date || todayISO())
  const [from, setFrom] = createSignal(initial?.from || '')
  const [to, setTo] = createSignal(initial?.to || '')
  const [purpose, setPurpose] = createSignal(initial?.purpose || '')
  const [miles, setMiles] = createSignal(initial ? String(initial.miles) : '')
  const [rate, setRate] = createSignal(String(initial?.rate ?? mileageRateFor(todayISO())))
  // Editing loads a rate that was correct for its own date, which the
  // date-based effect below must never silently overwrite just because
  // the entry also happens to have a date — so edit mode starts as if
  // the rate had already been manually confirmed.
  const [rateTouched, setRateTouched] = createSignal(isEdit)
  const [notes, setNotes] = createSignal(initial?.notes || '')
  const [photo, setPhoto] = createSignal(null)
  const [saving, setSaving] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)

  createEffect(() => {
    if (!rateTouched()) setRate(String(mileageRateFor(date())))
  })

  const amount = () => Number(miles() || 0) * Number(rate() || 0)
  const valid = () => Number(miles()) > 0 && from().trim().length > 0 && to().trim().length > 0

  async function handleSave() {
    if (!valid() || saving()) return
    setSaving(true)
    const fields = {
      date: date(),
      from: from().trim(),
      to: to().trim(),
      purpose: purpose().trim(),
      miles: miles(),
      rate: rate(),
      notes: notes().trim(),
    }

    if (isEdit) {
      try {
        await updateLedgerEntry(props.business, props.entry, fields, photo())
        showToast('Trip updated')
        props.onSaved()
      } catch (err) {
        showToast(`Couldn't save changes: ${err.message}`, 'error')
      }
      setSaving(false)
      return
    }

    await enqueueEntry({ businessId: props.business.id, type: 'mileage', fields, photo: photo() })
    showToast(`Logged ${miles()} mi · ${formatMoney(amount())}`)
    setSaving(false)
    props.onLogged()
  }

  async function handleDelete() {
    const ok = window.confirm(
      'Delete this trip? This removes the row from your Sheet — an evidence photo, if any, stays in Drive.',
    )
    if (!ok) return
    setDeleting(true)
    try {
      await deleteLedgerEntry(props.business, props.entry)
      showToast('Trip deleted')
      props.onDeleted()
    } catch (err) {
      showToast(`Couldn't delete: ${err.message}`, 'error')
      setDeleting(false)
    }
  }

  return (
    <Sheet
      title={isEdit ? `Edit trip · ${props.business.name}` : `Log trip · ${props.business.name}`}
      onClose={props.onClose}
    >
      <NumberField
        id="trip-miles"
        label="Miles"
        suffix="mi"
        decimals={1}
        large
        placeholder="0"
        value={miles()}
        onInput={setMiles}
        autofocus={!isEdit}
      />

      <div class="field-row">
        <div class="field">
          <FieldLabel for="trip-from">From</FieldLabel>
          <input
            id="trip-from"
            type="text"
            placeholder="e.g. home office"
            value={from()}
            onInput={(e) => setFrom(e.target.value)}
          />
        </div>
        <div class="field">
          <FieldLabel for="trip-to">To</FieldLabel>
          <input
            id="trip-to"
            type="text"
            placeholder="e.g. client site"
            value={to()}
            onInput={(e) => setTo(e.target.value)}
          />
        </div>
      </div>

      <div class="field">
        <FieldLabel
          for="trip-purpose"
          hint={
            <InfoHint title="mileage substantiation" href="https://www.irs.gov/publications/p463">
              A mileage deduction requires a contemporaneous log — the date, where you went, why,
              and the miles driven. This field is that log entry.
            </InfoHint>
          }
        >
          Business purpose
        </FieldLabel>
        <input
          id="trip-purpose"
          type="text"
          placeholder="e.g. client site visit"
          value={purpose()}
          onInput={(e) => setPurpose(e.target.value)}
        />
      </div>

      <div class="field-row">
        <div class="field">
          <FieldLabel for="trip-date">Date</FieldLabel>
          <input
            id="trip-date"
            type="date"
            value={date()}
            onInput={(e) => setDate(e.target.value)}
          />
        </div>
        <NumberField
          id="trip-rate"
          label="Rate"
          prefix="$"
          suffix="/mi"
          decimals={3}
          value={rate()}
          onInput={(v) => {
            setRateTouched(true)
            setRate(v)
          }}
          onCommit={setRate}
          hint={
            <InfoHint title="standard mileage rate" href="https://www.irs.gov/publications/p463">
              The IRS sets an optional standard mileage rate each year (occasionally revised
              mid-year). This fills in automatically from the date — safe to leave alone unless you
              have a specific reason to override it.
            </InfoHint>
          }
        />
      </div>

      <p class="computed-amount">≈ {formatMoney(amount())} deduction</p>

      <PhotoPicker
        id="trip-photo"
        label="Evidence (optional)"
        onSelect={setPhoto}
        existingUrl={isEdit ? props.entry.evidenceUrl : null}
      />

      <div class="field">
        <FieldLabel for="trip-notes">Notes (optional)</FieldLabel>
        <input
          id="trip-notes"
          type="text"
          value={notes()}
          onInput={(e) => setNotes(e.target.value)}
        />
      </div>

      <button
        class="btn btn-primary btn-block"
        disabled={!valid() || saving()}
        onClick={handleSave}
        type="button"
      >
        {saving() ? 'Saving…' : isEdit ? 'Save changes' : 'Save trip'}
      </button>

      <Show when={isEdit}>
        <button
          class="btn btn-danger-outline btn-block"
          type="button"
          disabled={deleting()}
          onClick={handleDelete}
        >
          {deleting() ? 'Deleting…' : 'Delete entry'}
        </button>
      </Show>
    </Sheet>
  )
}
