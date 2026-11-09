import { onMount, onCleanup, createSignal, ErrorBoundary, Show } from 'solid-js'
import {
  state,
  activeBusiness,
  setSignedIn,
  setAuthReady,
  setProfile,
  pendingCount,
  setPendingCount,
  toast,
  showToast,
} from './lib/store.js'
import { initAuth, isSignedIn } from './lib/google-auth.js'
import { fetchUserProfile } from './lib/google-api.js'
import { listEntries, syncOutbox } from './lib/outbox.js'
import TopBar from './components/TopBar.jsx'
import QuickActions from './components/QuickActions.jsx'
import SyncNotice from './components/SyncNotice.jsx'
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

  async function refreshQueue() {
    const all = await listEntries()
    setPendingCount(all.filter((i) => i.status !== 'synced').length)
  }

  //
  // force=true is reserved for an explicit user action (a tap on the sync
  // badge, or an individual entry's Retry button) — it bypasses the
  // auto-retry backoff cap and gives feedback even when there's nothing
  // to do, which a silent background sync deliberately doesn't.
  //
  async function trySync(force = false) {
    if (state.businesses.length === 0) return
    if (!navigator.onLine) {
      if (force) showToast("You're offline — entries will sync once you're back online", 'error')
      return
    }
    if (!isSignedIn()) {
      if (force) showToast('Sign in with Google to sync your entries', 'error')
      return
    }
    await syncOutbox(state.businesses, { force, onProgress: refreshQueue })
    await refreshQueue()
    setRefreshTick((t) => t + 1)
  }

  onMount(() => {
    refreshQueue()

    const onOnline = () => trySync()
    window.addEventListener('online', onOnline)
    onCleanup(() => window.removeEventListener('online', onOnline))

    if (!CLIENT_ID) {
      console.warn('VITE_GOOGLE_CLIENT_ID is not set — see README to configure Google sign-in.')
      return
    }

    initAuth(CLIENT_ID, ({ signedIn }) => {
      setSignedIn(signedIn)
      if (signedIn) {
        loadProfile()
        trySync()
      } else {
        setProfile(null)
      }
    })
      .then(() => setAuthReady(true))
      .catch((err) => {
        console.error('Failed to initialize Google auth', err)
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
    trySync()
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
            <Show when={pendingCount() > 0}>
              <SyncNotice count={pendingCount()} onSync={() => trySync(true)} />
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
              <RecentEntries refreshTick={refreshTick()} onRetry={() => trySync(true)} />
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

        <Toast toast={toast()} />
      </div>
    </ErrorBoundary>
  )
}
