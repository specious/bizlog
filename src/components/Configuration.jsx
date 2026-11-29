import { createSignal, createResource, For, Show } from 'solid-js'
import {
  state,
  session,
  addBusiness,
  importBusinesses,
  showToast,
  storageHealth,
  setRepairBusinessId,
  signInProblem,
} from '../lib/store.js'
import { signIn, signOut, isSignedIn } from '../lib/google-auth.js'
import { provisionBusiness, verifySpreadsheet, verifyFolder } from '../lib/google-api.js'
import { exportConfigBlob, parseConfigImport } from '../lib/config.js'
import { businessSyncStatus, syncBusinessList } from '../lib/business-sync.js'
import { formatAgo } from '../lib/sync-status.js'
import { BUILD } from '../lib/build.js'
import {
  backupStats,
  backupsEnabled,
  backupsTick,
  deleteReceiptCopies,
  setBackupsEnabled,
} from '../lib/backups.js'
import { formatBytes } from '../lib/attachments.js'
import { makeId } from '../lib/id.js'
import { initials } from '../lib/format.js'
import FieldLabel from './FieldLabel.jsx'
import RemoveBusiness from './RemoveBusiness.jsx'
import ShareBusiness from './ShareBusiness.jsx'
import ModulePicker from './ModulePicker.jsx'
import ModulesSheet from './ModulesSheet.jsx'
import BusinessName from './BusinessName.jsx'
import {
  DEFAULT_MODULES,
  NEW_BUSINESS_MODULES,
  describeModules,
  enabledModules,
  normalizeModules,
} from '../lib/modules.js'
import ConfirmDialog from './ConfirmDialog.jsx'
import Icon from './Icon.jsx'
import InstallApp from './InstallApp.jsx'
import { SignInHint, SignInSetupCard } from './SignInNotices.jsx'

const EMPTY_MANUAL = {
  name: '',
  spreadsheetId: '',
  driveFolderId: '',
  expensesFolderId: '',
  tripsFolderId: '',
}

export default function Configuration() {
  const [newName, setNewName] = createSignal('')
  const [creating, setCreating] = createSignal(false)
  // What a business being created will track, and the business whose setting is
  // being changed (see modules.js).
  const [newModules, setNewModules] = createSignal([...NEW_BUSINESS_MODULES])
  const [modulesId, setModulesId] = createSignal(null)
  const [createStep, setCreateStep] = createSignal('')
  const [manual, setManual] = createSignal({ ...EMPTY_MANUAL })
  const [verifying, setVerifying] = createSignal(false)
  const [removingId, setRemovingId] = createSignal(null)
  const [sharingId, setSharingId] = createSignal(null)
  // The business being renamed in its row, and the name typed so far. Kept here
  // rather than in the row, which a sync can replace while someone is typing.
  const [renamingId, setRenamingId] = createSignal(null)
  const [renameDraft, setRenameDraft] = createSignal('')
  // Which confirmation is open: 'backups-off', 'free-space', or null.
  const [confirming, setConfirming] = createSignal(null)
  // A config file that's been read and checked, waiting for a yes.
  const [pendingImport, setPendingImport] = createSignal(null)

  // What's being kept on this device, re-read whenever it changes.
  const [stats] = createResource(backupsTick, () => backupStats())
  const [freeing, setFreeing] = createSignal(false)
  // What the free-space question was asked about. The live stats change as
  // the copies are deleted, and the dialog must not rewrite itself mid-way.
  const [freeSnapshot, setFreeSnapshot] = createSignal(null)

  function handleToggleBackups(e) {
    const on = e.currentTarget.checked
    if (on) {
      setBackupsEnabled(true)
      showToast('Receipt backups are on')
      return
    }
    // The box stays as it was until the person has been told what it means.
    e.currentTarget.checked = true
    setConfirming('backups-off')
  }

  function turnBackupsOff() {
    setBackupsEnabled(false)
    showToast('Receipt backups are off', 'error')
  }

  async function freeSpace() {
    setFreeing(true)
    try {
      const freed = await deleteReceiptCopies()
      showToast(`Freed ${formatBytes(freed)}`)
    } catch (err) {
      throw new Error(`Couldn't delete the copies: ${err.message}`, { cause: err })
    } finally {
      setFreeing(false)
    }
  }

  const signInFirst = () =>
    session().state === 'expired'
      ? 'Your Google session expired — sign in again'
      : 'Sign in with Google first'

  async function handleCreate() {
    if (!newName().trim()) return
    if (!isSignedIn()) {
      showToast(signInFirst(), 'error')
      return
    }
    setCreating(true)
    setCreateStep('Connecting to Google Drive…')
    try {
      const provisioned = await provisionBusiness(newName().trim(), setCreateStep)
      addBusiness({
        id: makeId(),
        name: newName().trim(),
        emoji: '',
        createdAt: new Date().toISOString(),
        modules: normalizeModules(newModules()) ?? [...DEFAULT_MODULES],
        ...provisioned,
      })
      showToast(`Created "${newName().trim()}" in Drive`)
      setNewName('')
    } catch (err) {
      showToast(`Couldn't create business: ${err.message}`, 'error')
    }
    setCreating(false)
  }

  async function handleManualAdd() {
    const m = manual()
    if (
      !m.name.trim() ||
      !m.spreadsheetId.trim() ||
      !m.driveFolderId.trim() ||
      !m.expensesFolderId.trim() ||
      !m.tripsFolderId.trim()
    ) {
      showToast('Fill in every field', 'error')
      return
    }
    if (!isSignedIn()) {
      showToast(signInFirst(), 'error')
      return
    }
    setVerifying(true)
    // allSettled rather than all — so a wrong spreadsheet ID AND a wrong
    // folder ID are both reported together, instead of the user fixing
    // one only to be surprised by the other on the next attempt.
    const results = await Promise.allSettled([
      verifySpreadsheet(m.spreadsheetId.trim()),
      verifyFolder(m.driveFolderId.trim()),
      verifyFolder(m.expensesFolderId.trim()),
      verifyFolder(m.tripsFolderId.trim()),
    ])
    const failures = results.filter((r) => r.status === 'rejected').map((r) => r.reason.message)
    if (failures.length > 0) {
      showToast(failures.join(' '), 'error')
      setVerifying(false)
      return
    }
    try {
      addBusiness({
        id: makeId(),
        name: m.name.trim(),
        emoji: '',
        spreadsheetId: m.spreadsheetId.trim(),
        driveFolderId: m.driveFolderId.trim(),
        expensesFolderId: m.expensesFolderId.trim(),
        tripsFolderId: m.tripsFolderId.trim(),
        createdAt: new Date().toISOString(),
      })
    } catch (err) {
      // Nothing was added — what was typed is still in the form.
      showToast(`Couldn't add the business: ${err.message}`, 'error')
      setVerifying(false)
      return
    }
    setManual({ ...EMPTY_MANUAL })
    showToast(`Added "${m.name.trim()}"`)
    setVerifying(false)
  }

  function handleExport() {
    const blob = exportConfigBlob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'bizlog-config.json'
    a.click()
    // Deferred rather than immediate — revoking the object URL in the
    // same tick as click() is usually fine, but isn't guaranteed to be
    // safe across every browser's download-handoff timing. A 0ms
    // setTimeout runs after the current task, once the download has
    // definitely been handed off.
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  // Reading a file only checks it and works out what it would change; the
  // list isn't touched until it's been confirmed (see confirmImport). Importing
  // only ever adds (see mergeImported), so what the person is asked is what's
  // new and what's replaced.
  async function handleImport(e) {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const incoming = parseConfigImport(await file.text())
      const current = state.businesses
      setPendingImport({
        fileName: file.name,
        incoming,
        added: incoming.filter((b) => !current.some((c) => c.id === b.id)),
        replaced: incoming.filter((b) =>
          current.some(
            (c) =>
              c.id === b.id &&
              (c.spreadsheetId !== b.spreadsheetId ||
                c.driveFolderId !== b.driveFolderId ||
                c.expensesFolderId !== b.expensesFolderId ||
                c.tripsFolderId !== b.tripsFolderId ||
                c.name !== b.name),
          ),
        ),
      })
    } catch (err) {
      showToast(`Import failed: ${err.message}`, 'error')
    } finally {
      // Without this, re-selecting the exact same file path after fixing
      // and re-picking it may not fire another change event in every
      // browser, silently stranding a failed import with no visible retry.
      e.target.value = ''
    }
  }

  function confirmImport() {
    const { incoming } = pendingImport()
    importBusinesses(incoming)
    showToast(`Imported ${incoming.length} business${incoming.length === 1 ? '' : 'es'}`)
  }

  const listStatus = () => {
    const s = businessSyncStatus()
    if (!state.signedIn) return 'Sign in to keep your businesses in step across devices.'
    if (s.state === 'syncing') return 'Syncing with your Google Drive…'
    if (s.state === 'error') return `Couldn’t sync: ${s.error}`
    if (s.at) return `In step with your Google Drive · ${formatAgo(s.at)}`
    return 'Not synced yet this session.'
  }

  return (
    <main class="configuration">
      <Show when={!state.signedIn && signInProblem()}>
        <SignInSetupCard />
      </Show>
      <Show when={!state.signedIn && !signInProblem()}>
        <div class="card auth-card">
          <p class="account-status">
            <span class="status-dot status-dot-off" aria-hidden="true" />
            {session().state === 'expired' ? 'Google session expired' : 'Not signed in'}
          </p>
          <p>
            {session().state === 'expired'
              ? 'Your sign-in timed out, which Google does after about an hour. Sign in again to create businesses and sync entries — nothing you logged is lost.'
              : 'Sign in with Google to create businesses and sync entries.'}
          </p>
          <button
            class="btn btn-primary btn-block"
            type="button"
            disabled={!state.authReady}
            onClick={() => signIn()}
          >
            {state.authReady
              ? session().state === 'expired'
                ? 'Sign in again'
                : 'Sign in with Google'
              : 'Loading…'}
          </button>
          <SignInHint />
        </div>
      </Show>

      <Show when={state.signedIn}>
        <section class="card auth-card account-card" aria-label="Google account">
          <p class="account-status">
            <span class="status-dot" aria-hidden="true" />
            Signed in with Google
          </p>
          <div class="account-identity">
            <span class="avatar" aria-hidden="true">
              {initials(state.profile?.name, state.profile?.email)}
              {/* Drawn over the initials, which stay as the fallback: no
                  photo on the account, a slow load, or a failed one.
                  No referrer, because Google's avatar host can refuse
                  requests that carry one. */}
              <Show when={state.profile?.picture}>
                <img
                  src={state.profile.picture}
                  alt=""
                  referrerpolicy="no-referrer"
                  onError={(e) => e.currentTarget.remove()}
                />
              </Show>
            </span>
            <div class="account-text">
              <strong class="account-name">
                {state.profile?.name || state.profile?.email || 'Google account'}
              </strong>
              <Show when={state.profile?.name && state.profile?.email}>
                <span class="account-email">{state.profile.email}</span>
              </Show>
            </div>
          </div>
          <button class="btn btn-secondary account-signout" type="button" onClick={() => signOut()}>
            Sign out
          </button>
        </section>
      </Show>

      <div class="config-columns">
        <div class="config-col">
          <section class="card businesses-card">
            <div class="card-head">
              <h2>Your businesses</h2>
              <Show when={state.signedIn && businessSyncStatus().state !== 'syncing'}>
                <button type="button" class="text-btn" onClick={() => syncBusinessList()}>
                  Sync now
                </button>
              </Show>
            </div>
            <Show when={state.businesses.length === 0}>
              <p class="empty-hint">None yet — add one below.</p>
            </Show>
            <p class="hint business-sync" data-state={businessSyncStatus().state}>
              {listStatus()}
            </p>
            <ul class="business-list">
              <For each={state.businesses}>
                {(b) => (
                  <li class="business-row">
                    <div class="business-info">
                      <BusinessName
                        business={b}
                        editing={renamingId() === b.id}
                        draft={renameDraft()}
                        onDraft={setRenameDraft}
                        onStart={() => {
                          setRenameDraft(b.name)
                          setRenamingId(b.id)
                        }}
                        onStop={() => setRenamingId(null)}
                      />
                      <Show when={storageHealth()[b.id]?.diagnosis.status === 'problem'}>
                        <button
                          type="button"
                          class="business-problem"
                          data-tone={storageHealth()[b.id].diagnosis.tone}
                          onClick={() => setRepairBusinessId(b.id)}
                        >
                          <Icon name="alert" /> {storageHealth()[b.id].diagnosis.title} — fix this
                        </button>
                      </Show>
                      <Show when={renamingId() !== b.id}>
                        <p class="business-tracks">
                          Tracks {describeModules(enabledModules(b)).toLowerCase()} ·{' '}
                          <button type="button" class="text-btn" onClick={() => setModulesId(b.id)}>
                            Change
                          </button>
                        </p>
                        <div class="business-links">
                          <a
                            href={`https://docs.google.com/spreadsheets/d/${b.spreadsheetId}/edit`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Sheet
                          </a>
                          <a
                            href={`https://drive.google.com/drive/folders/${b.driveFolderId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Folder
                          </a>
                        </div>
                      </Show>
                    </div>
                    <Show when={renamingId() !== b.id}>
                      <div class="business-actions">
                        <button
                          class="icon-btn"
                          type="button"
                          onClick={() => setSharingId(b.id)}
                          aria-label={`Share ${b.name}`}
                          title="Share with your accountant"
                        >
                          <Icon name="share" />
                        </button>
                        <button
                          class="icon-btn"
                          type="button"
                          onClick={() => setRemovingId(b.id)}
                          aria-label={`Remove ${b.name}`}
                        >
                          <Icon name="trash" />
                        </button>
                      </div>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </section>

          <section class="card add-business-card">
            <h2>Add a business</h2>
            <p class="hint">
              Creates a folder and a Sheet in your Drive in one tap, inside a single “Bizlog”
              folder.
            </p>
            <details class="manual-details">
              <summary>Want them somewhere else?</summary>
              <p class="hint">
                Drag the business folder anywhere in Google Drive — into an existing “Accounting”
                folder, or a shared one for your accountant. Bizlog follows it by ID, so nothing
                breaks. To use a Sheet and folder you already have, add them manually below.
              </p>
            </details>
            <div class="field">
              <FieldLabel for="new-business-name">Business name</FieldLabel>
              <input
                id="new-business-name"
                type="text"
                placeholder="e.g. Acme Consulting"
                value={newName()}
                onInput={(e) => setNewName(e.target.value)}
              />
            </div>
            <ModulePicker value={newModules()} onChange={setNewModules} disabled={creating()} />
            <button
              class="btn btn-primary btn-block"
              type="button"
              disabled={creating() || !newName().trim() || newModules().length === 0}
              onClick={handleCreate}
            >
              {creating() ? 'Creating in Drive…' : 'Create business'}
            </button>
            <Show when={creating()}>
              <p class="hint create-progress" role="status" aria-live="polite">
                <span class="create-progress-icon">
                  <Icon name="sync" />
                </span>{' '}
                {createStep()}
                <span class="create-progress-note">
                  This usually takes 5–15 seconds. Keep this page open.
                </span>
              </p>
            </Show>

            <details class="manual-details">
              <summary>Already have a Sheet? Add it manually</summary>
              <div class="field">
                <FieldLabel for="manual-name">Business name</FieldLabel>
                <input
                  id="manual-name"
                  type="text"
                  value={manual().name}
                  onInput={(e) => setManual({ ...manual(), name: e.target.value })}
                />
              </div>
              <div class="field">
                <FieldLabel for="manual-sheet">
                  Spreadsheet ID <span class="hint">from the sheet's URL</span>
                </FieldLabel>
                <input
                  id="manual-sheet"
                  type="text"
                  value={manual().spreadsheetId}
                  onInput={(e) => setManual({ ...manual(), spreadsheetId: e.target.value })}
                />
              </div>
              <div class="field">
                <FieldLabel for="manual-folder">
                  Drive folder ID <span class="hint">from the folder's URL</span>
                </FieldLabel>
                <input
                  id="manual-folder"
                  type="text"
                  value={manual().driveFolderId}
                  onInput={(e) => setManual({ ...manual(), driveFolderId: e.target.value })}
                />
              </div>
              <div class="field">
                <FieldLabel for="manual-expenses">Expenses subfolder ID</FieldLabel>
                <input
                  id="manual-expenses"
                  type="text"
                  value={manual().expensesFolderId}
                  onInput={(e) => setManual({ ...manual(), expensesFolderId: e.target.value })}
                />
              </div>
              <div class="field">
                <FieldLabel for="manual-trips">Trips subfolder ID</FieldLabel>
                <input
                  id="manual-trips"
                  type="text"
                  value={manual().tripsFolderId}
                  onInput={(e) => setManual({ ...manual(), tripsFolderId: e.target.value })}
                />
              </div>
              <button
                class="btn btn-secondary btn-block"
                type="button"
                disabled={verifying()}
                onClick={handleManualAdd}
              >
                {verifying() ? 'Checking…' : 'Add business'}
              </button>
            </details>
          </section>
        </div>
        <div class="config-col">
          <InstallApp variant="card" />
          <section class="card backups-card">
            <h2>Receipt backups</h2>
            <label class="repair-check">
              <input type="checkbox" checked={backupsEnabled()} onChange={handleToggleBackups} />
              <span>
                Keep a copy of every receipt on this device
                <span class="hint">
                  {' '}
                  Once a receipt is in Google Drive, a copy stays here too — so if the Drive folder
                  is ever deleted, Bizlog can put the receipts back.
                </span>
              </span>
            </label>
            <Show when={!backupsEnabled()}>
              <p class="repair-error">
                <Icon name="alert" /> Backups are off. New receipts will exist only in Google Drive
                once they’re sent.
              </p>
            </Show>
            <Show when={stats()}>
              <p class="hint">
                <Show
                  when={stats().files > 0}
                  fallback="No receipt copies are being kept on this device."
                >
                  Holding {stats().files} receipt {stats().files === 1 ? 'file' : 'files'} for{' '}
                  {stats().withFiles} {stats().withFiles === 1 ? 'entry' : 'entries'} —{' '}
                  {formatBytes(stats().bytes)} on this device.
                </Show>
              </p>
              <button
                class="btn btn-secondary btn-block"
                type="button"
                disabled={freeing() || !(stats().files > 0)}
                onClick={() => {
                  setFreeSnapshot(stats())
                  setConfirming('free-space')
                }}
              >
                {freeing() ? 'Deleting…' : 'Delete receipt copies to free up space…'}
              </button>
            </Show>
          </section>

          <section class="card backup-card">
            <h2>Backup</h2>
            <p class="hint">
              Your list of businesses is kept in your Google Drive, so a new phone or laptop finds
              it when you sign in. This saves a copy as a file too, and can add businesses from one.
            </p>
            <div class="button-row">
              <button class="btn btn-secondary" type="button" onClick={handleExport}>
                Export config
              </button>
              <label class="btn btn-secondary file-btn">
                Add from file
                <input type="file" accept="application/json" onChange={handleImport} />
              </label>
            </div>
          </section>
        </div>
      </div>

      <p class="build-id">
        Bizlog <span class="mono">{BUILD}</span>
      </p>

      <Show when={confirming() === 'backups-off'}>
        <ConfirmDialog
          title="Turn off receipt backups?"
          tone="danger"
          confirmLabel="Turn off backups"
          onConfirm={turnBackupsOff}
          onClose={() => setConfirming(null)}
        >
          <p>
            From now on, once a receipt has been sent to Google Drive, Bizlog will not keep a copy
            on this device — Drive will be the only place it exists.
          </p>
          <ul class="confirm-points">
            <li>
              If that Drive folder is ever deleted for good (or emptied from the trash), or your
              Google account is lost, those receipts cannot be recovered by Bizlog or by anyone.
              Receipts are part of your tax records.
            </li>
            <li>Receipts that are still waiting to send are not affected.</li>
            <li>Copies already on this device are kept unless you delete them.</li>
          </ul>
        </ConfirmDialog>
      </Show>

      <Show when={confirming() === 'free-space' && freeSnapshot()}>
        <ConfirmDialog
          title={`Delete ${freeSnapshot().files} receipt ${freeSnapshot().files === 1 ? 'copy' : 'copies'}?`}
          tone="danger"
          confirmLabel={`Delete ${formatBytes(freeSnapshot().bytes)} of copies`}
          busyLabel="Deleting…"
          onConfirm={freeSpace}
          onClose={() => setConfirming(null)}
        >
          <p>
            The on-device copies of {freeSnapshot().files} receipt{' '}
            {freeSnapshot().files === 1 ? 'file' : 'files'} ({formatBytes(freeSnapshot().bytes)})
            are deleted.
          </p>
          <ul class="confirm-points">
            <li>The receipts stay in Google Drive and in your Sheet — nothing there changes.</li>
            <li>
              What you give up is the ability to put them back if the Drive files are ever lost.
            </li>
            <li>
              The entries themselves are still remembered, so a rebuilt Sheet could get their rows
              back, but without receipts.
            </li>
            <li>This can’t be undone.</li>
          </ul>
        </ConfirmDialog>
      </Show>

      <Show when={pendingImport()}>
        <ConfirmDialog
          title={`Add the ${pendingImport().incoming.length} ${pendingImport().incoming.length === 1 ? 'business' : 'businesses'} in this file?`}
          confirmLabel="Add them"
          onConfirm={confirmImport}
          onClose={() => setPendingImport(null)}
        >
          <p>
            Adding from <strong>{pendingImport().fileName}</strong> puts these businesses on this
            device, and in your Google Drive’s shared list. Nothing already here is removed, and
            nothing in Google Drive changes.
          </p>
          <ul class="confirm-points">
            <li>
              <strong>In the file:</strong>{' '}
              {pendingImport()
                .incoming.map((b) => b.name)
                .join(', ')}
            </li>
            <Show when={pendingImport().added.length === 0}>
              <li>They’re all here already.</li>
            </Show>
            <Show when={pendingImport().replaced.length > 0}>
              <li>
                <strong>Updated from the file:</strong>{' '}
                {pendingImport()
                  .replaced.map((b) => b.name)
                  .join(', ')}{' '}
                — their Sheet and folder links are replaced by the file’s.
              </li>
            </Show>
          </ul>
        </ConfirmDialog>
      </Show>

      <Show when={removingId()}>
        <RemoveBusiness businessId={removingId()} onClose={() => setRemovingId(null)} />
      </Show>

      <Show when={modulesId()}>
        <ModulesSheet
          business={state.businesses.find((b) => b.id === modulesId())}
          onClose={() => setModulesId(null)}
        />
      </Show>
      <Show when={sharingId() && state.businesses.find((b) => b.id === sharingId())}>
        <ShareBusiness
          business={state.businesses.find((b) => b.id === sharingId())}
          onClose={() => setSharingId(null)}
        />
      </Show>
    </main>
  )
}
