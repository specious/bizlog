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
import { todayISO, formatMiles, formatMoney } from '../lib/format.js'
import { mileageRateFor, mileageRateStatus } from '../lib/mileage-rate.js'
import { dollars, tripCents } from '../lib/money.js'
import { enqueueEntry, updateQueuedEntry, deleteQueuedEntry } from '../lib/outbox.js'
import { localFilesOf } from '../lib/entry-files.js'
import { entryEvidenceUrl, trashEvidence } from '../lib/evidence.js'
import { updateLedgerEntry, deleteLedgerEntry } from '../lib/ledger.js'
import { online, showToast, state } from '../lib/store.js'
import { shortId } from '../lib/id.js'
import { createDraftSaver, isEmptyDraft } from '../lib/drafts.js'
import { checkForDuplicates } from '../lib/known-entries.js'
import { queueDelete, queueUpdate } from '../lib/pending-edits.js'

//
// Doubles as both the quick-capture form (no `entry` prop, offline-safe,
// goes through the local outbox) and the Ledger's edit form (`entry`
// provided, requires being online, writes straight to the existing Sheet
// row) — see the matching comment in ExpenseForm.jsx.
//
export default function TripForm(props) {
  // Editing either a row already in the Sheet (`entry`, from the Ledger or
  // an entry that has synced) or an entry still waiting on this device
  // (`queued`).
  const isEdit = Boolean(props.entry || props.queued)
  // Once an entry's files are in Drive (a sync got that far and then
  // failed), replacing them here would leave the uploaded ones orphaned.
  const filesLocked = Boolean(props.queued?.evidenceUrl)
  const initial = (props.entry ?? props.queued)?.fields

  // A new trip comes back as the person left it if the page was lost while
  // they were filling it in (see drafts.js); an edit starts from the entry.
  const [draft, setDraft] = createSignal(isEdit ? null : (props.draft ?? null))
  const d = draft()?.data
  const saver = isEdit ? null : createDraftSaver(props.business.id, 'trip')

  // A date nobody picked is "today", so a draft from yesterday doesn't carry
  // yesterday's date (and rate) into a trip that is being logged now.
  const [dateTouched, setDateTouched] = createSignal(Boolean(d?.dateTouched))
  const [date, setDate] = createSignal(initial?.date || (d?.dateTouched ? d.date : todayISO()))
  const [from, setFrom] = createSignal(initial?.from || d?.from || '')
  const [to, setTo] = createSignal(initial?.to || d?.to || '')
  const [purpose, setPurpose] = createSignal(initial?.purpose || d?.purpose || '')
  const [miles, setMiles] = createSignal(initial ? String(initial.miles) : (d?.miles ?? ''))
  const [rate, setRate] = createSignal(
    String(initial?.rate ?? (d?.rateTouched ? d.rate : mileageRateFor(todayISO()))),
  )
  // Editing loads a rate that was correct for its own date, which the
  // date-based effect below must never silently overwrite just because
  // the entry also happens to have a date — so edit mode starts as if
  // the rate had already been manually confirmed.
  const [rateTouched, setRateTouched] = createSignal(isEdit || Boolean(d?.rateTouched))
  const [notes, setNotes] = createSignal(initial?.notes || d?.notes || '')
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

  const rateKnown = () => mileageRateStatus(date()).known
  const amount = () => dollars(tripCents({ miles: miles(), rate: rate() }))
  const valid = () => Number(miles()) > 0 && from().trim().length > 0 && to().trim().length > 0

  // Whether closing would throw something away — see ExpenseForm.
  const dirty = () => {
    if (saving() || deleting()) return false
    if (files().length > 0) return true
    return (
      from() !== (initial?.from || '') ||
      to() !== (initial?.to || '') ||
      purpose() !== (initial?.purpose || '') ||
      miles() !== (initial ? String(initial.miles) : '') ||
      notes() !== (initial?.notes || '') ||
      (isEdit && (date() !== initial.date || rate() !== String(initial.rate)))
    )
  }

  // What's typed is kept on this device as it goes (see drafts.js).
  if (saver) {
    createEffect(() => {
      const next = {
        data: {
          date: date(),
          dateTouched: dateTouched(),
          from: from(),
          to: to(),
          purpose: purpose(),
          miles: miles(),
          rate: rate(),
          rateTouched: rateTouched(),
          notes: notes(),
        },
        files: files(),
        empty: isEmptyDraft(
          { from: from(), to: to(), purpose: purpose(), miles: miles(), notes: notes() },
          files(),
        ),
      }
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
    setFiles([])
    setTrayKey((k) => k + 1)
  }

  // Closing is only ever reached once the person has chosen to throw away
  // what's in the form (or there's nothing in it): the draft goes too.
  function close() {
    saver?.clear()
    props.onClose()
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
    await saver.clear()
    showToast(`Logged ${formatMiles(miles())} · ${formatMoney(amount())}`)
    setSaving(false)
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
        isEdit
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
              have a specific reason to override it.
            </InfoHint>
          }
        />
      </div>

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
              initialFiles={props.queued ? localFilesOf(props.queued) : draft()?.files}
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

      <button
        class="btn btn-primary btn-block"
        disabled={!valid() || saving() || attachBusy()}
        onClick={handleSave}
        type="button"
      >
        {saving()
          ? 'Saving…'
          : attachBusy()
            ? 'Preparing files…'
            : isEdit
              ? 'Save changes'
              : 'Save mileage trip'}
      </button>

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
