import { For } from 'solid-js'
import Icon from './Icon.jsx'

//
// What a Catch up card says about itself above its form: where it came from,
// and anything that was filled in for the person (so they know it wasn't typed
// by them and can change it). `catchUp` is the card's context, see CatchUp.jsx.
//
export default function CatchUpBanner(props) {
  const lines = () => [props.catchUp.origin, ...(props.catchUp.notes ?? [])].filter(Boolean)
  return (
    <div class="catchup-banner">
      <For each={lines()}>
        {(line) => (
          <p class="form-note" role="note">
            <Icon name="info" />
            <span>{line}</span>
          </p>
        )}
      </For>
    </div>
  )
}
