import { createSignal, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import ChipGroup from './ChipGroup.jsx'
import ConfirmDialog from './ConfirmDialog.jsx'
import FieldLabel from './FieldLabel.jsx'
import InfoHint from './InfoHint.jsx'
import NumberField from './NumberField.jsx'
import Icon from './Icon.jsx'
import { formatMiles, todayISO } from '../lib/format.js'
import { online, showToast, state } from '../lib/store.js'
import { NO, YES, partIV, vehicleProblems } from '../lib/vehicle-records.js'
import { deleteVehicleRecord, saveVehicleRecord } from '../lib/vehicle-store.js'
import { makeId, shortId } from '../lib/id.js'

const YES_NO = [YES, NO]
const text = (v) => (v === '' || v === undefined || v === null ? '' : String(v))

//
// What Schedule C, Part IV asks about a vehicle, for one year (see
// vehicle-records.js for the lines). The IRS wants it on every return that
// claims car expenses with the standard mileage rate, so the form says what
// each question is and why, in the words of the form, and works out the one
// figure that can't be asked for directly — "other" miles — from the others.
//
// `record` is the saved record being changed, or null for a new one;
// `suggestion` is what a new one starts from (last year's answers, say);
// `trips` is what the year's trips already give: { miles, trips, odometer }.
//
// These are year-end records, not something logged in a car park, so saving
// needs a connection and a Google sign-in; the form says so instead of
// pretending, and keeps everything typed if a save fails.
//
export default function VehicleForm(props) {
  const initial = props.record?.fields ?? props.suggestion ?? {}
  const isEdit = Boolean(props.record)
  // Chosen once, so a save tried again after a lost answer is the same record,
  // not a second one (see record-store.js).
  const newId = shortId(makeId())

  const [vehicle, setVehicle] = createSignal(text(initial.vehicle))
  const [placed, setPlaced] = createSignal(text(initial.placedInService))
  const [odoStart, setOdoStart] = createSignal(text(initial.odometerStart))
  const [odoEnd, setOdoEnd] = createSignal(text(initial.odometerEnd))
  const [commuting, setCommuting] = createSignal(text(initial.commutingMiles))
  const [offDuty, setOffDuty] = createSignal(text(initial.availableOffDuty))
  const [otherVehicle, setOtherVehicle] = createSignal(text(initial.otherVehicle))
  const [hasEvidence, setHasEvidence] = createSignal(text(initial.hasEvidence))
  const [written, setWritten] = createSignal(text(initial.evidenceWritten))
  const [notes, setNotes] = createSignal(text(initial.notes))
  const [saving, setSaving] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)
  const [confirmingDelete, setConfirmingDelete] = createSignal(false)

  const fields = () => ({
    year: props.year,
    vehicle: vehicle().trim(),
    placedInService: placed(),
    odometerStart: odoStart(),
    odometerEnd: odoEnd(),
    commutingMiles: commuting(),
    availableOffDuty: offDuty(),
    otherVehicle: otherVehicle(),
    hasEvidence: hasEvidence(),
    evidenceWritten: hasEvidence() === YES ? written() : '',
    notes: notes().trim(),
  })

  const problems = () => vehicleProblems(fields(), todayISO())
  const figures = () => partIV(fields(), props.trips?.miles ?? 0)
  const canSave = () => online() && state.signedIn

  // Whether closing would throw away something typed (or changed, when editing).
  const dirty = () => {
    if (saving() || deleting()) return false
    const f = fields()
    return Object.keys(f).some((k) => text(f[k]) !== text(k === 'year' ? props.year : initial[k]))
  }

  async function handleSave() {
    if (saving() || problems().length > 0 || !canSave()) return
    setSaving(true)
    try {
      const saved = await saveVehicleRecord(props.business, fields(), props.record, { id: newId })
      showToast(isEdit ? 'Vehicle details updated' : 'Vehicle details saved')
      props.onSaved(saved)
    } catch (err) {
      showToast(`Couldn’t save: ${err.message}`, 'error')
      setSaving(false)
    }
  }

  async function performDelete() {
    setDeleting(true)
    try {
      await deleteVehicleRecord(props.business, props.record)
    } catch (err) {
      setDeleting(false)
      throw new Error(`Couldn’t delete: ${err.message}`, { cause: err })
    }
    showToast('Vehicle details deleted')
    props.onDeleted()
  }

  return (
    <Sheet
      title={`${props.year} vehicle details · ${props.business.name}`}
      dirty={dirty()}
      onClose={props.onClose}
    >
      <p class="form-note">
        <Icon name="info" />
        <span>
          If you claim the standard mileage rate, Schedule C (Part IV) asks about your vehicle each
          year. Your trips already give the business miles
          {props.trips?.trips
            ? ` — ${formatMiles(props.trips.miles)} over ${props.trips.trips} ${props.trips.trips === 1 ? 'trip' : 'trips'} this year`
            : ''}
          ; this is the rest.
        </span>
      </p>

      <div class="field">
        <FieldLabel for="vehicle-name">Vehicle</FieldLabel>
        <input
          id="vehicle-name"
          type="text"
          placeholder="e.g. Honda CR-V — the same name you use on trips"
          value={vehicle()}
          onInput={(e) => setVehicle(e.target.value)}
        />
      </div>

      <div class="field">
        <FieldLabel
          for="vehicle-placed"
          hint={
            <InfoHint
              title="date placed in service"
              href="https://www.irs.gov/instructions/i1040sc"
            >
              Line 43 asks when you first used the vehicle for business — not necessarily when you
              bought it. If you owned it before the business started using it, it’s the day that
              began. It stays the same every year.
            </InfoHint>
          }
        >
          Placed in service for business
        </FieldLabel>
        <input
          id="vehicle-placed"
          type="date"
          value={placed()}
          onInput={(e) => setPlaced(e.target.value)}
        />
      </div>

      <div class="field-row">
        <NumberField
          id="vehicle-odo-start"
          label="Odometer, start of year"
          decimals={1}
          value={odoStart()}
          onInput={setOdoStart}
          onCommit={setOdoStart}
          hint={
            <InfoHint
              title="the year’s total miles"
              href="https://www.irs.gov/instructions/i1040sc"
            >
              Line 44 asks how many of all the miles you drove the vehicle this year were business,
              commuting and other. The total comes from the odometer: its reading on January 1 (or
              the day you first used it for business, if that was later) and on December 31. Note
              them as you reach them — a photo of the dashboard does it.
            </InfoHint>
          }
        />
        <NumberField
          id="vehicle-odo-end"
          label="Odometer, end of year"
          decimals={1}
          value={odoEnd()}
          onInput={setOdoEnd}
          onCommit={setOdoEnd}
        />
      </div>

      <NumberField
        id="vehicle-commuting"
        label="Commuting miles"
        suffix="mi"
        decimals={1}
        value={commuting()}
        onInput={setCommuting}
        onCommit={setCommuting}
        hint={
          <InfoHint title="commuting miles" href="https://www.irs.gov/publications/p463">
            Driving between home and your regular workplace is commuting, and it isn’t deductible.
            It isn’t commuting to go to a temporary work location in the same business, to a
            temporary location outside the area where you live and work, or — when your home is your
            principal place of business — to another work location. Enter 0 if none of your driving
            was commuting.
          </InfoHint>
        }
      />

      <Show when={figures().totalMiles !== null}>
        <p class="computed-amount">
          {formatMiles(figures().totalMiles)} driven · {formatMiles(figures().businessMiles)}{' '}
          business · {formatMiles(figures().commutingMiles ?? 0)} commuting ·{' '}
          <strong>{formatMiles(Math.max(0, figures().otherMiles ?? 0))} other</strong>
        </p>
      </Show>
      <Show when={figures().problems.length > 0}>
        <p class="field-error" role="alert">
          {figures().problems[0]}
        </p>
      </Show>

      <ChipGroup
        label="Available for personal use in off-duty hours?"
        options={YES_NO}
        value={offDuty()}
        onChange={setOffDuty}
        hint={
          <InfoHint title="personal use" href="https://www.irs.gov/instructions/i1040sc">
            Line 45. If you could use the vehicle for yourself when you weren’t working, say Yes —
            which is the usual answer for a car a sole proprietor also drives day to day.
          </InfoHint>
        }
      />
      <ChipGroup
        label="Another vehicle available for personal use?"
        options={YES_NO}
        value={otherVehicle()}
        onChange={setOtherVehicle}
        hint={
          <InfoHint title="another vehicle" href="https://www.irs.gov/instructions/i1040sc">
            Line 46 asks whether you (or your spouse) have another vehicle you could use for
            personal driving. It helps show how much of this one’s use was for the business.
          </InfoHint>
        }
      />
      <ChipGroup
        label="Evidence to support the deduction?"
        options={YES_NO}
        value={hasEvidence()}
        onChange={setHasEvidence}
        hint={
          <InfoHint title="evidence" href="https://www.irs.gov/publications/p463">
            Line 47. The IRS expects a log of each business use — the date, where, why and the miles
            — kept at or near the time. Trips logged here are that. “Written” covers a log kept on
            paper or on a computer.
          </InfoHint>
        }
      />
      <Show when={hasEvidence() === YES}>
        <ChipGroup
          label="Is the evidence written?"
          options={YES_NO}
          value={written()}
          onChange={setWritten}
        />
      </Show>

      <div class="field">
        <FieldLabel for="vehicle-notes">Notes (optional)</FieldLabel>
        <input
          id="vehicle-notes"
          type="text"
          value={notes()}
          onInput={(e) => setNotes(e.target.value)}
        />
      </div>

      <Show when={problems().length > 0}>
        <p class="field-error" role="alert">
          {problems()[0]}
        </p>
      </Show>
      <Show when={!canSave()}>
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>Saving needs a connection and a Google sign-in. What you’ve typed stays here.</span>
        </p>
      </Show>

      <button
        class="btn btn-primary btn-block"
        type="button"
        disabled={saving() || problems().length > 0 || !canSave()}
        onClick={handleSave}
      >
        {saving() ? 'Saving…' : isEdit ? 'Save changes' : 'Save vehicle details'}
      </button>

      <Show when={isEdit}>
        <button
          class="btn btn-danger-outline btn-block"
          type="button"
          disabled={deleting() || !canSave()}
          onClick={() => setConfirmingDelete(true)}
        >
          {deleting() ? 'Deleting…' : 'Delete these details'}
        </button>
      </Show>

      <Show when={confirmingDelete()}>
        <ConfirmDialog
          title={`Delete the ${props.year} details for ${props.record.fields.vehicle || 'this vehicle'}?`}
          tone="danger"
          confirmLabel="Delete details"
          busyLabel="Deleting…"
          onConfirm={performDelete}
          onClose={() => setConfirmingDelete(false)}
        >
          <p>
            This removes the row from the Vehicles tab of your Sheet. Your trips aren’t touched, and
            you can enter these details again. Google Sheets’ version history can also bring the row
            back.
          </p>
        </ConfirmDialog>
      </Show>
    </Sheet>
  )
}
