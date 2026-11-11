import { For, Show } from 'solid-js'
import ConfirmDialog from './ConfirmDialog.jsx'
import { formatDateShort, formatMiles, formatMoney, formatStamp } from '../lib/format.js'

const title = (e) => (e.type === 'expense' ? e.fields.vendor : `${e.fields.from} → ${e.fields.to}`)
const amount = (e) =>
  e.type === 'expense' ? formatMoney(e.fields.amount) : formatMiles(e.fields.miles)

// Why this one was picked out, in a few words.
function why(match) {
  const parts = []
  if (match.sameFile) parts.push('the same file is attached')
  if (match.days === 0) parts.push('same day')
  else parts.push(`${match.days} ${match.days === 1 ? 'day' : 'days'} apart`)
  return parts.join(' · ')
}

//
// "This looks like one you already logged": asked before an entry is saved when
// it resembles one that's there (see duplicates.js). It states what it found
// and leaves the decision to the person — saving anyway is a normal answer, a
// second identical coffee is a second coffee — but backing out is the default:
// focus starts on Cancel, so the form is still there, untouched, to check.
//
// props: matches (from findDuplicates), noun ('expense' | 'trip'),
// onConfirm, onClose.
//
export default function DuplicateDialog(props) {
  const article = () => (/^[aeiou]/i.test(props.noun) ? 'an' : 'a')
  const likely = () => props.matches[0]?.level === 'likely'
  const shown = () => props.matches.slice(0, 3)

  return (
    <ConfirmDialog
      title={
        likely()
          ? `This looks like a ${props.noun} you already logged`
          : `Similar to a ${props.noun} you already logged`
      }
      confirmLabel={`Save as a separate ${props.noun}`}
      busyLabel="Saving…"
      onConfirm={props.onConfirm}
      onClose={props.onClose}
    >
      <p>
        {likely()
          ? 'Saving this would add it a second time.'
          : 'It might be the same one entered again, or a different one.'}
      </p>
      <ul class="dup-list">
        <For each={shown()}>
          {(match) => (
            <li class="dup-item">
              <span class="dup-main">
                <strong>{title(match.entry)}</strong>
                <span>
                  {formatDateShort(match.entry.fields.date)} · {amount(match.entry)}
                </span>
              </span>
              <span class="dup-sub">
                {why(match)}
                <Show when={match.entry.loggedAt}>
                  {' '}
                  · logged {formatStamp(match.entry.loggedAt)}
                </Show>
                <Show when={match.entry.type === 'expense'}>
                  {' '}
                  · {match.entry.hasReceipt ? 'has a receipt' : 'no receipt'}
                </Show>
              </span>
            </li>
          )}
        </For>
      </ul>
      <Show when={props.matches.length > shown().length}>
        <p class="hint">And {props.matches.length - shown().length} more like it.</p>
      </Show>
      <p class="hint">
        If it’s the same one, cancel and discard this one — nothing has been saved yet.
      </p>
    </ConfirmDialog>
  )
}
