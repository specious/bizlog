import { createSignal, For, Show } from 'solid-js'
import { state, addBusiness, removeBusiness, replaceBusinesses, showToast } from '../lib/store.js'
import { signIn, signOut, isSignedIn } from '../lib/google-auth.js'
import { provisionBusiness, verifySpreadsheet, verifyFolder } from '../lib/google-api.js'
import { exportConfigBlob, parseConfigImport } from '../lib/config.js'
import { deleteEntriesForBusiness } from '../lib/outbox.js'
import { makeId } from '../lib/id.js'
import { initials } from '../lib/format.js'
import FieldLabel from './FieldLabel.jsx'
import Icon from './Icon.jsx'

const EMPTY_MANUAL = {
  name: '',
  spreadsheetId: '',
  driveFolderId: '',
  receiptsFolderId: '',
  tripsFolderId: '',
}

export default function Configuration() {
  const [newName, setNewName] = createSignal('')
  const [creating, setCreating] = createSignal(false)
  const [manual, setManual] = createSignal({ ...EMPTY_MANUAL })
  const [verifying, setVerifying] = createSignal(false)

  async function handleCreate() {
    if (!newName().trim()) return
    if (!isSignedIn()) {
      showToast('Sign in with Google first', 'error')
      return
    }
    setCreating(true)
    try {
      const provisioned = await provisionBusiness(newName().trim())
      addBusiness({
        id: makeId(),
        name: newName().trim(),
        emoji: '',
        createdAt: new Date().toISOString(),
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
      !m.receiptsFolderId.trim() ||
      !m.tripsFolderId.trim()
    ) {
      showToast('Fill in every field', 'error')
      return
    }
    if (!isSignedIn()) {
      showToast('Sign in with Google first', 'error')
      return
    }
    setVerifying(true)
    // allSettled rather than all — so a wrong spreadsheet ID AND a wrong
    // folder ID are both reported together, instead of the user fixing
    // one only to be surprised by the other on the next attempt.
    const results = await Promise.allSettled([
      verifySpreadsheet(m.spreadsheetId.trim()),
      verifyFolder(m.driveFolderId.trim()),
      verifyFolder(m.receiptsFolderId.trim()),
      verifyFolder(m.tripsFolderId.trim()),
    ])
    const failures = results.filter((r) => r.status === 'rejected').map((r) => r.reason.message)
    if (failures.length > 0) {
      showToast(failures.join(' '), 'error')
      setVerifying(false)
      return
    }
    addBusiness({
      id: makeId(),
      name: m.name.trim(),
      emoji: '',
      spreadsheetId: m.spreadsheetId.trim(),
      driveFolderId: m.driveFolderId.trim(),
      receiptsFolderId: m.receiptsFolderId.trim(),
      tripsFolderId: m.tripsFolderId.trim(),
      createdAt: new Date().toISOString(),
    })
    setManual({ ...EMPTY_MANUAL })
    showToast(`Added "${m.name.trim()}"`)
    setVerifying(false)
  }

  function handleRemove(id, name) {
    const ok = window.confirm(
      `Remove "${name}" from Bizlog? Nothing in Drive is deleted — this only forgets it on this device.`,
    )
    if (!ok) return
    removeBusiness(id)
    deleteEntriesForBusiness(id).catch((err) => {
      // Best-effort cleanup — if it fails, a few orphaned local records
      // remain, harmless and invisible, but worth a trace for debugging.
      console.warn('Failed to clean up local entries for removed business', err)
    })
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

  async function handleImport(e) {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const businesses = parseConfigImport(text)
      replaceBusinesses(businesses)
      showToast(`Imported ${businesses.length} business${businesses.length === 1 ? '' : 'es'}`)
    } catch (err) {
      showToast(`Import failed: ${err.message}`, 'error')
    } finally {
      // Without this, re-selecting the exact same file path after fixing
      // and re-picking it may not fire another change event in every
      // browser, silently stranding a failed import with no visible retry.
      e.target.value = ''
    }
  }

  return (
    <main class="configuration">
      <Show when={!state.signedIn}>
        <div class="card auth-card">
          <p class="account-status">
            <span class="status-dot status-dot-off" aria-hidden="true" />
            Not signed in
          </p>
          <p>Sign in with Google to create businesses and sync entries.</p>
          <button
            class="btn btn-primary btn-block"
            type="button"
            disabled={!state.authReady}
            onClick={() => signIn()}
          >
            {state.authReady ? 'Sign in with Google' : 'Loading…'}
          </button>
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

      <section class="card businesses-card">
        <h2>Your businesses</h2>
        <Show when={state.businesses.length === 0}>
          <p class="empty-hint">None yet — add one below.</p>
        </Show>
        <ul class="business-list">
          <For each={state.businesses}>
            {(b) => (
              <li class="business-row">
                <div class="business-info">
                  <strong>{b.name}</strong>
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
                </div>
                <button
                  class="icon-btn"
                  type="button"
                  onClick={() => handleRemove(b.id, b.name)}
                  aria-label={`Remove ${b.name}`}
                >
                  <Icon name="trash" />
                </button>
              </li>
            )}
          </For>
        </ul>
      </section>

      <section class="card add-business-card">
        <h2>Add a business</h2>
        <p class="hint">Creates a Drive folder + Sheet for you in one tap.</p>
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
        <button
          class="btn btn-primary btn-block"
          type="button"
          disabled={creating() || !newName().trim()}
          onClick={handleCreate}
        >
          {creating() ? 'Creating in Drive…' : 'Create business'}
        </button>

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
            <FieldLabel for="manual-receipts">Receipts subfolder ID</FieldLabel>
            <input
              id="manual-receipts"
              type="text"
              value={manual().receiptsFolderId}
              onInput={(e) => setManual({ ...manual(), receiptsFolderId: e.target.value })}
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

      <section class="card backup-card">
        <h2>Backup</h2>
        <p class="hint">Move your business list to another phone or laptop.</p>
        <div class="button-row">
          <button class="btn btn-secondary" type="button" onClick={handleExport}>
            Export config
          </button>
          <label class="btn btn-secondary file-btn">
            Import config
            <input type="file" accept="application/json" onChange={handleImport} />
          </label>
        </div>
      </section>
    </main>
  )
}
