import { hrefOf } from '../lib/routes.js'

// Wherever the app says "sign in" without a button of its own: a link to
// Configuration, which is where signing in happens. A plain anchor, so it adds
// a history entry — Back returns to the screen that sent you.
export default function SignInLink(props) {
  return (
    <a class="text-btn" href={hrefOf('configuration')}>
      {props.children}
    </a>
  )
}
