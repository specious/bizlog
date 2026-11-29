import process from 'node:process'
import { checkClientId, describeClientIdProblem } from '../src/lib/client-id.js'

//
// Fails the deploy, early and with the fix in the message, when the Google
// client ID the site is about to be built with is missing or plainly wrong
// (see src/lib/client-id.js). A site built without one publishes fine and then
// can't sign anyone in, which only shows up on a phone, after the fact; a new
// fork's first run lands here until its owner adds the secret, and the message
// is what tells them to add it and run the workflow again.
//
//   VITE_GOOGLE_CLIENT_ID=… node scripts/check-client-id.js
//
// Exits 0 when the ID is usable, 1 when it isn't. Run by .github/workflows/
// deploy.yml before anything is installed or built. It never prints the value:
// a secret that was pasted wrongly is still a secret.
//
const check = checkClientId(process.env.VITE_GOOGLE_CLIENT_ID)
const problem = describeClientIdProblem(check)
if (!problem) {
  console.log('The Google client ID is set and looks right.')
  process.exit(0)
}

const steps = [
  '1. In your repository on GitHub, open Settings → Secrets and variables → Actions.',
  '2. Add (or edit) the repository secret VITE_GOOGLE_CLIENT_ID. Its value is the Client ID from Google Cloud Console: only the ID, ending in .apps.googleusercontent.com.',
  '3. Open the Actions tab, choose Deploy to GitHub Pages, and press Run workflow.',
]
console.log(['', problem.title.toUpperCase(), '', problem.detail, '', ...steps, ''].join('\n'))

// The workflow-command form shows the same words as an annotation at the top of
// the run's page, which is where someone looking at a red run lands first.
// Newlines in an annotation are written %0A.
const annotation = [`${problem.detail} To fix it:`, ...steps].join('%0A')
console.log(`::error title=${problem.title}::${annotation}`)
process.exit(1)
