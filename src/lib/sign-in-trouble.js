//
// What to say when someone tapped Sign in and Google's window gave back no
// token. Google reports a window that never produced a response by *type*
// (popup_closed, popup_failed_to_open) and an OAuth refusal by *error*; it
// doesn't say why, and the most useful thing to know (the client ID or this
// site's address isn't registered right, so Google showed an error page instead
// of the account chooser) shows up here only as "the window was closed". So
// this doesn't claim a diagnosis. It says what happened, and names the usual
// causes for the person who didn't just close the window themselves. A client
// ID that is plainly wrong never gets this far (see client-id.js).
//
// Returns { title, detail, short }: `detail` for a card, `short` for a toast.
// Pure, so it's tested.
//

export function describeSignInTrouble(type) {
  if (type === 'popup_failed_to_open') {
    return {
      title: 'Your browser blocked the Google sign-in window',
      detail: 'Allow pop-ups for this site in your browser, then tap Sign in again.',
      short: 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.',
    }
  }
  if (type === 'popup_closed') {
    return {
      title: "Sign-in didn't finish",
      detail:
        'Google’s window closed before signing in. If you closed it yourself, just tap Sign in again. If it showed an error such as origin_mismatch, invalid_client or access_denied, the Client ID, this site’s address or the list of test users isn’t right in Google Cloud Console, and nobody can sign in until it is. The README’s Troubleshooting lists each one.',
      short:
        'Sign-in didn’t finish. If Google showed an error page, the Client ID or site address is set up wrong. See Configuration.',
    }
  }
  const named = type && type !== 'unknown' ? ` (${type})` : ''
  return {
    title: "Google didn't sign you in",
    detail: `Google gave no sign-in${named}. Tap Sign in to try again. If it keeps happening, the README’s Troubleshooting covers the usual causes.`,
    short: `Google didn’t sign you in${named}. Try again.`,
  }
}
