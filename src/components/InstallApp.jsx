import { createSignal, Show } from 'solid-js'
import Icon from './Icon.jsx'
import { showToast } from '../lib/store.js'
import {
  dismissInvite,
  inviteDismissed,
  installState,
  manualSteps,
  promptInstall,
} from '../lib/install.js'

//
// Putting Bizlog on the device as an app of its own (see install.js for what
// the browsers do and don't allow). Two places use it:
//
//   variant="invite"  a line on the home screen, shown only when the browser
//                     has said installing will work from a button, and put away
//                     for good with "Not now". It never explains or nags: where
//                     there is no button, the home screen says nothing.
//   variant="card"    a card in Configuration that is always there until the
//                     app is installed: the button when there is one, and where
//                     this kind of device keeps its own command when there isn't.
//
export default function InstallApp(props) {
  const [hidden, setHidden] = createSignal(inviteDismissed())
  const [busy, setBusy] = createSignal(false)
  const info = () => installState()

  async function install() {
    if (busy()) return
    setBusy(true)
    const outcome = await promptInstall()
    setBusy(false)
    if (outcome === 'accepted') showToast('Bizlog is installing')
    else if (outcome === 'unavailable')
      showToast('This browser didn’t open its install dialog. Its menu has the command.', 'error')
  }

  const button = () => (
    <button class="btn btn-primary" type="button" disabled={busy()} onClick={install}>
      <Icon name="install" /> {busy() ? 'Installing…' : 'Install Bizlog'}
    </button>
  )

  return (
    <Show
      when={props.variant === 'card'}
      fallback={
        <Show when={info().mode === 'prompt' && !hidden()}>
          <div class="install-invite" role="region" aria-label="Install Bizlog">
            <span class="install-invite-text">
              <Icon name="install" /> Put Bizlog on this device, like any other app.
            </span>
            <span class="install-invite-actions">
              {button()}
              <button
                type="button"
                class="text-btn"
                onClick={() => {
                  dismissInvite()
                  setHidden(true)
                }}
              >
                Not now
              </button>
            </span>
          </div>
        </Show>
      }
    >
      <Show when={info().mode !== 'installed'}>
        <section class="card install-card" aria-label="Install Bizlog">
          <h2>Install on this device</h2>
          <p class="hint">
            An installed Bizlog opens in a window of its own, with an icon like any other app, and
            works the same with no signal.
          </p>
          <Show
            when={info().mode === 'prompt'}
            fallback={
              <>
                <p class="install-steps">{manualSteps(info().platform)}</p>
                <p class="hint">Already installed? Open Bizlog from its icon.</p>
              </>
            }
          >
            <div>{button()}</div>
          </Show>
        </section>
      </Show>
    </Show>
  )
}
