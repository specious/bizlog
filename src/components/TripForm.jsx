import { createSignal, createEffect, For, onCleanup, onMount, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import ConfirmDelete from './ConfirmDelete.jsx'
import AttachmentTray from './AttachmentTray.jsx'
import NumberField from './NumberField.jsx'
import FieldLabel from './FieldLabel.jsx'
import InfoHint from './InfoHint.jsx'
import Icon from './Icon.jsx'
import DuplicateDialog from './DuplicateDialog.jsx'
import DraftNotice from './DraftNotice.jsx'
import LateNote from './LateNote.jsx'
import CatchUpBanner from './CatchUpBanner.jsx'
import CatchUpActions from './CatchUpActions.jsx'
import SaveBar from './SaveBar.jsx'
import { todayISO, figureText, formatMiles, formatMoney } from '../lib/format.js'
import { anythingEntered, listInWords, missingBasics } from '../lib/completeness.js'
import { mileageRateFor, mileageRateStatus } from '../lib/mileage-rate.js'
import { dollars, tripCents } from '../lib/money.js'
import { enqueueEntry, updateQueuedEntry, deleteQueuedEntry } from '../lib/outbox.js'
import { filesDiffer, localFilesOf } from '../lib/entry-files.js'
import { entryEvidenceUrl, trashEvidence } from '../lib/evidence.js'
import { updateLedgerEntry, deleteLedgerEntry } from '../lib/ledger.js'
import { online, showToast, state } from '../lib/store.js'
import { shortId } from '../lib/id.js'
import { createDraftSaver } from '../lib/drafts.js'
import { checkForDuplicates } from '../lib/known-entries.js'
import { queueDelete, queueUpdate } from '../lib/pending-edits.js'
import { milesDisagree, odometerMiles, odometerProblem } from '../lib/mileage-log.js'
import { knownVehicles, lastVehicle, rememberVehicle } from '../lib/vehicles.js'

// An odometer reading as the form holds it: text, empty when there isn't one.
const readingText = (v) => (v === '' || v === undefined || v === null ? '' : String(v))

//
// Doubles as both the quick-capture form (no `entry` prop, offline-safe,
// goes through the local outbox) and the Ledger's edit form (`entry`
// provided, requires being online, writes straight to the existing Sheet
// row) — see the matching comment in ExpenseForm.jsx, which also says how a card
// from Catch up (`prefill` and `catchUp`) is opened: the same here.
//
export default function TripForm(props) {
  // Editing either a row already in the Sheet (`entry`, from the Ledger or
  // an entry that has synced) or an entry still waiting on this device
  // (`queued`).
  const isEdit = Boolean(props.entry || props.queued)
  // Once an entry's files are in Drive (a sync got that far and then
  // failed), replacing them here would leave the uploaded ones orphaned.
  const filesLocked = Boolean(props.queued?.evidenceUrl)
  // The files an entry still on this device already has, which the tray starts
  // out holding: having them there is not a change.
  const openedWith = props.queued && !filesLocked ? localFilesOf(props.queued) : []
  const initial = (props.entry ?? props.queued)?.fields

  // A new trip comes back as the person left it if the page was lost while
  // they were filling it in (see drafts.js); an edit starts from the entry.
  const catchUp = props.catchUp
  const [draft, setDraft] = createSignal(isEdit || props.prefill ? null : (props.draft ?? null))
  const d = (props.prefill ?? draft())?.data
  const saver = isEdit ? null : (catchUp?.saver ?? createDraftSaver(props.business.id, 'trip'))

  // A date nobody picked is "today", so a draft from yesterday doesn't carry
  // yesterday's date (and rate) into a trip that is being logged now.
  const [dateTouched, setDateTouched] = createSignal(Boolean(d?.dateTouched))
  const [date, setDate] = createSignal(initial?.date || (d?.dateTouched ? d.date : todayISO()))
  const [from, setFrom] = createSignal(initial?.from || d?.from || '')
  const [to, setTo] = createSignal(initial?.to || d?.to || '')
  const [purpose, setPurpose] = createSignal(initial?.purpose || d?.purpose || '')
  const [miles, setMiles] = createSignal(initial ? figureText(initial.miles) : (d?.miles ?? ''))
  const [rate, setRate] = createSignal(
    String(initial?.rate ?? (d?.rateTouched ? d.rate : mileageRateFor(todayISO()))),
  )
  // Editing loads a rate that was correct for its own date, which the
  // date-based effect below must never silently overwrite just because
  // the entry also happens to have a date — so edit mode starts as if
  // the rate had already been manually confirmed.
  const [rateTouched, setRateTouched] = createSignal(isEdit || Boolean(d?.rateTouched))
  const [notes, setNotes] = createSignal(initial?.notes || d?.notes || '')
  // Which car, and its odometer at each end (see mileage-log.js). A new trip
  // starts on the car used last.
  const blankVehicle = isEdit ? '' : lastVehicle()
  const [vehicle, setVehicle] = createSignal(initial?.vehicle ?? d?.vehicle ?? blankVehicle)
  const [odoStart, setOdoStart] = createSignal(
    readingText(initial?.odometerStart ?? d?.odometerStart),
  )
  const [odoEnd, setOdoEnd] = createSignal(readingText(initial?.odometerEnd ?? d?.odometerEnd))
  // Miles follow the two readings until the person types their own. A trip saved
  // with only its starting reading still has no miles of its own, so adding the
  // ending one later works them out.
  const [milesTouched, setMilesTouched] = createSignal(
    isEdit ? Number(initial.miles) > 0 : Boolean(d?.milesTouched),
  )
  const [files, setFiles] = createSignal([])
  // Remounts the tray for "Start over", which can't clear it from outside.
  const [trayKey, setTrayKey] = createSignal(0)
  const [attachBusy, setAttachBusy] = createSignal(false)
  const [saving, setSaving] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)
  const [confirmingDelete, setConfirmingDelete] = createSignal(false)
  // What an entry that looks like this one turned up, and whether the person
  // has already said to go ahead regardless — see ExpenseForm.
  const [duplicates, setDuplicates] = createSignal(null)
  const [dupAcknowledged, setDupAcknowledged] = createSignal(false)

  const changeLater = () => Boolean(props.entry?.offline) || !(online() && state.signedIn)
  const ownId = () => props.entry?.id ?? (props.queued ? shortId(props.queued.id) : undefined)

  createEffect(() => {
    if (!rateTouched()) setRate(String(mileageRateFor(date())))
  })

  createEffect(() => {
    const fromOdometer = odometerMiles(odoStart(), odoEnd())
    if (fromOdometer !== null && !milesTouched()) setMiles(String(fromOdometer))
  })
  const odoProblem = () => odometerProblem(odoStart(), odoEnd())

  const rateKnown = () => mileageRateStatus(date()).known
  const amount = () => dollars(tripCents({ miles: miles(), rate: rate() }))
  // Anything typed, attached or chosen (see ExpenseForm).
  const started = () =>
    anythingEntered([
      miles(),
      from(),
      to(),
      purpose(),
      notes(),
      odoStart(),
      odoEnd(),
      vehicle().trim() !== blankVehicle.trim(),
      dateTouched(),
      rateTouched(),
      files().length > 0,
    ])

  // Why this can't be saved as it stands, or null.
  const blocker = () => {
    if (!isEdit && !started()) {
      return 'Enter anything (miles, a place, an odometer reading) and you can save it. The rest can wait.'
    }
    if (date() === '') return 'Enter the date to save this.'
    return odoProblem()
  }
  const valid = () => !blocker()

  // What could still be filled in, said beside a button that can be pressed.
  const later = () => {
    const missing = missingBasics({
      type: 'mileage',
      fields: { miles: miles(), from: from(), to: to(), date: date() },
    })
    return missing.length > 0 && !isEdit
      ? `You can save now and add the ${listInWords(missing)} later.`
      : null
  }

  // Whether closing would throw something away — see ExpenseForm.
  const dirty = () => {
    if (saving() || deleting() || catchUp) return false
    if (!isEdit) return started()
    if (!filesLocked && filesDiffer(files(), openedWith)) return true
    return (
      from() !== (initial.from || '') ||
      to() !== (initial.to || '') ||
      purpose() !== (initial.purpose || '') ||
      miles() !== figureText(initial.miles) ||
      notes() !== (initial.notes || '') ||
      vehicle().trim() !== (initial.vehicle || '') ||
      odoStart() !== readingText(initial.odometerStart) ||
      odoEnd() !== readingText(initial.odometerEnd) ||
      date() !== initial.date ||
      rate() !== String(initial.rate)
    )
  }

  // What's typed so far, in the shape a draft (or a Catch up card) keeps.
  const typedData = () => ({
    date: date(),
    dateTouched: dateTouched(),
    from: from(),
    to: to(),
    purpose: purpose(),
    miles: miles(),
    rate: rate(),
    rateTouched: rateTouched(),
    notes: notes(),
    vehicle: vehicle(),
    odometerStart: odoStart(),
    odometerEnd: odoEnd(),
    milesTouched: milesTouched(),
  })

  // What's typed is kept on this device as it goes (see drafts.js).
  if (saver) {
    createEffect(() => {
      const next = { data: typedData(), files: files(), empty: !started() }
      if (!saving()) saver.save(next)
    })
    // The last chance to write before a phone may discard the page.
    const flush = () => document.visibilityState !== 'visible' && saver.flush()
    onMount(() => {
      document.addEventListener('visibilitychange', flush)
      window.addEventListener('pagehide', saver.flush)
    })
    onCleanup(() => {
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('pagehide', saver.flush)
      saver.flush()
    })
  }

  // Back to a blank form, keeping nothing.
  async function startOver() {
    await saver.clear()
    saver.resume()
    setDraft(null)
    setDateTouched(false)
    setDate(todayISO())
    setFrom('')
    setTo('')
    setPurpose('')
    setMiles('')
    setRateTouched(false)
    setRate(String(mileageRateFor(todayISO())))
    setNotes('')
    setVehicle(lastVehicle())
    setOdoStart('')
    setOdoEnd('')
    setMilesTouched(false)
    setFiles([])
    setTrayKey((k) => k + 1)
  }

  // Closing is only ever reached once the person has chosen to throw away
  // what's in the form (or there's nothing in it): the draft goes too.
  function keepCard() {
    saver.save({ data: typedData(), files: files() })
    return saver.flush()
  }

  function close() {
    if (!catchUp) saver?.clear()
    else if (!saving()) catchUp.onKeep(keepCard())
    props.onClose()
  }

  const notNow = () => {
    if (!saving()) catchUp.onNotNow(keepCard())
  }

  // Date, route or distance changed from how the entry was opened.
  const keyFieldsChanged = (fields) =>
    !initial ||
    fields.date !== initial.date ||
    fields.from !== (initial.from || '') ||
    fields.to !== (initial.to || '') ||
    Number(fields.miles) !== Number(initial.miles)

  async function askAboutDuplicates(fields) {
    if (dupAcknowledged() || !keyFieldsChanged(fields)) return false
    const found = await checkForDuplicates(
      props.business,
      { type: 'mileage', fields },
      { files: files(), excludeId: ownId() },
    )
    if (found.length === 0) return false
    setDuplicates(found)
    return true
  }

  // Nothing was saved, and the form still holds everything entered. Say so,
  // and why, rather than leaving "Saving…" on screen — a new entry is the one
  // thing that must never be lost without a word.
  function saveFailed(err) {
    setSaving(false)
    showToast(
      `Couldn't save this on your device — ${err?.message || err}. What you entered is still here; nothing was lost.`,
      'error',
    )
  }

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
      vehicle: vehicle().trim(),
      odometerStart: odoStart(),
      odometerEnd: odoEnd(),
    }

    if (await askAboutDuplicates(fields)) {
      setSaving(false)
      return
    }

    if (isEdit) {
      try {
        if (props.queued) {
          await updateQueuedEntry(props.queued.id, {
            fields,
            files: filesLocked ? undefined : files(),
          })
          showToast('Trip updated')
          props.onSaved()
        } else if (changeLater()) {
          const queued = await queueUpdate({
            businessId: props.business.id,
            entry: props.entry,
            fields,
            files: files(),
          })
          showToast(
            queued
              ? 'Saved on this device — your Sheet is updated when you’re back online'
              : 'Back as it was — nothing to send',
          )
          props.onSaved({
            fields,
            queued: true,
            filesAdded: files().length > 0,
            files: files(),
          })
        } else {
          const saved = await updateLedgerEntry(props.business, props.entry, fields, files())
          showToast('Trip updated')
          props.onSaved({
            fields,
            evidenceUrl: saved.evidenceUrl,
            filesAdded: files().length > 0,
            files: files(),
          })
        }
      } catch (err) {
        showToast(`Couldn't save changes: ${err.message}`, 'error')
      }
      setSaving(false)
      return
    }

    try {
      await enqueueEntry({ businessId: props.business.id, type: 'mileage', fields, files: files() })
    } catch (err) {
      saveFailed(err)
      return
    }
    await saver?.clear()
    rememberVehicle(vehicle())
    const missing = missingBasics({ type: 'mileage', fields })
    showToast(
      missing.length > 0
        ? `Saved — add the ${listInWords(missing)} whenever you like`
        : `Logged ${formatMiles(miles())} · ${formatMoney(amount())}`,
    )
    if (!catchUp) setSaving(false)
    props.onLogged()
  }

  // Where this entry's files are in Drive, if they've got that far.
  const driveLink = () =>
    props.queued ? entryEvidenceUrl(props.queued) : props.entry?.evidenceUrl || null

  // Runs inside the confirmation, which shows whatever it throws.
  async function performDelete({ trashFiles }) {
    setDeleting(true)
    let queued = false
    try {
      if (props.queued) {
        // Files already in Drive (an upload that got further than the row)
        // go first, so a failure leaves the entry there to try again.
        if (trashFiles)
          await trashEvidence(props.business, { type: 'mileage', evidenceUrl: driveLink() })
        await deleteQueuedEntry(props.queued.id)
      } else if (changeLater()) {
        await queueDelete({ businessId: props.business.id, entry: props.entry, trashFiles })
        queued = true
      } else {
        await deleteLedgerEntry(props.business, props.entry, { trashFiles })
      }
    } catch (err) {
      setDeleting(false)
      throw new Error(`Couldn't delete: ${err.message}`, { cause: err })
    }
    showToast(
      queued
        ? 'Marked for deletion — it’s removed from your Sheet when you’re back online'
        : trashFiles
          ? 'Trip deleted — its files are in the Drive trash'
          : 'Trip deleted',
    )
    props.onDeleted({ queued })
  }

  return (
    <Sheet
      title={
        catchUp
          ? catchUp.title
          : isEdit
            ? `Edit mileage trip · ${props.business.name}`
            : `Log mileage trip · ${props.business.name}`
      }
      dirty={dirty()}
      onClose={close}
    >
      <Show when={draft()}>
        <DraftNotice
          updatedAt={draft().updatedAt}
          filesDropped={draft().filesDropped}
          onStartOver={startOver}
        />
      </Show>
      <Show when={catchUp}>
        <CatchUpBanner catchUp={catchUp} />
      </Show>
      <NumberField
        id="trip-miles"
        label="Miles"
        suffix="mi"
        decimals={1}
        large
        placeholder="0"
        value={miles()}
        onInput={(v) => {
          // Clearing the field hands the miles back to the odometer readings.
          setMilesTouched(v !== '')
          setMiles(v)
        }}
        onCommit={setMiles}
        autofocus={!isEdit && !d?.miles}
        hint={
          <InfoHint title="which miles count" href="https://www.irs.gov/publications/p463">
            Business miles are the ones driven for the business: to clients, suppliers or a job
            site, between work locations, to a temporary workplace. Driving between home and your
            regular workplace is commuting and never counts, however far. If your home is your
            principal place of business, the drive from home to another work location does. Gig work
            has no special rule — the same tests apply — so if you’re unsure whether the drive to
            your first pickup counts, ask your tax preparer.
          </InfoHint>
        }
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
              The IRS asks for the date, where you went, why, and the miles for each business use of
              the car, and a record made at the time is the strongest evidence of it. A round trip,
              or one uninterrupted stretch of business driving such as a delivery shift or a route,
              can be logged as a single entry: say what it was, like “DoorDash deliveries, 5–9 pm”.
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
            onInput={(e) => {
              setDateTouched(true)
              setDate(e.target.value)
            }}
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
              have a specific reason to override it. Using it means you can’t also deduct that car’s
              gas, repairs, insurance or depreciation. If you own the car you have to choose it in
              the first year you use the car for business, and it can’t be used for five or more
              cars at once. Parking and tolls are deductible on top: log them as an expense.
            </InfoHint>
          }
        />
      </div>

      <Show when={date() === ''}>
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>Enter the date to save this.</span>
        </p>
      </Show>
      <Show when={!initial && !catchUp}>
        <LateNote
          date={date()}
          evidence="a calendar entry, an invoice or a client’s confirmation of the visit"
        />
      </Show>
      <Show when={catchUp && purpose().trim() === ''}>
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>
            The IRS asks why you made each drive. A few words in Business purpose is enough.
          </span>
        </p>
      </Show>

      <p class="computed-amount">≈ {formatMoney(amount())} deduction</p>

      {/* Only while the rate is the app's own fill-in: once it's been typed
          over, the person has made their choice. */}
      <Show when={!rateKnown() && !rateTouched()}>
        <p class="att-hint" role="note">
          <Icon name="alert" /> Bizlog doesn’t have the IRS’s {date().slice(0, 4)} rate yet, so this
          is the latest one it knows. Check{' '}
          <a
            href="https://www.irs.gov/tax-professionals/standard-mileage-rates"
            target="_blank"
            rel="noopener noreferrer"
          >
            irs.gov
          </a>{' '}
          and change the rate if it has changed.
        </p>
      </Show>

      <details class="more-details" open={Boolean(vehicle() || odoStart() || odoEnd())}>
        <summary>Odometer and vehicle (optional)</summary>
        <div class="field">
          <FieldLabel
            for="trip-vehicle"
            hint={
              <InfoHint
                title="odometer and vehicle records"
                href="https://www.irs.gov/instructions/i1040sc"
              >
                Odometer readings at both ends make a trip’s miles checkable, and the car’s total
                miles for the year, which Schedule C asks you to set your business miles against,
                can only be backed up by readings. Name the vehicle only if you use more than one.
              </InfoHint>
            }
          >
            Vehicle
          </FieldLabel>
          <input
            id="trip-vehicle"
            type="text"
            list="trip-vehicles"
            placeholder="e.g. Honda CR-V"
            value={vehicle()}
            onInput={(e) => setVehicle(e.target.value)}
          />
          <datalist id="trip-vehicles">
            <For each={knownVehicles()}>{(name) => <option value={name} />}</For>
          </datalist>
        </div>
        <div class="field-row">
          <NumberField
            id="trip-odo-start"
            label="Odometer start"
            decimals={1}
            value={odoStart()}
            onInput={setOdoStart}
            onCommit={setOdoStart}
          />
          <NumberField
            id="trip-odo-end"
            label="Odometer end"
            decimals={1}
            value={odoEnd()}
            onInput={setOdoEnd}
            onCommit={setOdoEnd}
          />
        </div>
        <Show when={odoProblem()}>
          <p class="field-error" role="alert">
            {odoProblem()}
          </p>
        </Show>
        <Show when={milesDisagree(miles(), odoStart(), odoEnd())}>
          <p class="form-note" role="note">
            <Icon name="info" />
            <span>
              The readings add up to {formatMiles(odometerMiles(odoStart(), odoEnd()))}, but the
              miles above say {formatMiles(miles())}. Check which is right.
            </span>
          </p>
        </Show>
      </details>

      <Show
        when={!filesLocked}
        fallback={
          <p class="att-hint">
            This entry's files are already uploaded to Drive — change them once it has synced.
          </p>
        }
      >
        <For each={[trayKey()]}>
          {() => (
            <AttachmentTray
              label="Evidence (optional)"
              onChange={setFiles}
              onBusyChange={setAttachBusy}
              existingUrl={props.entry?.evidenceUrl}
              initialFiles={
                props.queued ? localFilesOf(props.queued) : (props.prefill ?? draft())?.files
              }
            />
          )}
        </For>
      </Show>

      <div class="field">
        <FieldLabel for="trip-notes">Notes (optional)</FieldLabel>
        <input
          id="trip-notes"
          type="text"
          value={notes()}
          onInput={(e) => setNotes(e.target.value)}
        />
      </div>

      <SaveBar
        secondary={catchUp && { label: 'Not now', onClick: notNow }}
        blocker={blocker()}
        later={later()}
        busy={saving() || attachBusy()}
        onSave={handleSave}
        label={
          saving()
            ? 'Saving…'
            : attachBusy()
              ? 'Preparing files…'
              : isEdit
                ? 'Save changes'
                : catchUp
                  ? catchUp.saveLabel
                  : 'Save mileage trip'
        }
      />

      <Show when={catchUp}>
        <CatchUpActions catchUp={catchUp} />
      </Show>

      <Show when={isEdit}>
        <button
          class="btn btn-danger-outline btn-block"
          type="button"
          disabled={deleting()}
          onClick={() => setConfirmingDelete(true)}
        >
          {deleting() ? 'Deleting…' : 'Delete entry'}
        </button>
      </Show>

      <Show when={duplicates()}>
        <DuplicateDialog
          matches={duplicates()}
          noun="trip"
          onConfirm={() => {
            setDupAcknowledged(true)
            handleSave()
          }}
          onClose={() => setDuplicates(null)}
        />
      </Show>

      <Show when={confirmingDelete()}>
        <ConfirmDelete
          situation={props.queued ? 'unsent' : changeLater() ? 'queued' : 'in-sheet'}
          noun="trip"
          business={props.business}
          type={'mileage'}
          evidenceUrl={driveLink()}
          onConfirm={performDelete}
          onClose={() => setConfirmingDelete(false)}
        />
      </Show>
    </Sheet>
  )
}
