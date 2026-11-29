import { Show } from 'solid-js'
import { signInProblem, signInTrouble } from '../lib/store.js'
import { describeSignInTrouble } from '../lib/sign-in-trouble.js'

//
// What the screens that would otherwise offer a Sign in button say instead
// when this build has no usable Google client ID. A button that can never work
// is worse than none: it sat on "Loading…" forever, and the person who had
// just published their own copy was left to guess. This says what is wrong and
// how to fix it (see client-id.js), and that nothing they log meanwhile is
// lost. The callers choose between this and the button; nothing here asks
// for anything.
//
export function SignInSetupCard() {
  return (
    <Show when={signInProblem()}>
      {(problem) => (
        <section class="card auth-card sign-in-setup" aria-label="Sign-in setup">
          <p class="account-status">
            <span class="status-dot status-dot-error" aria-hidden="true" />
            Sign-in can’t work yet
          </p>
          <p>
            <strong>{problem().title}.</strong> {problem().detail}
          </p>
          <p>{problem().fix}</p>
          <p class="sign-in-note">
            Anything you log in the meantime is kept on this device and sent once sign-in works.
          </p>
        </section>
      )}
    </Show>
  )
}

//
// Under a working Sign in button, after a sign-in someone asked for ended
// without a token. Says what happened and, for the person who didn't just close
// the window themselves, the usual causes (see sign-in-trouble.js). It can't
// tell a wrong client ID from a window closed by hand, so it doesn't pretend to.
//
export function SignInHint() {
  return (
    <Show when={signInTrouble()}>
      {(type) => {
        const trouble = () => describeSignInTrouble(type())
        return (
          <p class="sign-in-hint" role="status">
            <strong>{trouble().title}.</strong> {trouble().detail}
          </p>
        )
      }}
    </Show>
  )
}
