import { createSignal, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import ConfirmDelete from './ConfirmDelete.jsx'
import ChipGroup from './ChipGroup.jsx'
import AttachmentTray from './AttachmentTray.jsx'
import NumberField from './NumberField.jsx'
import FieldLabel from './FieldLabel.jsx'
import InfoHint from './InfoHint.jsx'
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from '../lib/categories.js'
import { todayISO } from '../lib/format.js'
import { enqueueEntry, updateQueuedEntry, deleteQueuedEntry } from '../lib/outbox.js'
import { localFilesOf } from '../lib/entry-files.js'
import { entryEvidenceUrl, trashEvidence } from '../lib/evidence.js'
import { updateLedgerEntry, deleteLedgerEntry } from '../lib/ledger.js'
import { showToast } from '../lib/store.js'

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
  const initialPaymentId = initial
    ? PAYMENT_METHODS.find((m) => m.label === initial.paymentMethod)?.id || 'card'
    : lastPaymentMethod() || 'card'

  const [amount, setAmount] = createSignal(initial ? String(initial.amount) : '')
  const [vendor, setVendor] = createSignal(initial?.vendor || '')
  const [category, setCategory] = createSignal(initial?.category || EXPENSE_CATEGORIES[0])
  const [paymentMethod, setPaymentMethod] = createSignal(initialPaymentId)
  const [date, setDate] = createSignal(initial?.date || todayISO())
  const [description, setDescription] = createSignal(initial?.description || '')
  const [notes, setNotes] = createSignal(initial?.notes || '')
  const [files, setFiles] = createSignal([])
  const [attachBusy, setAttachBusy] = createSignal(false)
  const [saving, setSaving] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)
  const [confirmingDelete, setConfirmingDelete] = createSignal(false)

  const valid = () => Number(amount()) > 0 && vendor().trim().length > 0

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
    rememberPaymentMethod(paymentMethod())
    showToast(`Logged $${Number(amount()).toFixed(2)} · ${vendor()}`)
    setSaving(false)
    props.onLogged()
  }

  // Where this entry's files are in Drive, if they've got that far.
  const driveLink = () =>
    props.queued ? entryEvidenceUrl(props.queued) : props.entry?.evidenceUrl || null

  // Runs inside the confirmation, which shows whatever it throws.
  async function performDelete({ trashFiles }) {
    setDeleting(true)
    try {
      if (props.queued) {
        // Files already in Drive (an upload that got further than the row)
        // go first, so a failure leaves the entry there to try again.
        if (trashFiles)
          await trashEvidence(props.business, { type: 'expense', evidenceUrl: driveLink() })
        await deleteQueuedEntry(props.queued.id)
      } else {
        await deleteLedgerEntry(props.business, props.entry, { trashFiles })
      }
    } catch (err) {
      setDeleting(false)
      throw new Error(`Couldn't delete: ${err.message}`, { cause: err })
    }
    showToast(trashFiles ? 'Expense deleted — its files are in the Drive trash' : 'Expense deleted')
    props.onDeleted()
  }

  return (
    <Sheet
      title={
        isEdit ? `Edit expense · ${props.business.name}` : `Log expense · ${props.business.name}`
      }
      onClose={props.onClose}
    >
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
          onInput={(e) => setDate(e.target.value)}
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
        <AttachmentTray
          label="Receipt / evidence"
          onChange={setFiles}
          onBusyChange={setAttachBusy}
          existingUrl={props.entry?.evidenceUrl}
          initialFiles={props.queued ? localFilesOf(props.queued) : undefined}
          hint={
            <InfoHint title="receipt requirements" href="https://www.irs.gov/publications/p463">
              Documentary evidence (a receipt) is required for lodging of any amount, and for other
              expenses of $75 or more. Below that, a contemporaneous note is generally sufficient on
              its own — but a photo helps most exactly where a formal receipt is least likely: cash
              or private-party purchases.
            </InfoHint>
          }
        />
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

      <Show when={confirmingDelete()}>
        <ConfirmDelete
          situation={props.queued ? 'unsent' : 'in-sheet'}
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
