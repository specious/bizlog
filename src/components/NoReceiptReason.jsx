import { Show } from 'solid-js'
import ChipGroup from './ChipGroup.jsx'
import FieldLabel from './FieldLabel.jsx'
import Icon from './Icon.jsx'
import {
  MIN_OTHER_REASON_LENGTH,
  NO_RECEIPT_REASONS,
  OTHER_REASON,
  receiptRuleText,
} from '../lib/receipts.js'

const OPTIONS = [...NO_RECEIPT_REASONS, { id: OTHER_REASON, label: 'Something else' }]

//
// What an expense the IRS wants a receipt for says when there isn't one to
// attach — the way to set the "needs receipt" flag aside. It takes saying why:
// a flag that could be waved away with one tap would stop meaning anything.
// (The expense saves without one; it just stays flagged.) The reason is kept in the Sheet with the entry, and listed on the
// year's report. It doesn't replace the receipt, and the note says so.
//
// Controlled by the form: `excusing` is whether the choice is open, `choice`
// and `other` its answers, and `given` whether those add up to a reason.
//
export default function NoReceiptReason(props) {
  return (
    <div class="receipt-reason">
      <p class="receipt-note" role="note">
        <Icon name="alert" />
        <span>
          {receiptRuleText(props.rule)}{' '}
          {!props.excusing
            ? 'Attach it now, or add it later from the Ledger — it will be flagged there until you do.'
            : props.given
              ? 'You’ve said why there isn’t one, so it won’t be flagged.'
              : 'Say why there isn’t one. It stays flagged until you do.'}
        </span>
      </p>

      <Show
        when={props.excusing}
        fallback={
          <button type="button" class="text-btn" onClick={() => props.onExcusing(true)}>
            I don’t have a receipt
          </button>
        }
      >
        <ChipGroup
          label="Why is there no receipt?"
          options={OPTIONS}
          value={props.choice}
          onChange={props.onChoice}
        />
        <Show when={props.choice === OTHER_REASON}>
          <div class="field">
            <FieldLabel for="no-receipt-other">What happened?</FieldLabel>
            <input
              id="no-receipt-other"
              type="text"
              maxlength="200"
              placeholder="e.g. paid cash at a market stall that gives none"
              value={props.other}
              onInput={(e) => props.onOther(e.target.value)}
              aria-invalid={props.other.trim().length < MIN_OTHER_REASON_LENGTH}
            />
          </div>
        </Show>
        <p class="att-hint">
          This is kept with the entry, and listed on your year summary. It doesn’t replace a receipt
          — if one turns up, attach it.
        </p>
        <button type="button" class="text-btn" onClick={() => props.onExcusing(false)}>
          Never mind, I’ll attach one
        </button>
      </Show>
    </div>
  )
}
