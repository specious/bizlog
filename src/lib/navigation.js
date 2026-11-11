import { routeOf, urlOf } from './routes.js'

//
// Keeps the app's screens and its open dialogs in step with the browser's
// history, so Back and Forward do what they do everywhere else. No Solid and
// no DOM in here — the browser's pieces are passed in — so the tricky parts
// are tested against a fake one. router.js wires up the real thing.
//
// Screens. Moving between them pushes a history entry; each remembers the
// screen it was reached from (`prev`), which is how the back arrow can tell
// "step back" (the screen below is home) from "go to home" and not grow a loop
// of home → ledger → home → ledger.
//
// Dialogs. Anything that sits over the screen and has to be dealt with — a
// form, a confirmation, a file viewer — registers with trackOverlay(close).
// While at least one is open there is exactly one extra history entry (the
// "sentinel") above the screen's, however many are stacked, and:
//
//   - Back pops the sentinel and asks the top dialog to close, with the same
//     `close` its ✕ and Escape use. Whatever that refuses — a delete that's
//     running, a form with unsaved input — it refuses for Back too, and the
//     sentinel goes back so the next Back asks again. Under it, the next
//     dialog gets its turn the same way.
//   - A dialog closed any other way gives the sentinel back, so the history is
//     as it was and Back goes where it would have.
//
// A sentinel can be left behind with nothing open — Forward onto the entry of
// a dialog already closed, or a reload while one was open. Arriving on one,
// the app steps over it in the direction it was going.
//

export function createNavigation({ history, location, schedule, onRoute }) {
  let route = routeOf(location.hash)
  let idx = history.state?.idx ?? 0
  // How many of our own history.back() calls have yet to report in.
  let ignore = 0
  const stack = []

  const onSentinel = () => history.state?.overlay === true

  function pushSentinel() {
    history.pushState(
      {
        bizlog: true,
        overlay: true,
        idx: idx + 1,
        prev: history.state?.prev ?? null,
      },
      '',
    )
    idx += 1
  }

  // The invariant: dialogs open ⇒ the current entry is a sentinel.
  function ensureSentinel() {
    if (stack.length > 0 && !onSentinel()) pushSentinel()
  }

  // Checked after a beat, not at the moment the last dialog closed: one that
  // closes as another opens (a form closing into a confirmation, say) should
  // not cost a history round trip.
  function releaseSentinel() {
    if (stack.length > 0 || !onSentinel()) return
    ignore += 1
    history.back()
  }

  function trackOverlay(close) {
    const entry = { close }
    stack.push(entry)
    ensureSentinel()
    let released = false
    return () => {
      if (released) return
      released = true
      stack.splice(stack.indexOf(entry), 1)
      if (stack.length === 0) schedule(releaseSentinel)
    }
  }

  function setRoute(next) {
    route = next
    onRoute(next)
    // Dialogs that outlived the screen change (one the app itself owns) need
    // a sentinel above the new screen's entry.
    ensureSentinel()
  }

  function navigate(to, { replace = false } = {}) {
    if (to === route) return
    const state = {
      bizlog: true,
      idx: replace ? idx : idx + 1,
      prev: replace ? (history.state?.prev ?? null) : route,
    }
    try {
      const url = urlOf(to, location)
      if (replace) history.replaceState(state, '', url)
      else history.pushState(state, '', url)
      idx = state.idx
    } catch {
      // History is blocked (some embedded browsers): the screen still changes,
      // there's just no Back to it.
    }
    setRoute(to)
  }

  // The back arrow on every screen but home.
  function goHome() {
    if (route !== 'home' && !onSentinel() && history.state?.prev === 'home') history.back()
    else navigate('home')
  }

  // popstate: Back, Forward, or a hash link followed.
  function handlePop() {
    const before = idx
    // An entry made by following a plain link has no state of ours yet; give it
    // a place in the order, so which way a later traversal went can be told.
    if (history.state == null) {
      try {
        history.replaceState({ bizlog: true, idx: before + 1, prev: route }, '')
      } catch {
        // History is blocked; direction is then guessed as Back.
      }
    }
    if (history.state?.idx != null) idx = history.state.idx

    // Our own history.back(). It may have taken a sentinel a dialog opened in
    // the meantime was relying on.
    if (ignore > 0) {
      ignore -= 1
      ensureSentinel()
      return
    }

    if (onSentinel()) {
      if (stack.length > 0) return
      history.go(idx > before ? 1 : -1)
      return
    }

    const next = routeOf(location.hash)
    if (next === route && stack.length > 0) {
      const top = stack.at(-1)
      try {
        top.close()
      } finally {
        // Refused, or another dialog is underneath: either way something is
        // still open, so Back has to be able to ask again.
        ensureSentinel()
      }
      return
    }
    if (next !== route) setRoute(next)
  }

  // hashchange: only ever a screen change. (popstate has done the rest when
  // it comes too; it always arrives first, and finds nothing left to do.)
  function handleHash() {
    const next = routeOf(location.hash)
    if (next !== route) setRoute(next)
  }

  function start() {
    // The first entry gets a place in the order too.
    if (history.state == null) {
      try {
        history.replaceState({ bizlog: true, idx: 0, prev: null }, '')
      } catch {
        // History is blocked; nothing to keep in step.
      }
    }
    // A reload while a dialog was open leaves its entry as the current one.
    if (onSentinel()) history.go(-1)
  }

  return {
    route: () => route,
    navigate,
    goHome,
    trackOverlay,
    handlePop,
    handleHash,
    start,
    // For tests.
    openCount: () => stack.length,
  }
}
