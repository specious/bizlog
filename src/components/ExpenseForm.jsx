import { createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import ConfirmDelete from './ConfirmDelete.jsx'
import ChipGroup from './ChipGroup.jsx'
import AttachmentTray from './AttachmentTray.jsx'
import NumberField from './NumberField.jsx'
import FieldLabel from './FieldLabel.jsx'
import InfoHint from './InfoHint.jsx'
import DuplicateDialog from './DuplicateDialog.jsx'
import DraftNotice from './DraftNotice.jsx'
import NoReceiptReason from './NoReceiptReason.jsx'
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from '../lib/categories.js'
import { formatMoney, todayISO } from '../lib/format.js'
import { enqueueEntry, updateQueuedEntry, deleteQueuedEntry } from '../lib/outbox.js'
import { localFilesOf } from '../lib/entry-files.js'
import { entryEvidenceUrl, trashEvidence } from '../lib/evidence.js'
import { updateLedgerEntry, deleteLedgerEntry } from '../lib/ledger.js'
import { online, showToast, state } from '../lib/store.js'
import { shortId } from '../lib/id.js'
import { createDraftSaver, isEmptyDraft } from '../lib/drafts.js'
import { checkForDuplicates } from '../lib/known-entries.js'
import { queueDelete, queueUpdate } from '../lib/pending-edits.js'
import { reasonFrom, receiptRule, stateFrom } from '../lib/receipts.js'

const LAST_PAYMENT_KEY = 'bizlog.lastPaymentMethod'

// Remembering the last payment method is a nicety. It must never stand
// between someone and saving an expense, so a storage that refuses is ignored.
function lastPaymentMethod() {
  try {
    return localStorage.getItem(LAST_PAYMENT_KEY)
  } catch {
    return null
  }
}

function rememberPaymentMethod(id) {
  try {
    localStorage.setItem(LAST_PAYMENT_KEY, id)
  } catch {
    // Not remembered; the next expense starts on the default.
  }
}

//
// Doubles as both the quick-capture form (no `entry` prop — the everyday
// path, offline-safe, goes through the local outbox) and the Ledger's
// edit form (`entry` provided — requires being online, writes straight
// to the existing Sheet row). Same fields, same validation, same
// component either way, so editing something never feels like a
// different, lesser-supported app bolted onto the side of the real one.
//
export default function ExpenseForm(props) {
  // Editing either a row already in the Sheet (`entry`, from the Ledger or
  // an entry that has synced) or an entry still waiting on this device
  // (`queued`).
  const isEdit = Boolean(props.entry || props.queued)
  // Once an entry's files are in Drive (a sync got that far and then
  // failed), replacing them here would leave the uploaded ones orphaned.
  const filesLocked = Boolean(props.queued?.evidenceUrl)
  const initial = (props.entry ?? props.queued)?.fields

  // A new entry comes back as the person left it if the page was lost while
  // they were filling it in (see drafts.js); an edit starts from the entry.
  const [draft, setDraft] = createSignal(isEdit ? null : (props.draft ?? null))
  const d = draft()?.data
  const saver = isEdit ? null : createDraftSaver(props.business.id, 'expense')

  const initialPaymentId = initial
    ? PAYMENT_METHODS.find((m) => m.label === initial.paymentMethod)?.id || 'card'
    : d?.paymentMethod || lastPaymentMethod() || 'card'

  const [amount, setAmount] = createSignal(initial ? String(initial.amount) : (d?.amount ?? ''))
  const [vendor, setVendor] = createSignal(initial?.vendor || d?.vendor || '')
  const [category, setCategory] = createSignal(
    initial?.category || d?.category || EXPENSE_CATEGORIES[0],
  )
  const [paymentMethod, setPaymentMethod] = createSignal(initialPaymentId)
  // A date nobody picked is "today", so a draft from yesterday doesn't carry
  // yesterday's date into an entry that is being logged now.
  const [dateTouched, setDateTouched] = createSignal(Boolean(d?.dateTouched))
  const [date, setDate] = createSignal(initial?.date || (d?.dateTouched ? d.date : todayISO()))
  const [description, setDescription] = createSignal(initial?.description || d?.description || '')
  const [notes, setNotes] = createSignal(initial?.notes || d?.notes || '')
  // Why there's no receipt, when the person says so (see NoReceiptReason).
  const initialReason = stateFrom(initial?.noReceiptReason)
  const [excusing, setExcusing] = createSignal(Boolean(initial?.noReceiptReason || d?.excusing))
  const [reasonChoice, setReasonChoice] = createSignal(d?.reasonChoice ?? initialReason.choice)
  const [otherReason, setOtherReason] = createSignal(d?.otherReason ?? initialReason.other)
  const [files, setFiles] = createSignal([])
  // Remounts the tray for "Start over", which can't clear it from outside.
  const [trayKey, setTrayKey] = createSignal(0)
  const [attachBusy, setAttachBusy] = createSignal(false)
  const [saving, setSaving] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)
  const [confirmingDelete, setConfirmingDelete] = createSignal(false)
  // What an entry that looks like this one turned up (see askAboutDuplicates),
  // and whether the person has already said to go ahead regardless.
  const [duplicates, setDuplicates] = createSignal(null)
  const [dupAcknowledged, setDupAcknowledged] = createSignal(false)

  // An entry in the Sheet is changed from here only when the Sheet can be
  // reached; otherwise — or when the form was opened from this device's own
  // record rather than the Sheet's row (`entry.offline`) — the change is kept
  // and sent later (see pending-edits.js).
  const changeLater = () => Boolean(props.entry?.offline) || !(online() && state.signedIn)
  const ownId = () => props.entry?.id ?? (props.queued ? shortId(props.queued.id) : undefined)

  // What's saved as the reason: only while a receipt is still wanted and
  // missing. Attaching one, or lowering the amount below the line, makes it moot.
  const noReceiptReason = () =>
    receiptNeeded() && excusing() ? reasonFrom(reasonChoice(), otherReason()) : ''
  // The person opened "I don't have a receipt" but hasn't said why yet.
  const reasonIncomplete = () => receiptNeeded() && excusing() && noReceiptReason() === ''

  const valid = () => Number(amount()) > 0 && vendor().trim().length > 0 && !reasonIncomplete()

  // Whether there's anything here that closing would throw away: something
  // typed or attached, or, when editing, anything changed. Not while saving or
  // deleting — by then it's being kept, or is going.
  const dirty = () => {
    if (saving() || deleting()) return false
    if (files().length > 0) return true
    const typed =
      amount() !== (initial ? String(initial.amount) : '') ||
      vendor() !== (initial?.vendor || '') ||
      description() !== (initial?.description || '') ||
      notes() !== (initial?.notes || '') ||
      noReceiptReason() !== (initial?.noReceiptReason || '')
    return (
      typed ||
      (isEdit &&
        (category() !== (initial.category || EXPENSE_CATEGORIES[0]) ||
          paymentMethod() !== initialPaymentId ||
          date() !== initial.date))
    )
  }

  // Whether the IRS's receipt rule applies to what's typed so far, and nothing
  // is attached to meet it. A prompt, never a blocker: the receipt can come later.
  const hasAttachment = () =>
    files().length > 0 ||
    Boolean(props.entry?.hasEvidence || props.entry?.evidenceUrl || props.queued?.evidenceUrl)
  const receiptNeeded = () =>
    hasAttachment()
      ? null
      : receiptRule({
          vendor: vendor(),
          description: description(),
          notes: notes(),
          amount: amount(),
        })

  // What's typed is kept on this device as it goes (see drafts.js).
  const snapshot = () => ({
    data: {
      amount: amount(),
      vendor: vendor(),
      category: category(),
      paymentMethod: paymentMethod(),
      date: date(),
      dateTouched: dateTouched(),
      description: description(),
      notes: notes(),
      excusing: excusing(),
      reasonChoice: reasonChoice(),
      otherReason: otherReason(),
    },
    files: files(),
    empty: isEmptyDraft(
      {
        amount: amount(),
        vendor: vendor(),
        description: description(),
        notes: notes(),
        reason: reasonFrom(reasonChoice(), otherReason()),
      },
      files(),
    ),
  })
  if (saver) {
    createEffect(() => {
      const next = snapshot()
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
    setAmount('')
    setVendor('')
    setCategory(EXPENSE_CATEGORIES[0])
    setPaymentMethod(lastPaymentMethod() || 'card')
    setDateTouched(false)
    setDate(todayISO())
    setDescription('')
    setNotes('')
    setExcusing(false)
    setReasonChoice('')
    setOtherReason('')
    setFiles([])
    setTrayKey((k) => k + 1)
  }

  // Closing is only ever reached once the person has chosen to throw away
  // what's in the form (or there's nothing in it): the draft goes too.
  function close() {
    saver?.clear()
    props.onClose()
  }

  // Date, vendor or amount changed from how the entry was opened — the only
  // edits that could make it a double of something else.
  const keyFieldsChanged = (fields) =>
    !initial ||
    fields.vendor !== (initial.vendor || '') ||
    fields.date !== initial.date ||
    Number(fields.amount) !== Number(initial.amount)

  // True if something looks like this entry and the person should be asked.
  async function askAboutDuplicates(fields) {
    if (dupAcknowledged() || !keyFieldsChanged(fields)) return false
    const found = await checkForDuplicates(
      props.business,
      { type: 'expense', fields },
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
      vendor: vendor().trim(),
      amount: amount(),
      category: category(),
      paymentMethod:
        PAYMENT_METHODS.find((m) => m.id === paymentMethod())?.label || paymentMethod(),
      description: description().trim(),
      notes: notes().trim(),
      noReceiptReason: noReceiptReason(),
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
          showToast('Expense updated')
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
          showToast('Expense updated')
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
      await enqueueEntry({ businessId: props.business.id, type: 'expense', fields, files: files() })
    } catch (err) {
      saveFailed(err)
      return
    }
    await saver.clear()
    rememberPaymentMethod(paymentMethod())
    showToast(`Logged ${formatMoney(amount())} · ${vendor()}`)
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
          await trashEvidence(props.business, { type: 'expense', evidenceUrl: driveLink() })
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
          ? 'Expense deleted — its files are in the Drive trash'
          : 'Expense deleted',
    )
    props.onDeleted({ queued })
  }

  return (
    <Sheet
      title={
        isEdit ? `Edit expense · ${props.business.name}` : `Log expense · ${props.business.name}`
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
        id="expense-amount"
        label="Amount"
        prefix="$"
        decimals={2}
        large
        placeholder="0.00"
        value={amount()}
        onInput={setAmount}
        autofocus={!isEdit}
      />

      <div class="field">
        <FieldLabel for="expense-vendor">Vendor / payee</FieldLabel>
        <input
          id="expense-vendor"
          type="text"
          placeholder="e.g. office supply store, or a private seller"
          value={vendor()}
          onInput={(e) => setVendor(e.target.value)}
        />
      </div>

      <ChipGroup
        label="Category"
        options={EXPENSE_CATEGORIES}
        value={category()}
        onChange={setCategory}
        hint={
          <InfoHint title="expense categories" href="https://www.irs.gov/instructions/i1040sc">
            These mirror the expense categories on Schedule C (Form 1040), Part II — the form most
            sole proprietors use to report business expenses.
          </InfoHint>
        }
      />
      <ChipGroup
        label="Paid with"
        options={PAYMENT_METHODS}
        value={paymentMethod()}
        onChange={setPaymentMethod}
      />

      <div class="field">
        <FieldLabel for="expense-date">Date</FieldLabel>
        <input
          id="expense-date"
          type="date"
          value={date()}
          onInput={(e) => {
            setDateTouched(true)
            setDate(e.target.value)
          }}
        />
      </div>

      <div class="field">
        <FieldLabel
          for="expense-purpose"
          hint={
            <InfoHint title="business purpose" href="https://www.irs.gov/taxtopics/tc305">
              The IRS expects the business purpose documented at or near the time of the expense,
              not reconstructed later from memory. A short, specific phrase is enough.
            </InfoHint>
          }
        >
          Business purpose
        </FieldLabel>
        <input
          id="expense-purpose"
          type="text"
          placeholder="e.g. materials for a client job"
          value={description()}
          onInput={(e) => setDescription(e.target.value)}
        />
      </div>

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
              label="Receipt / evidence"
              onChange={setFiles}
              onBusyChange={setAttachBusy}
              existingUrl={props.entry?.evidenceUrl}
              initialFiles={props.queued ? localFilesOf(props.queued) : draft()?.files}
              hint={
                <InfoHint title="receipt requirements" href="https://www.irs.gov/publications/p463">
                  Documentary evidence (a receipt) is required for lodging of any amount, and for
                  other expenses of $75 or more. Below that, a contemporaneous note is generally
                  sufficient on its own — but a photo helps most exactly where a formal receipt is
                  least likely: cash or private-party purchases.
                </InfoHint>
              }
            />
          )}
        </For>
      </Show>

      <Show when={receiptNeeded()}>
        <NoReceiptReason
          rule={receiptNeeded()}
          excusing={excusing()}
          choice={reasonChoice()}
          other={otherReason()}
          onExcusing={setExcusing}
          onChoice={setReasonChoice}
          onOther={setOtherReason}
        />
      </Show>

      <Show when={props.entry?.offline && props.entry.hasEvidence && !props.entry.evidenceUrl}>
        <p class="att-hint">
          This entry has files in Drive, which can’t be shown offline. Files you add here are put
          with them.
        </p>
      </Show>

      <div class="field">
        <FieldLabel for="expense-notes">Notes (optional)</FieldLabel>
        <input
          id="expense-notes"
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
              : 'Save expense'}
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
          noun="expense"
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
          noun="expense"
          business={props.business}
          type={'expense'}
          evidenceUrl={driveLink()}
          onConfirm={performDelete}
          onClose={() => setConfirmingDelete(false)}
        />
      </Show>
    </Sheet>
  )
}
