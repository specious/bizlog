import { createSignal } from 'solid-js'
import { createNavigation } from './navigation.js'

//
// Which screen is showing, kept in step with the browser's address bar and
// history so Back, Forward, reload and a bookmark all land where they should —
// and the dialogs open over it, so Back closes the top one first. The rules
// are in navigation.js; this is the browser and Solid around them.
//

const [route, setRoute] = createSignal(null)
export { route }

const nav = createNavigation({
  history: window.history,
  location: window.location,
  schedule: (fn) => setTimeout(fn, 0),
  onRoute(next) {
    setRoute(next)
    // A new screen starts at the top, as a page would; the window may be
    // scrolled a long way down a Ledger.
    window.scrollTo(0, 0)
  },
})
setRoute(nav.route())

window.addEventListener('popstate', nav.handlePop)
window.addEventListener('hashchange', nav.handleHash)
// The browser would otherwise put the scroll position of the old screen back
// before the new one is drawn.
try {
  window.history.scrollRestoration = 'manual'
} catch {
  // Not settable here; the scroll reset above still applies.
}
nav.start()

export const { navigate, goHome, trackOverlay } = nav
