//
// Whether the Google OAuth client ID this build was made with can work at all.
// Sign-in needs one, and there's no way to sign in without it, so a build that
// is missing it, or has something else in its place, should say so plainly
// rather than leave a Sign in button that never gets anywhere. The same check
// runs when the app is built for publishing (scripts/check-client-id.js, from
// the deploy workflow), so a copy that can't sign anyone in fails before it is
// published, with the fix in the message. Pure, so it's tested.
//
// What this can and can't know. It catches what a person actually gets wrong
// when they set it up: leaving it out, leaving the placeholder from
// .env.example, pasting the client *secret* or an API key, pasting the whole
// `NAME=value` line, quotation marks, spaces. It can't tell a well-formed ID
// that Google has never heard of (one from another project, a deleted client)
// from a real one; only Google can, when someone tries to sign in (see
// sign-in-trouble.js for what's said then). It asserts nothing about the digits
// and letters in the middle of an ID, which Google doesn't document.
//

export const CLIENT_ID_SUFFIX = '.apps.googleusercontent.com'

// What can follow the ID's own part up to its suffix.
const ID_CHARACTERS = /^[A-Za-z0-9_-]+$/

// Each check answers "what is wrong with this value", as the end of the
// sentence "The client ID in this build …"; the first that applies wins.
const CHECKS = [
  [
    (v) => /^[A-Za-z_][\w]*\s*=/.test(v),
    'starts with a setting name and "="; only the ID itself belongs there',
  ],
  [(v) => /["'`]/.test(v), 'has quotation marks in it'],
  [(v) => /\s/.test(v), 'has a space or line break in it'],
  [(v) => /^GOCSPX-/.test(v), 'is a client secret, not the client ID'],
  [(v) => /^AIza/.test(v), 'is an API key, not the client ID'],
  [(v) => /^your[-_ ]?(client[-_ ]?)?id/i.test(v), 'is the placeholder from .env.example'],
  [(v) => !v.endsWith(CLIENT_ID_SUFFIX), `doesn't end in ${CLIENT_ID_SUFFIX}`],
  [
    (v) => !ID_CHARACTERS.test(v.slice(0, -CLIENT_ID_SUFFIX.length)),
    'has characters a client ID never has',
  ],
]

// `raw` is whatever the build was given (undefined when nothing was).
// Returns { ok, id, problem, why }: `id` is the value to sign in with (trimmed:
// a secret pasted with a trailing newline is the most common slip, and
// harmless), `problem` is null, 'missing' or 'malformed', and `why` finishes
// the sentence "The client ID in this build …".
export function checkClientId(raw) {
  const value = typeof raw === 'string' ? raw.trim() : ''
  if (!value) return { ok: false, id: null, problem: 'missing', why: 'is not set' }
  for (const [applies, why] of CHECKS) {
    if (applies(value)) return { ok: false, id: null, problem: 'malformed', why }
  }
  return { ok: true, id: value, problem: null, why: null }
}

const FIX =
  'Set VITE_GOOGLE_CLIENT_ID to the Client ID from Google Cloud Console (a repository secret for a published copy, or .env when running locally), then build and deploy again. The README has the steps.'

// Words for a failed check: { title, detail, fix }, for the status strip, the
// sign-in cards and the deploy log alike. Null for a good one.
export function describeClientIdProblem(check) {
  if (check.ok) return null
  if (check.problem === 'missing') {
    return {
      title: "Sign-in isn't set up",
      detail: "This build has no Google client ID, so sign-in can't work and nothing can sync.",
      fix: FIX,
    }
  }
  return {
    title: 'The Google client ID looks wrong',
    detail: `The client ID in this build ${check.why}, so sign-in can't work and nothing can sync.`,
    fix: FIX,
  }
}
