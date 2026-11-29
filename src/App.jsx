import {
  onMount,
  onCleanup,
  createSignal,
  createMemo,
  createEffect,
  untrack,
  ErrorBoundary,
  Show,
} from 'solid-js'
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
  signInProblem,
  setSignInProblem,
  setSignInTrouble,
  setLastAttempt,
  toast,
  showToast,
  clockSkew,
  setClockSkew,
  storageHealth,
  repairBusinessId,
  setRepairBusinessId,
} from './lib/store.js'
import {
  getAccessToken,
  hasPriorSession,
  initAuth,
  isSignedIn,
  checkExpiry,
  sessionInfo,
  signIn,
} from './lib/google-auth.js'
import { fetchUserProfile } from './lib/google-api.js'
import {
  listEntries,
  retryAllFailed,
  retryEntry,
  requeueEntry,
  retryFailedForBusiness,
  syncOutbox,
} from './lib/outbox.js'
import { listPendingEdits, retryPendingEdits, syncPendingEdits } from './lib/pending-edits.js'
import { syncBusinessListIfDue } from './lib/business-sync.js'
import { goHome, navigate, route } from './lib/router.js'
import { titleOf, visibleRoute } from './lib/routes.js'
import { refreshHealth, setRecoveryHandler } from './lib/storage-repair.js'
import { logActivity } from './lib/activity.js'
import { describeSkew, subscribeClock } from './lib/clock.js'
import { describeSync } from './lib/sync-status.js'
import { checkClientId, describeClientIdProblem } from './lib/client-id.js'
import { describeSignInTrouble } from './lib/sign-in-trouble.js'
import { latestDraft, loadDraft } from './lib/drafts.js'
import { nextRetryTime } from './lib/retry.js'
import { registerSW } from 'virtual:pwa-register'
import TopBar from './components/TopBar.jsx'
import QuickActions from './components/QuickActions.jsx'
import SyncStatus from './components/SyncStatus.jsx'
import ActivityPanel from './components/ActivityPanel.jsx'
import RecentEntries from './components/RecentEntries.jsx'
import ExpenseForm from './components/ExpenseForm.jsx'
import TripForm from './components/TripForm.jsx'
import IncomeForm from './components/IncomeForm.jsx'
import CrashNotice from './components/CrashNotice.jsx'
import UpdateBanner from './components/UpdateBanner.jsx'
import Sheet from './components/Sheet.jsx'
import Toast from './components/Toast.jsx'
import ClockNotice from './components/ClockNotice.jsx'
import InstallApp from './components/InstallApp.jsx'
import CatchUpInvite from './components/CatchUpInvite.jsx'
import { enabledModules } from './lib/modules.js'
import { lazyScreen } from './components/LazyScreen.jsx'

// Not needed to show the home screen, so each comes in its own file when first opened.
const Configuration = lazyScreen(() => import('./components/Configuration.jsx'))
const Ledger = lazyScreen(() => import('./components/Ledger.jsx'))
const Summary = lazyScreen(() => import('./components/Summary.jsx'))
const CatchUp = lazyScreen(() => import('./components/CatchUp.jsx'))
const StorageRepair = lazyScreen(() => import('./components/StorageRepair.jsx'), { quiet: true })

// The client ID this build was made with. One that is missing or plainly wrong
// can't sign anyone in, so it's set aside here and the app says so (see
// client-id.js); CLIENT_ID is null then, and everything that needs a sign-in
// treats the build as not configured.
const CLIENT = checkClientId(import.meta.env.VITE_GOOGLE_CLIENT_ID)
const CLIENT_ID = CLIENT.id
// Before anything is drawn, so a screen never shows a Sign in button first.
setSignInProblem(describeClientIdProblem(CLIENT))

// An entry left unfinished this recently is reopened when the app starts.
const RESUME_DRAFT_WITHIN_MS = 15 * 60 * 1000

export default function App() {
  // 'home' | 'configuration' | 'ledger' | 'summary' — the screen in the address
  // bar (see router.js), so Back and Forward move between them. See TopBar for
  // the navigation buttons.
  // A first visit with no business goes straight to Configuration; it replaces
  // the entry rather than adding one, so Back doesn't land on a screen that
  // only says "add a business".
  if (state.businesses.length === 0 && route() === 'home') {
    navigate('configuration', { replace: true })
  }
  const mode = createMemo(() => visibleRoute(route(), state.businesses.length))
  const setMode = navigate
  // What the tab and the browser's history list call this screen.
  createEffect(() => {
    document.title = titleOf(mode())
  })
  const [openSheet, setOpenSheet] = createSignal(null)
  // What was typed into the form about to open, if the page was lost while it was
  // being filled in (see drafts.js).
  const [formDraft, setFormDraft] = createSignal(null)
  // A new version of the app has been downloaded and is waiting to be swapped in.
  const [updateReady, setUpdateReady] = createSignal(false)
  let applyUpdate = null
  let updateCheck = null
  let swRegistration = null
  // Asks the published address whether there's a newer version. A failure (no
  // signal, say) just means the next check will do.
  const checkForUpdate = () => swRegistration?.update().catch(() => {})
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

  // A failed entry is tried again by itself after a while (see retry.js); this
  // wakes the app for the earliest of them, so that happens while it's open
  // and not only when something else prompts a sync.
  let retryTimer = null
  function scheduleRetry(items) {
    clearTimeout(retryTimer)
    const at = nextRetryTime(items)
    if (at === null) return
    // Never sooner than a minute: an entry that is due but can't be sent (its
    // business's Drive files are in the trash, say) must not make this spin.
    retryTimer = setTimeout(
      () => document.visibilityState === 'visible' && trySync('retry-due'),
      Math.max(60000, at - Date.now()),
    )
  }
  onCleanup(() => clearTimeout(retryTimer))

  async function refreshQueue() {
    const all = await listEntries()
    // Changes to entries already in the Sheet that are waiting to be sent count
    // alongside the entries: to the person, both are "waiting to sync". A change
    // held back because the Sheet was changed too isn't waiting for a retry — it
    // waits for the person, and says so on the entry (and in a message when it
    // happens) — so it isn't counted.
    const edits = await listPendingEdits()
    scheduleRetry([...all, ...edits])
    const count = (status) =>
      all.filter((i) => i.status === status).length +
      edits.filter((r) => r.status === status).length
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

  // Businesses whose Drive files are in the trash or gone, the active one
  // first — what the status strip and each entry say about why they wait.
  const brokenStorage = createMemo(() => {
    const health = storageHealth()
    return state.businesses
      .filter((b) => health[b.id]?.diagnosis.status === 'problem')
      .map((b) => ({ businessId: b.id, name: b.name, ...health[b.id].diagnosis }))
      .sort(
        (a, b) =>
          (b.businessId === state.activeBusinessId) - (a.businessId === state.activeBusinessId),
      )
  })

  const syncCtx = createMemo(() => ({
    configured: Boolean(CLIENT_ID),
    clientIdProblem: signInProblem(),
    online: online(),
    session: session().state,
    running: syncRunning(),
    counts: queue(),
    lastSyncedAt: queue().lastSyncedAt,
    storage: brokenStorage(),
  }))
  const syncInfo = createMemo(() => describeSync(syncCtx(), now()))

  //
  // Looks at every business's Drive files (Drive only answers once the
  // token is good, so this waits for a session). Cheap — four small
  // requests per business — and throttled, because launch, sign-in and
  // coming back to the app all ask at once. `force` is for after something
  // went wrong and the cause is worth knowing now.
  //
  async function checkAllHealth(force = false) {
    if (!navigator.onLine || !isSignedIn()) return
    await Promise.all(
      state.businesses.map((b) =>
        refreshHealth(b, { force }).catch((err) => console.warn('Drive check failed', err)),
      ),
    )
  }

  // Files that were in the trash or gone are back: whatever failed while
  // they were away (or was held) goes out now.
  setRecoveryHandler(async (business) => {
    await retryFailedForBusiness(business.id)
    setRefreshTick((t) => t + 1)
    trySync('recovered', true)
  })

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
    if (
      !force &&
      !(await listEntries()).some((i) => i.status !== 'synced') &&
      !(await listPendingEdits()).some((r) => r.status !== 'conflict')
    ) {
      return
    }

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

    // Entries for a business with no Drive files to go to wait, rather than
    // fail one by one — and a trashed Sheet would otherwise take them
    // silently. The look is throttled unless the person asked for this.
    await checkAllHealth(force)
    const heldBusinessIds = new Set(brokenStorage().map((b) => b.businessId))

    setSyncRunning(true)
    try {
      const { synced, failed } = await syncOutbox(() => state.businesses, {
        force,
        trigger,
        heldBusinessIds,
        onProgress: noteProgress,
      })
      // Then the changes made to entries that were already in the Sheet: they
      // go second, so an entry logged and edited offline is in the Sheet by the
      // time its edit is applied.
      const edits = await syncPendingEdits(() => state.businesses, {
        force,
        heldBusinessIds,
        onProgress: noteProgress,
      })
      setLastAttempt({
        at: new Date().toISOString(),
        trigger,
        result: `${synced + edits.synced} sent, ${failed + edits.failed} failed${
          edits.conflicts > 0 ? `, ${edits.conflicts} need a decision` : ''
        }`,
      })
      if (edits.conflicts > 0) {
        showToast(
          `${edits.conflicts} ${edits.conflicts === 1 ? 'change was' : 'changes were'} held back: the Sheet was changed too. Open the entry to decide.`,
          'error',
        )
      }
      // A failure might be Drive files that vanished mid-pass.
      if (failed + edits.failed > 0) checkAllHealth(true)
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
    if (action === 'resend') {
      try {
        await requeueEntry(item.id)
      } catch (err) {
        return showToast(err.message, 'error')
      }
      setRefreshTick((t) => t + 1)
      return trySync('retry', true)
    }
    if (action === 'repair') {
      return setRepairBusinessId(item?.businessId ?? brokenStorage()[0]?.businessId ?? null)
    }
    if (action === 'retry') {
      if (item) await retryEntry(item.id)
      else {
        await retryAllFailed()
        await retryPendingEdits()
      }
      setRefreshTick((t) => t + 1)
      return trySync('retry', true)
    }
    return trySync('manual', true)
  }

  // Opens a form with the draft it left behind, if there is one.
  async function openForm(kind) {
    const business = activeBusiness()
    setFormDraft(business ? await loadDraft(business.id, kind) : null)
    setOpenSheet(kind)
  }

  onMount(() => {
    // Google's responses tell us the time; a clock that's well off is said so
    // (see ClockNotice) and noted once in the activity log.
    let noted = false
    const stopClock = subscribeClock((skew) => {
      setClockSkew(skew)
      const off = describeSkew(skew)
      if (off && !noted) {
        noted = true
        logActivity(
          'warn',
          `This device's clock is about ${off.amount} ${off.slow ? 'slow' : 'fast'}`,
        )
      }
    })
    onCleanup(stopClock)
    refreshQueue()
    syncSession()

    // Someone who was part-way through an entry when the page was lost (the
    // phone gave its memory to the camera, an update loaded, something broke)
    // lands back in it, not on a home screen that has forgotten.
    const business = activeBusiness()
    if (business && route() === 'home') {
      latestDraft(business.id, RESUME_DRAFT_WITHIN_MS).then((draft) => {
        if (!draft || openSheet()) return
        setFormDraft(draft)
        setOpenSheet(draft.kind)
      })
    }

    // Failures nothing is waiting on still belong in the log that "Copy report"
    // gathers, since a person asking for help can only describe what they saw.
    const onError = (e) => logActivity('error', `Uncaught error — ${e.message}`)
    const onRejection = (e) =>
      logActivity('error', `Unhandled failure — ${e.reason?.message ?? e.reason}`)
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    onCleanup(() => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    })

    // New versions are offered, not forced (see UpdateBanner), and looked for
    // now and then — an installed app can stay open for days. The browser looks
    // by itself when the page loads; this adds every hour, and each time the app
    // comes back to the front (below), since a phone keeps an app it isn't
    // showing suspended rather than reloading it.
    applyUpdate = registerSW({
      onNeedRefresh: () => setUpdateReady(true),
      onRegisteredSW: (_url, registration) => {
        if (!registration) return
        swRegistration = registration
        updateCheck = setInterval(checkForUpdate, 60 * 60 * 1000)
      },
    })
    onCleanup(() => clearInterval(updateCheck))

    const onOnline = () => {
      setOnline(true)
      trySync('online')
      syncBusinessListIfDue()
    }
    const onOffline = () => {
      setOnline(false)
      logActivity('info', 'Went offline')
    }
    // Coming back to the app after it sat in the background is the
    // likeliest moment for a lapsed token and a waiting entry.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      checkExpiry()
      syncSession()
      setNow(Date.now())
      trySync('foreground')
      checkAllHealth()
      syncBusinessListIfDue()
      checkForUpdate()
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisible)
    const clock = setInterval(() => {
      checkExpiry()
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
      const problem = signInProblem()
      console.warn(`${problem.title}. ${problem.detail} ${problem.fix}`)
      logActivity('error', `${problem.title} — ${problem.detail}`)
      return
    }

    let firstResponse = true
    initAuth(CLIENT_ID, ({ signedIn, error, expired, interactive }) => {
      const wasSignedIn = state.signedIn
      syncSession()
      setSignedIn(signedIn)
      if (signedIn) {
        setSignInTrouble(null)
        loadProfile()
        // This callback also fires on every silent token refresh; only a
        // change of state (or an explicit sign-in) is a reason to sync.
        if (!wasSignedIn || signInRequested) {
          logActivity('info', 'Signed in to Google')
          trySync(firstResponse ? 'startup' : 'sign-in')
          checkAllHealth()
          // Another device may know businesses this one doesn't (and the
          // other way round).
          syncBusinessListIfDue()
        }
      } else {
        setProfile(null)
        logActivity(
          'warn',
          expired
            ? 'Google session expired'
            : error
              ? `Google sign-in didn't complete (${error})`
              : 'Not signed in to Google',
        )
        // Only for a sign-in someone asked for: a refresh that fails quietly
        // in the background is the status strip's to report, not a toast's.
        if (error && interactive) {
          setSignInTrouble(error)
          showToast(describeSignInTrouble(error).short, 'error')
        }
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

  // Only one sheet is ever open: the repair sheet takes over from the
  // activity panel or a form that was showing.
  createEffect(() => {
    if (!repairBusinessId()) return
    setActivityOpen(false)
    setOpenSheet(null)
  })

  // Switching business is a fine moment to make sure its files are there.
  createEffect(() => {
    if (state.signedIn && state.activeBusinessId) untrack(() => checkAllHealth())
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

  // A screen that throws is replaced by this; the top bar and the other screens
  // keep working. Going home, or trying again, remounts it.
  const screenCrashed = (err, reset) => (
    <CrashNotice
      scope="screen"
      error={err}
      onRetry={reset}
      onHome={() => {
        goHome()
        reset()
      }}
    />
  )

  return (
    <ErrorBoundary fallback={(err) => <CrashNotice scope="app" error={err} />}>
      <div class="app">
        <Show when={updateReady()}>
          <UpdateBanner onUpdate={() => applyUpdate?.(true)} />
        </Show>
        <TopBar
          mode={mode()}
          onOpenConfiguration={() => setMode('configuration')}
          onOpenLedger={() => setMode('ledger')}
          onOpenSummary={() => setMode('summary')}
          onBack={goHome}
        />

        <Show when={mode() === 'configuration'}>
          <ErrorBoundary fallback={screenCrashed}>
            <Configuration />
          </ErrorBoundary>
        </Show>

        <Show when={mode() === 'ledger'}>
          <ErrorBoundary fallback={screenCrashed}>
            <Ledger
              refreshTick={refreshTick()}
              onQueued={() => {
                refreshQueue()
                trySync('edit')
              }}
              onOpenSummary={() => setMode('summary')}
            />
          </ErrorBoundary>
        </Show>

        <Show when={mode() === 'summary'}>
          <ErrorBoundary fallback={screenCrashed}>
            <Summary onOpenLedger={() => setMode('ledger')} />
          </ErrorBoundary>
        </Show>

        <Show when={mode() === 'catchup'}>
          <ErrorBoundary fallback={screenCrashed}>
            <CatchUp onLogged={handleLogged} />
          </ErrorBoundary>
        </Show>

        <Show when={mode() === 'home'}>
          <ErrorBoundary fallback={screenCrashed}>
            <main class="home">
              <ClockNotice skew={clockSkew()} />
              <InstallApp variant="invite" />
              <Show when={activeBusiness()}>
                <SyncStatus
                  info={syncInfo()}
                  onOpen={() => setActivityOpen(true)}
                  onAction={handleAction}
                />
              </Show>
              <QuickActions
                modules={enabledModules(activeBusiness())}
                disabled={!activeBusiness()}
                onExpense={() => openForm('expense')}
                onTrip={() => openForm('trip')}
                onIncome={() => openForm('income')}
              />
              <CatchUpInvite onOpen={() => setMode('catchup')} />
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
                  onQueued={() => {
                    refreshQueue()
                    trySync('edit')
                  }}
                />
              </Show>
            </main>
          </ErrorBoundary>
        </Show>

        <ErrorBoundary
          fallback={(err) => (
            <Sheet title="Something went wrong" onClose={() => setOpenSheet(null)}>
              <CrashNotice scope="form" error={err} onRetry={() => setOpenSheet(null)} />
            </Sheet>
          )}
        >
          <Show when={openSheet() === 'expense' && activeBusiness()}>
            <ExpenseForm
              business={activeBusiness()}
              draft={formDraft()}
              onClose={() => setOpenSheet(null)}
              onLogged={handleLogged}
            />
          </Show>
          <Show when={openSheet() === 'trip' && activeBusiness()}>
            <TripForm
              business={activeBusiness()}
              draft={formDraft()}
              onClose={() => setOpenSheet(null)}
              onLogged={handleLogged}
            />
          </Show>
          <Show when={openSheet() === 'income' && activeBusiness()}>
            <IncomeForm
              business={activeBusiness()}
              draft={formDraft()}
              onClose={() => setOpenSheet(null)}
              onLogged={handleLogged}
            />
          </Show>
        </ErrorBoundary>

        <Show when={activityOpen()}>
          <ActivityPanel
            ctx={syncCtx}
            info={syncInfo}
            onAction={handleAction}
            onClose={() => setActivityOpen(false)}
          />
        </Show>

        <Show when={repairBusinessId()}>
          <StorageRepair
            businessId={repairBusinessId()}
            onClose={() => setRepairBusinessId(null)}
          />
        </Show>

        <Toast toast={toast()} />
      </div>
    </ErrorBoundary>
  )
}
