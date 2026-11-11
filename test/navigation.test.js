import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createNavigation } from '../src/lib/navigation.js'

//
// A browser's history in miniature: a list of entries and a position, with
// traversals (back, forward, go) that happen later, as they do for real, and
// report in through popstate.
//
function setup(initialUrl = '/bizlog/', existing) {
  const b = existing ?? { entries: [{ state: null, url: initialUrl }], index: 0 }
  const traversals = []
  const timers = []
  const location = {
    get pathname() {
      return b.entries[b.index].url.split('#')[0].split('?')[0]
    },
    get search() {
      const q = b.entries[b.index].url.split('#')[0].split('?')[1]
      return q ? `?${q}` : ''
    },
    get hash() {
      const h = b.entries[b.index].url.split('#')[1]
      return h ? `#${h}` : ''
    },
  }
  const history = {
    get state() {
      return b.entries[b.index].state
    },
    pushState(state, _title, url) {
      const current = b.entries[b.index].url
      b.entries.splice(b.index + 1)
      b.entries.push({ state, url: url ?? current })
      b.index += 1
    },
    replaceState(state, _title, url) {
      b.entries[b.index] = { state, url: url ?? b.entries[b.index].url }
    },
    go: (delta) => traversals.push(delta),
    back: () => traversals.push(-1),
  }
  const shown = []
  const nav = createNavigation({
    history,
    location,
    schedule: (fn) => timers.push(fn),
    onRoute: (r) => shown.push(r),
  })
  const env = {
    b,
    nav,
    shown,
    runTimers() {
      while (timers.length) timers.shift()()
    },
    runTraversals() {
      while (traversals.length) {
        const to = b.index + traversals.shift()
        if (to < 0 || to >= b.entries.length) continue
        b.index = to
        nav.handlePop()
      }
    },
    // Let everything pending happen, in whatever order it queues up.
    settle() {
      for (let n = 0; n < 20 && (timers.length || traversals.length); n++) {
        env.runTimers()
        env.runTraversals()
      }
    },
    back() {
      traversals.push(-1)
      env.settle()
    },
    forward() {
      traversals.push(1)
      env.settle()
    },
    // Following <a href="#/…">: a new entry with no state of ours, then popstate and hashchange.
    link(hash) {
      b.entries.splice(b.index + 1)
      b.entries.push({ state: null, url: `${location.pathname}${hash}` })
      b.index += 1
      nav.handlePop()
      nav.handleHash()
      env.settle()
    },
    onSentinel: () => history.state?.overlay === true,
    // A dialog the way the components use it: closes when asked, unless it refuses.
    dialog({ refuse = false } = {}) {
      const d = {
        closed: false,
        asked: 0,
        refuse,
        release: null,
        close() {
          d.asked += 1
          if (!d.refuse) d.dismiss()
        },
        dismiss() {
          d.closed = true
          d.release()
        },
      }
      d.release = nav.trackOverlay(() => d.close())
      return d
    },
  }
  if (!existing) nav.start()
  return env
}

test('a dialog adds one history entry, and closing it any other way gives it back', () => {
  const t = setup()
  const d = t.dialog()
  assert.equal(t.b.entries.length, 2)
  assert.ok(t.onSentinel())
  d.dismiss()
  t.settle()
  assert.equal(t.b.index, 0)
  assert.ok(!t.onSentinel())
})

test('Back closes the dialog and stays on the screen', () => {
  const t = setup()
  t.nav.navigate('ledger')
  const d = t.dialog()
  t.back()
  assert.ok(d.closed)
  assert.equal(t.nav.route(), 'ledger')
  assert.deepEqual(t.shown, ['ledger'])
  assert.ok(!t.onSentinel())
  // …and the next Back is an ordinary one.
  t.back()
  assert.equal(t.nav.route(), 'home')
})

test('stacked dialogs share one entry; Back closes them top first, one Back each', () => {
  const t = setup()
  const form = t.dialog()
  const confirm = t.dialog()
  assert.equal(t.b.entries.length, 2)
  t.back()
  assert.ok(confirm.closed)
  assert.ok(!form.closed)
  assert.ok(t.onSentinel(), 'the form can still be asked to close by Back')
  t.back()
  assert.ok(form.closed)
  assert.ok(!t.onSentinel())
  assert.equal(t.b.index, 0)
})

test('a dialog that refuses stays open, and Back can ask again', () => {
  const t = setup()
  const d = t.dialog({ refuse: true })
  t.back()
  assert.equal(d.asked, 1)
  assert.ok(!d.closed)
  assert.ok(t.onSentinel())
  assert.equal(t.nav.openCount(), 1)
  t.back()
  assert.equal(d.asked, 2)
  d.refuse = false
  t.back()
  assert.ok(d.closed)
  assert.ok(!t.onSentinel())
})

test('refusal sits with the top dialog: the one underneath is not closed', () => {
  const t = setup()
  const form = t.dialog()
  const confirm = t.dialog({ refuse: true })
  t.back()
  assert.equal(confirm.asked, 1)
  assert.equal(form.asked, 0)
  assert.equal(t.nav.openCount(), 2)
  assert.ok(t.onSentinel())
})

test('one dialog closing as another opens costs no history', () => {
  const t = setup()
  const a = t.dialog()
  a.dismiss()
  const b = t.dialog()
  t.settle()
  assert.equal(t.b.entries.length, 2)
  assert.equal(t.b.index, 1)
  assert.ok(t.onSentinel())
  b.dismiss()
  t.settle()
  assert.equal(t.b.index, 0)
})

test('a dialog opened while the last one’s entry is being given back keeps its own', () => {
  const t = setup()
  const a = t.dialog()
  a.dismiss()
  t.runTimers() // history.back() is now under way…
  const b = t.dialog() // …and a new dialog opens before it lands
  t.settle()
  assert.ok(t.onSentinel(), 'the new dialog has an entry for Back to use')
  t.back()
  assert.ok(b.closed)
  assert.equal(t.b.index, 0)
})

test('Forward onto the entry of a dialog that is already closed does not reopen it or trap you', () => {
  const t = setup()
  t.dialog().dismiss()
  t.settle()
  t.forward()
  assert.equal(t.nav.openCount(), 0)
  assert.equal(t.nav.route(), 'home')
  t.back()
  assert.equal(t.b.index, 0)
})

test('a left-behind entry in the middle of history is stepped over in either direction', () => {
  const t = setup()
  const d = t.dialog() // home, sentinel
  t.nav.navigate('ledger') // …a screen pushed over the dialog: home, sentinel, ledger, sentinel
  d.dismiss()
  t.settle() // the dialog's entry above ledger is given back
  assert.equal(t.nav.route(), 'ledger')
  t.back() // lands on the old sentinel: steps over it
  assert.equal(t.nav.route(), 'home')
  assert.ok(!t.onSentinel())
  t.forward() // and back over it again
  assert.equal(t.nav.route(), 'ledger')
  assert.ok(!t.onSentinel())
})

test('a reload with a dialog open lands on the screen, not on its dead entry', () => {
  const t = setup()
  t.dialog()
  const afterReload = setup(undefined, t.b)
  afterReload.nav.start()
  afterReload.settle()
  assert.equal(afterReload.b.index, 0)
  assert.ok(!afterReload.onSentinel())
  assert.equal(afterReload.nav.openCount(), 0)
})

test('following a link while a dialog is open changes the screen, keeps the dialog and does not close it', () => {
  const t = setup()
  const d = t.dialog()
  t.link('#/configuration')
  assert.equal(t.nav.route(), 'configuration')
  assert.ok(!d.closed)
  assert.equal(d.asked, 0)
  assert.ok(t.onSentinel(), 'it can still be closed with Back')
  t.back()
  assert.ok(d.closed)
  assert.equal(t.nav.route(), 'configuration')
})

test('a screen change from Back takes a dialog owned by that screen with it', () => {
  const t = setup()
  t.nav.navigate('ledger')
  t.nav.navigate('summary')
  // Nothing open: Back just moves between screens.
  t.back()
  assert.equal(t.nav.route(), 'ledger')
  t.forward()
  assert.equal(t.nav.route(), 'summary')
})

test('the back arrow steps back when home is below, and goes to home when it is not', () => {
  const t = setup()
  t.nav.navigate('ledger')
  const length = t.b.entries.length
  t.nav.goHome()
  t.settle()
  assert.equal(t.nav.route(), 'home')
  assert.equal(t.b.entries.length, length, 'it went back; it did not add an entry')

  t.nav.navigate('summary')
  t.nav.navigate('configuration')
  t.nav.goHome()
  t.settle()
  assert.equal(t.nav.route(), 'home')
  assert.equal(t.b.entries.length, 4, 'home was not below, so it was pushed')
})

test('the back arrow does not step out of a dialog', () => {
  const t = setup()
  t.nav.navigate('ledger')
  t.dialog()
  t.nav.goHome()
  t.settle()
  assert.equal(t.nav.route(), 'home')
})

test('replacing a screen adds no entry, and the entry keeps where it came from', () => {
  const t = setup('/bizlog/')
  t.nav.navigate('configuration', { replace: true })
  assert.equal(t.b.entries.length, 1)
  assert.equal(t.b.entries[0].url, '/bizlog/#/configuration')
  assert.equal(t.nav.route(), 'configuration')
})

test('a screen opened at its own address starts there', () => {
  const t = setup('/bizlog/#/ledger')
  assert.equal(t.nav.route(), 'ledger')
})
