import { createSignal, Show } from 'solid-js'
import Icon from './Icon.jsx'
import { describeSkew } from '../lib/clock.js'

//
// Says so when this device's clock is well off Google's (see clock.js). Every
// entry is stamped with this device's time and the IRS asks for records made at
// or near the time, so a clock that's hours or days out is worth knowing about
// before more entries carry its stamp. Shown on the home screen until the clock
// is right or it's dismissed for this visit.
//
export default function ClockNotice(props) {
  const [dismissed, setDismissed] = createSignal(false)
  const info = () => describeSkew(props.skew)
  return (
    <Show when={info() && !dismissed()}>
      <div class="receipt-note clock-notice" role="status">
        <Icon name="alert" />
        <span>
          <strong>
            This device’s clock is about {info().amount} {info().slow ? 'slow' : 'fast'}.
          </strong>{' '}
          Bizlog stamps each entry with this device’s time, and the IRS asks for records made at or
          near the time. Setting the clock to update automatically (in the device’s Date &amp; Time
          settings) fixes it for new entries.{' '}
          <button type="button" class="text-btn" onClick={() => setDismissed(true)}>
            Dismiss
          </button>
        </span>
      </div>
    </Show>
  )
}
