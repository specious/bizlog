import { Show } from 'solid-js'
import Icon from './Icon.jsx'
import { describeGap, lateByToday } from '../lib/lateness.js'

//
// Shown under a new entry's date when it's far enough back that saving it now
// is saving it late: catching up on old receipts, or adding something a while
// after it happened. It informs and nothing more — the entry saves exactly as
// it would any other. The date and the moment it's logged are kept apart, so
// the record says the true thing without the person doing anything, and what
// strengthens a later record is the evidence behind it (Treas. Reg.
// §1.274-5T(c)(1)), which is what the note points at.
//
// `evidence` is what would back this kind of entry up, in a phrase ("a receipt,
// a card statement or an order confirmation"). Only for a new entry: an entry
// being edited keeps the stamp it was logged with.
//
export default function LateNote(props) {
  const days = () => lateByToday(props.date)
  return (
    <Show when={days()}>
      {(gap) => (
        <p class="form-note" role="note">
          <Icon name="info" />
          <span>
            This is dated {describeGap(gap())} ago, so it will be logged as added today. That’s fine
            and common: the date and the moment you logged it are kept separately, and your Sheet
            shows both. A record made later generally needs stronger corroborating evidence than one
            made at the time, so {props.evidence} for it is worth attaching or noting.{' '}
            <a
              href="https://www.law.cornell.edu/cfr/text/26/1.274-5T"
              target="_blank"
              rel="noopener noreferrer"
            >
              What the regulation says
            </a>
          </span>
        </p>
      )}
    </Show>
  )
}
