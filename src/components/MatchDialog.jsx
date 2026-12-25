import { Show } from 'solid-js'
import ConfirmDialog from './ConfirmDialog.jsx'
import { formatDateShort, formatMoney } from '../lib/format.js'

//
// Asked before a receipt is saved from Catch up when it looks like the same
// purchase as something already there (see receiptMatches): a statement line on
// the list, or an expense logged without a receipt. Cancel is the default and
// changes nothing.
//
// props: match, onSamePurchase (for a line), onAddToEntry (for an entry; may
// throw, and it's shown), onSeparate, onClose.
//
export default function MatchDialog(props) {
  const isLine = () => props.match.type === 'line'
  const of = () => (isLine() ? props.match.card.data : props.match.entry.fields)

  return (
    <ConfirmDialog
      title={
        isLine()
          ? 'Is this the purchase on your statement?'
          : 'You already logged this, without a receipt'
      }
      confirmLabel={isLine() ? 'Yes — make them one entry' : 'Add the receipt to that entry'}
      busyLabel="Saving…"
      alternative={{
        label: isLine() ? 'No — they’re separate' : 'Log this as a separate expense',
        onClick: props.onSeparate,
      }}
      onConfirm={() => (isLine() ? props.onSamePurchase() : props.onAddToEntry())}
      onClose={props.onClose}
    >
      <ul class="dup-list">
        <li class="dup-item">
          <span class="dup-main">
            <strong>{of().vendor || 'No vendor yet'}</strong>
            <span>
              {formatDateShort(of().date)} · {formatMoney(of().amount)}
            </span>
          </span>
          <span class="dup-sub">
            {isLine()
              ? `On the statement “${props.match.card.origin.name}”`
              : 'No receipt attached'}
          </span>
        </li>
      </ul>
      <Show
        when={isLine()}
        fallback={
          <p>
            The photo is added to it, and nothing is logged twice. Its details stay as they are;
            anything it has blank is filled from what you typed here. It keeps the date it was
            logged.
          </p>
        }
      >
        <p>
          It’s logged once, with your receipt and what you typed, and the statement line noted. The
          line comes off your list.
        </p>
      </Show>
    </ConfirmDialog>
  )
}
