import { onMount, onCleanup, createSignal, createMemo, ErrorBoundary, Show } from 'solid-js'
import {
  state,
  activeBusiness,
  setSignedIn,
  setAuthReady,
  setProfile,
  queue,
  setQueue,
  session,
  setSession,
  online,
  setOnline,
  syncRunning,
  setSyncRunning,
  setLastAttempt,
  toast,
  showToast,
} from './lib/store.js'
import {
  getAccessToken,
  hasPriorSession,
  initAuth,
  isSignedIn,
  sessionInfo,
  signIn,
} from './lib/google-auth.js'
import { fetchUserProfile } from './lib/google-api.js'
import { listEntries, retryAllFailed, retryEntry, syncOutbox } from './lib/outbox.js'
import { logActivity } from './lib/activity.js'
import { describeSync } from './lib/sync-status.js'
import TopBar from './components/TopBar.jsx'
import QuickActions from './components/QuickActions.jsx'
import SyncStatus from './components/SyncStatus.jsx'
import ActivityPanel from './components/ActivityPanel.jsx'
import RecentEntries from './components/RecentEntries.jsx'
import ExpenseForm from './components/ExpenseForm.jsx'
import TripForm from './components/TripForm.jsx'
import Configuration from './components/Configuration.jsx'
import Ledger from './components/Ledger.jsx'
import Toast from './components/Toast.jsx'

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID

function AppCrashed() {
  return (
    <div class="empty-state">
      <p>Something went wrong loading Bizlog.</p>
      <button class="btn btn-primary" type="button" onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>
  )
}

export default function App() {
  // 'home' | 'configuration' | 'ledger' — see TopBar for the navigation that
  // moves between them.
  const [mode, setMode] = createSignal(state.businesses.length === 0 ? 'configuration' : 'home')
  const [openSheet, setOpenSheet] = createSignal(null)
  const [refreshTick, setRefreshTick] = createSignal(0)
  const [activityOpen, setActivityOpen] = createSignal(false)
  // Re-reads the clock for "Last sync 5 min ago" and token expiry, neither
  // of which is a signal.
  const [now, setNow] = createSignal(Date.now())
  // Set when the person taps Sign in, so the sign-in that follows is
  // treated as news even if the app thought it was already signed in (a
  // lapsed token still reads as signed in to the store).
  let signInRequested = false

  // google-auth.js holds the token outside Solid; mirror what's visible.
  const syncSession = () => setSession(sessionInfo())

  async function refreshQueue() {
    const all = await listEntries()
    const count = (status) => all.filter((i) => i.status === status).length
    const lastSyncedAt =
      all
        .map((i) => i.syncedAt)
        .filter(Boolean)
        .sort()
        .pop() ?? null
    setQueue({
      pending: count('pending'),
      syncing: count('syncing'),
      failed: count('error'),
      lastSyncedAt,
    })
  }

  const syncCtx = createMemo(() => ({
    configured: Boolean(CLIENT_ID),
    online: online(),
    session: session().state,
    running: syncRunning(),
    counts: queue(),
    lastSyncedAt: queue().lastSyncedAt,
  }))
  const syncInfo = createMemo(() => describeSync(syncCtx(), now()))

  function noteProgress() {
    refreshQueue()
    setRefreshTick((t) => t + 1)
  }

  //
  // `trigger` says why this pass was started (it's recorded in the activity
  // log), and force=true is reserved for an explicit user action (a tap on
  // Sync now, or Retry) — it bypasses the auto-retry backoff cap and gives
  // feedback even when there's nothing to do, which a silent background
  // sync deliberately doesn't.
  //
  // Every way this can decline to send anything is recorded — the activity
  // log, the "last attempt" line — rather than returning silently. A token
  // that has simply expired (they last about an hour) is not a reason to
  // give up: Google is asked for a fresh one first, which succeeds without
  // any interaction for anyone who has signed in before. Only when that
  // can't happen does the person see "sign in".
  //
  async function trySync(trigger = 'manual', force = false) {
    if (state.businesses.length === 0) return
    // Nothing waiting means nothing to explain, and no point in waking
    // Google for it.
    if (!force && !(await listEntries()).some((i) => i.status !== 'synced')) return

    const skipped = (why, toastText) => {
      syncSession()
      setLastAttempt({ at: new Date().toISOString(), trigger, result: `Skipped — ${why}` })
      logActivity('warn', `Sync (${trigger}) skipped — ${why}`)
      if (force && toastText) showToast(toastText, 'error')
    }

    if (!navigator.onLine) {
      return skipped("you're offline", "You're offline — entries will sync once you're back online")
    }
    if (!CLIENT_ID) return skipped('sign-in is not configured in this build')

    if (!isSignedIn()) {
      const signInNeeded = 'Sign in with Google to sync your entries'
      if (!hasPriorSession()) return skipped('not signed in to Google', signInNeeded)
      try {
        await getAccessToken()
        syncSession()
      } catch (err) {
        const reason =
          err.message === 'sign-in-timeout'
            ? 'Google did not answer'
            : 'Google needs you to sign in'
        return skipped(`${reason} (${sessionInfo().error || err.message})`, signInNeeded)
      }
    }

    setSyncRunning(true)
    try {
      const { synced, failed } = await syncOutbox(state.businesses, {
        force,
        trigger,
        onProgress: noteProgress,
      })
      setLastAttempt({
        at: new Date().toISOString(),
        trigger,
        result: `${synced} sent, ${failed} failed`,
      })
    } catch (err) {
      setLastAttempt({ at: new Date().toISOString(), trigger, result: `Error — ${err.message}` })
      logActivity('error', `Sync (${trigger}) crashed — ${err.message}`)
    } finally {
      setSyncRunning(false)
    }
    await refreshQueue()
    setRefreshTick((t) => t + 1)
  }

  function signInNow() {
    try {
      signInRequested = true
      signIn()
    } catch (err) {
      signInRequested = false
      showToast(err.message, 'error')
    }
  }

  // What the buttons on the status strip, the activity panel, an entry's
  // page and a failed row's Retry all do. `item` is the entry the action
  // is about, if it's about one.
  async function handleAction(action, item) {
    if (action === 'sign-in') return signInNow()
    if (action === 'retry') {
      if (item) await retryEntry(item.id)
      else await retryAllFailed()
      setRefreshTick((t) => t + 1)
      return trySync('retry', true)
    }
    return trySync('manual', true)
  }

  onMount(() => {
    refreshQueue()
    syncSession()

    const onOnline = () => {
      setOnline(true)
      trySync('online')
    }
    const onOffline = () => {
      setOnline(false)
      logActivity('info', 'Went offline')
    }
    // Coming back to the app after it sat in the background is the
    // likeliest moment for a lapsed token and a waiting entry.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      syncSession()
      setNow(Date.now())
      trySync('foreground')
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisible)
    const clock = setInterval(() => {
      syncSession()
      setNow(Date.now())
    }, 20000)
    onCleanup(() => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(clock)
    })

    if (!CLIENT_ID) {
      console.warn('VITE_GOOGLE_CLIENT_ID is not set — see README to configure Google sign-in.')
      return
    }

    let firstResponse = true
    initAuth(CLIENT_ID, ({ signedIn, error }) => {
      const wasSignedIn = state.signedIn
      syncSession()
      setSignedIn(signedIn)
      if (signedIn) {
        loadProfile()
        // This callback also fires on every silent token refresh; only a
        // change of state (or an explicit sign-in) is a reason to sync.
        if (!wasSignedIn || signInRequested) {
          logActivity('info', 'Signed in to Google')
          trySync(firstResponse ? 'startup' : 'sign-in')
        }
      } else {
        setProfile(null)
        logActivity(
          'warn',
          error ? `Google sign-in didn't complete (${error})` : 'Not signed in to Google',
        )
      }
      signInRequested = false
      firstResponse = false
    })
      .then(() => setAuthReady(true))
      .catch((err) => {
        console.error('Failed to initialize Google auth', err)
        logActivity('error', `Google sign-in could not load — ${err.message}`)
        showToast('Sign-in unavailable — check your connection', 'error')
      })
  })

  // The auth callback fires again on every silent token refresh, so only
  // look the account up when we don't already have it. A failure just
  // leaves the Configuration screen showing a generic "Signed in".
  function loadProfile() {
    if (state.profile) return
    fetchUserProfile()
      .then(setProfile)
      .catch((err) => console.warn('Could not load the Google account profile', err))
  }

  function handleLogged() {
    setOpenSheet(null)
    // Called once immediately for instant feedback on the badge count
    // (0 pending -> 1, right as the sheet closes), and again inside
    // trySync once the actual sync attempt resolves — the second call
    // is what corrects the count back down if it synced immediately,
    // rather than leaving a stale "1 pending" up for however long the
    // request takes.
    refreshQueue()
    setRefreshTick((t) => t + 1)
    trySync('logged')
  }

  return (
    <ErrorBoundary fallback={<AppCrashed />}>
      <div class="app">
        <TopBar
          mode={mode()}
          onOpenConfiguration={() => setMode('configuration')}
          onOpenLedger={() => setMode('ledger')}
          onBack={() => setMode('home')}
        />

        <Show when={mode() === 'configuration'}>
          <Configuration />
        </Show>

        <Show when={mode() === 'ledger'}>
          <Ledger />
        </Show>

        <Show when={mode() === 'home'}>
          <main class="home">
            <Show when={activeBusiness()}>
              <SyncStatus
                info={syncInfo()}
                onOpen={() => setActivityOpen(true)}
                onAction={handleAction}
              />
            </Show>
            <QuickActions
              disabled={!activeBusiness()}
              onExpense={() => setOpenSheet('expense')}
              onTrip={() => setOpenSheet('trip')}
            />
            <Show
              when={activeBusiness()}
              fallback={
                <div class="empty-state">
                  <p>
                    {state.businesses.length === 0
                      ? 'Add a business to start logging.'
                      : 'Pick a business from the top bar to get started.'}
                  </p>
                  <Show when={state.businesses.length === 0}>
                    <button
                      class="btn btn-primary"
                      type="button"
                      onClick={() => setMode('configuration')}
                    >
                      Add a business
                    </button>
                  </Show>
                </div>
              }
            >
              <RecentEntries
                refreshTick={refreshTick()}
                ctx={syncCtx}
                onAction={handleAction}
                onChanged={refreshQueue}
              />
            </Show>
          </main>
        </Show>

        <Show when={openSheet() === 'expense' && activeBusiness()}>
          <ExpenseForm
            business={activeBusiness()}
            onClose={() => setOpenSheet(null)}
            onLogged={handleLogged}
          />
        </Show>
        <Show when={openSheet() === 'trip' && activeBusiness()}>
          <TripForm
            business={activeBusiness()}
            onClose={() => setOpenSheet(null)}
            onLogged={handleLogged}
          />
        </Show>

        <Show when={activityOpen()}>
          <ActivityPanel
            ctx={syncCtx}
            info={syncInfo}
            onAction={handleAction}
            onClose={() => setActivityOpen(false)}
          />
        </Show>

        <Toast toast={toast()} />
      </div>
    </ErrorBoundary>
  )
}
