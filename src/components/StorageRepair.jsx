import { createSignal, createResource, For, Show, onMount } from 'solid-js'
import Sheet from './Sheet.jsx'
import Icon from './Icon.jsx'
import { state, online, storageHealth, updateBusiness } from '../lib/store.js'
import { signIn } from '../lib/google-auth.js'
import { isDrivePickerConfigured, pickDriveItem, preloadDrivePicker } from '../lib/drive-picker.js'
import { listEntries, previewResend, resetForNewStorage, startOverLocally } from '../lib/outbox.js'
import { backupStats, backupsEnabled } from '../lib/backups.js'
import { forgetOldSheet, unfinishedWork } from '../lib/business-data.js'
import { formatBytes } from '../lib/attachments.js'
import { ROLE_FIELD, ROLE_LABEL, accountHint, heldNote, ROLES } from '../lib/storage-health.js'
import { provisionBusiness } from '../lib/google-api.js'
import {
  recreateMissing,
  refreshHealth,
  relink,
  restoreFromTrash,
  restoreTabs,
} from '../lib/storage-repair.js'

const STATE_LABEL = {
  ok: 'In place',
  trashed: 'In the trash',
  missing: 'Gone',
  unknown: 'Couldn’t check',
}

const TRASH_URL = 'https://drive.google.com/drive/trash'

const linkFor = (role, id) =>
  role === 'sheet'
    ? `https://docs.google.com/spreadsheets/d/${id}/edit`
    : `https://drive.google.com/drive/folders/${id}`

//
// What to do when a business's Drive files have gone. It opens already
// knowing what happened (the check that raised the alarm), looks again so
// it never acts on stale news, and offers only the choices that make sense
// for what it found:
//   in the trash   → Restore (everything comes back as it was)
//   gone for good  → Rebuild what's missing (and send earlier entries again)
//   a bit of each  → both, in one go
//   a lost tab     → put it back
// plus, throughout, choosing an existing Sheet or folder instead, and the
// way out: close it and keep logging — entries wait safely on the device.
//
// When the files are back in order — by this sheet or by the person in
// Drive — refreshHealth's recovery hook puts the held entries back in line
// and sends them; the rebuild paths first forget whatever the new files
// make stale (see resetForNewStorage).
//
export default function StorageRepair(props) {
  const business = () => state.businesses.find((b) => b.id === props.businessId)
  const result = () => storageHealth()[props.businessId]
  const diagnosis = () => result()?.diagnosis
  const [working, setWorking] = createSignal(null)
  const [error, setError] = createSignal(null)
  const [resend, setResend] = createSignal(true)
  const [startingOver, setStartingOver] = createSignal(false)
  const [discardUnsent, setDiscardUnsent] = createSignal(false)

  // What this device is holding for the business — the reassurance, and
  // what "send earlier entries again" would mean.
  const [local, { refetch: recount }] = createResource(
    () => props.businessId,
    async (id) => {
      const mine = (await listEntries()).filter((i) => i.businessId === id)
      const count = (...statuses) => mine.filter((i) => statuses.includes(i.status)).length
      return {
        pending: count('pending'),
        syncing: count('syncing'),
        failed: count('error'),
        // What a rebuild could put back: { total, restored, lost } — see resend.js.
        resend: await previewResend(id),
        // The receipt copies kept here for this business.
        copies: await backupStats(id),
        // Changes waiting to be sent to rows of the Sheet as it is now.
        work: await unfinishedWork(id),
      }
    },
  )

  const [checking, setChecking] = createSignal(true)
  async function recheck() {
    setChecking(true)
    setError(null)
    try {
      await refreshHealth(business(), { force: true })
    } finally {
      setChecking(false)
    }
  }
  onMount(() => {
    preloadDrivePicker()
    recheck()
  })

  // Runs one repair, showing what it's doing. Anything that goes wrong is
  // shown here rather than toasted away, since this is where the person is
  // looking.
  async function run(label, action) {
    setWorking(label)
    setError(null)
    try {
      await action()
      await recount()
    } catch (err) {
      setError(err.message)
      // Whatever did get done is real; show the state it left.
      await refreshHealth(business(), { force: true }).catch(() => {})
    }
    setWorking(null)
  }

  const sheetLost = () =>
    Boolean(diagnosis()?.problems.some((p) => p.role === 'sheet' && p.state === 'missing'))
  const onlyUnset = () =>
    Boolean(diagnosis()?.problems.every((p) => result().checks[p.role]?.unset))
  const hasMissing = () => diagnosis()?.problems.some((p) => p.state === 'missing')
  const hasTrashed = () => diagnosis()?.problems.some((p) => p.state === 'trashed')

  function restore() {
    return run('Restoring from the trash…', () => restoreFromTrash(business(), result()))
  }

  function rebuild() {
    return run('Rebuilding in Drive…', async () => {
      // Anything in the trash comes back first, so a rebuild never makes a
      // second copy of something that was only trashed.
      let current = result()
      if (hasTrashed()) current = await restoreFromTrash(business(), current)
      const rebuildingSheet = current.diagnosis.problems.some(
        (p) => p.role === 'sheet' && p.state === 'missing',
      )
      const { patch } = await recreateMissing(business(), current)
      updateBusiness(props.businessId, patch)
      await resetForNewStorage(props.businessId, { resendSynced: rebuildingSheet && resend() })
      await refreshHealth(business(), { force: true })
    })
  }

  // Abandons the old files (they're left exactly as they are in Drive, trash
  // or not) for a fresh set, and forgets what this device remembers of the
  // old Sheet. Nothing is deleted anywhere but here.
  function startOver() {
    return run('Starting over…', async () => {
      const fresh = await provisionBusiness(business().name)
      updateBusiness(props.businessId, fresh)
      await startOverLocally(props.businessId, { discardUnsent: discardUnsent() })
      // The new files are in place: tidying up after the old ones mustn't undo that.
      await forgetOldSheet(props.businessId).catch((err) =>
        console.warn('Failed to forget what was waiting for the old Sheet', err),
      )
      setStartingOver(false)
      await refreshHealth(business(), { force: true })
    })
  }

  function putTabsBack() {
    return run('Putting the tabs back…', async () => {
      await restoreTabs(business())
      await refreshHealth(business(), { force: true })
    })
  }

  async function choose(role) {
    let picked
    try {
      picked = await pickDriveItem(role === 'sheet' ? 'spreadsheet' : 'folder')
    } catch (err) {
      return setError(err.message)
    }
    if (!picked) return
    run(`Switching to “${picked.name}”…`, async () => {
      updateBusiness(props.businessId, await relink(business(), role, picked))
      await resetForNewStorage(props.businessId)
      await refreshHealth(business(), { force: true })
    })
  }

  const busy = () => Boolean(working()) || checking()
  const canReach = () => online()

  return (
    <Sheet title={business() ? business().name : 'Drive files'} onClose={props.onClose}>
      <Show
        when={diagnosis()?.status === 'problem'}
        fallback={
          <>
            <Show when={checking()}>
              <p class="empty-hint">Checking your Drive files…</p>
            </Show>
            <Show when={!checking() && diagnosis()?.status === 'ok'}>
              <div class="repair-note" data-tone="ok">
                <Icon name="check" />
                <div>
                  <strong>Everything’s back in place</strong>
                  <p>Your Sheet and folders are all there. Anything waiting is being sent.</p>
                </div>
              </div>
              <button type="button" class="btn btn-primary btn-block" onClick={props.onClose}>
                Done
              </button>
            </Show>
            <Show when={!checking() && diagnosis()?.status !== 'ok'}>
              <div class="repair-note" data-tone="warn">
                <Icon name="alert" />
                <div>
                  <strong>Couldn’t check your Drive files</strong>
                  <p>
                    {canReach()
                      ? 'Google didn’t answer. Try again in a moment.'
                      : 'You’re offline. Everything you log is kept on this device.'}
                  </p>
                </div>
              </div>
              <button type="button" class="btn btn-secondary btn-block" onClick={recheck}>
                Check again
              </button>
            </Show>
          </>
        }
      >
        <div class="repair-note" data-tone={diagnosis().tone}>
          <Icon name="alert" />
          <div>
            <strong>{diagnosis().title}</strong>
            <p>{diagnosis().detail}</p>
          </div>
        </div>

        <Show when={heldNote(local())}>
          <p class="repair-reassure">
            <Icon name="check" /> {heldNote(local())}
          </p>
        </Show>

        <ul class="repair-list">
          <For each={ROLES}>
            {(role) => {
              const check = () => result().checks[role]
              return (
                <li class="repair-row" data-state={check()?.state}>
                  <span class="repair-role">
                    <Icon name={role === 'sheet' ? 'sheet' : 'folder'} />
                    {ROLE_LABEL[role]}
                  </span>
                  <span class="repair-chip">
                    {check()?.unset ? 'Not set up' : STATE_LABEL[check()?.state || 'unknown']}
                  </span>
                  <span class="repair-links">
                    <Show when={check()?.state === 'ok' || check()?.state === 'trashed'}>
                      <a
                        href={linkFor(role, business()[ROLE_FIELD[role]])}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open
                      </a>
                    </Show>
                    <Show
                      when={
                        isDrivePickerConfigured() &&
                        (check()?.state === 'missing' || check()?.state === 'trashed')
                      }
                    >
                      <button
                        type="button"
                        class="text-btn"
                        disabled={busy()}
                        onClick={() => choose(role)}
                      >
                        Use another…
                      </button>
                    </Show>
                  </span>
                </li>
              )
            }}
          </For>
          <Show when={diagnosis().missingTabs.length > 0}>
            <li class="repair-row" data-state="missing">
              <span class="repair-role">
                <Icon name="sheet" />
                {diagnosis().missingTabs.join(' and ')}{' '}
                {diagnosis().missingTabs.length === 1 ? 'tab' : 'tabs'}
              </span>
              <span class="repair-chip">Missing</span>
            </li>
          </Show>
        </ul>

        <Show when={accountHint(diagnosis(), state.profile?.email)}>
          <p class="repair-account">
            {accountHint(diagnosis(), state.profile?.email)}{' '}
            <button type="button" class="text-btn" onClick={() => signIn({ chooseAccount: true })}>
              Use a different account
            </button>
          </p>
        </Show>

        <Show when={hasMissing()}>
          <p class="hint repair-explain">
            Rebuilding makes new{' '}
            {diagnosis()
              .problems.filter((p) => p.state === 'missing')
              .map((p) => ROLE_LABEL[p.role].toLowerCase())
              .join(', ')}{' '}
            in your Drive and keeps everything that’s still there.
          </p>
          <Show when={sheetLost() && local()?.resend.total > 0}>
            <label class="repair-check">
              <input
                type="checkbox"
                checked={resend()}
                onChange={(e) => setResend(e.currentTarget.checked)}
              />
              <span>
                Add the {local().resend.total} earlier{' '}
                {local().resend.total === 1 ? 'entry' : 'entries'} this device remembers to the new
                Sheet, oldest first.
              </span>
            </label>
            <Show when={resend() && local().resend.restored > 0}>
              <p class="repair-receipts" data-ok>
                <Icon name="check" /> The receipts for {local().resend.restored}{' '}
                {local().resend.restored === 1 ? 'entry' : 'entries'} will be put back from the
                copies on this device and uploaded again.
              </p>
            </Show>
            <Show when={resend() && local().resend.lost > 0}>
              <p class="repair-receipts">
                <Icon name="alert" /> The receipts for {local().resend.lost}{' '}
                {local().resend.lost === 1 ? 'entry' : 'entries'} can’t be recovered. They lived
                only in the deleted folder, and this device has no copies (backups were off, were
                deleted, or those entries were sent before backups existed).{' '}
                {local().resend.lost === 1 ? 'That entry comes' : 'Those entries come'} back without{' '}
                {local().resend.lost === 1 ? 'its' : 'their'} receipts and{' '}
                {local().resend.lost === 1 ? 'is' : 'are'} marked as such — you can attach them
                again by editing {local().resend.lost === 1 ? 'the entry' : 'each entry'}.
              </p>
            </Show>
          </Show>
          <Show when={sheetLost() && local() && local().resend.total === 0}>
            <p class="repair-receipts">
              <Icon name="alert" /> This device has no record of earlier entries, so the new Sheet
              starts empty.
            </p>
          </Show>
          <Show when={!backupsEnabled()}>
            <p class="repair-receipts">
              <Icon name="alert" /> Receipt backups are off, so from now on new receipts will exist
              only in Drive. Turn them on in Configuration.
            </p>
          </Show>
        </Show>

        <Show when={error() && !startingOver()}>
          <p class="repair-error">
            <Icon name="alert" /> {error()}
          </p>
        </Show>

        <Show when={startingOver()}>
          <div class="repair-note" data-tone="error">
            <Icon name="alert" />
            <div>
              <strong>Start over with an empty {business().name}?</strong>
              <p>
                Bizlog makes a new folder, Expenses and Trips folders and an empty Sheet, and uses
                those from now on. Everything logged so far is left behind
                <Show when={local()?.resend.total > 0}>
                  {' '}
                  — including the {local().resend.total} earlier{' '}
                  {local().resend.total === 1 ? 'entry' : 'entries'} this device remembers
                </Show>
                . Nothing in your Drive is deleted; the old files just aren’t used any more.
              </p>
              <Show when={local()?.work.changes > 0}>
                <p>
                  <strong>
                    {local().work.changes === 1
                      ? 'A change to a logged entry, not sent yet, is'
                      : `${local().work.changes} changes to logged entries, not sent yet, are`}{' '}
                    discarded
                  </strong>
                  <Show when={local().work.changeFiles > 0}>
                    , with{' '}
                    {local().work.changeFiles === 1
                      ? 'a receipt file'
                      : `${local().work.changeFiles} receipt files`}{' '}
                    added and not uploaded
                  </Show>
                  . {local().work.changes === 1 ? 'It was' : 'They were'} for the old Sheet.
                </p>
              </Show>
              <Show when={local()?.copies.files > 0}>
                <p>
                  <strong>
                    The {local().copies.files} receipt{' '}
                    {local().copies.files === 1 ? 'file' : 'files'} kept on this device (
                    {formatBytes(local().copies.bytes)}) {local().copies.files === 1 ? 'is' : 'are'}{' '}
                    deleted too
                  </strong>{' '}
                  — if the old Drive files are really gone,{' '}
                  {local().copies.files === 1
                    ? 'that is the only copy'
                    : 'those are the only copies'}{' '}
                  left.
                </p>
              </Show>
            </div>
          </div>
          <Show when={local()?.pending + local()?.syncing + local()?.failed > 0}>
            <label class="repair-check">
              <input
                type="checkbox"
                checked={discardUnsent()}
                onChange={(e) => setDiscardUnsent(e.currentTarget.checked)}
              />
              <span>
                Also throw away the {local().pending + local().syncing + local().failed} unsent{' '}
                {local().pending + local().syncing + local().failed === 1 ? 'entry' : 'entries'}.{' '}
                <em>Otherwise they’re kept and sent to the new Sheet.</em>
              </span>
            </label>
          </Show>
          <Show when={error()}>
            <p class="repair-error">
              <Icon name="alert" /> {error()}
            </p>
          </Show>
          <div class="repair-actions">
            <button
              type="button"
              class="btn btn-danger-outline btn-block"
              disabled={busy()}
              onClick={startOver}
            >
              {working() || 'Start over'}
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-block"
              disabled={busy()}
              onClick={() => setStartingOver(false)}
            >
              Cancel
            </button>
          </div>
        </Show>

        <div class="repair-actions" classList={{ 'is-hidden': startingOver() }}>
          <Show when={diagnosis().kind === 'trashed'}>
            <button
              type="button"
              class="btn btn-primary btn-block"
              disabled={busy()}
              onClick={restore}
            >
              {working() || 'Restore from the trash'}
            </button>
            <a
              class="btn btn-secondary btn-block"
              href={TRASH_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open Drive’s trash <Icon name="external" />
            </a>
          </Show>
          <Show when={diagnosis().kind === 'missing' || diagnosis().kind === 'partial'}>
            <button
              type="button"
              class="btn btn-primary btn-block"
              disabled={busy()}
              onClick={rebuild}
            >
              {working() ||
                (diagnosis().kind === 'partial'
                  ? 'Restore and rebuild'
                  : onlyUnset()
                    ? 'Create the missing folder'
                    : 'Rebuild in Drive')}
            </button>
          </Show>
          <Show when={diagnosis().kind === 'tabs'}>
            <button
              type="button"
              class="btn btn-primary btn-block"
              disabled={busy()}
              onClick={putTabsBack}
            >
              {working() || 'Put the tabs back'}
            </button>
          </Show>
          <button
            type="button"
            class="btn btn-secondary btn-block"
            disabled={busy()}
            onClick={recheck}
          >
            I fixed it myself — check again
          </button>
          <Show when={diagnosis().kind !== 'tabs'}>
            <button
              type="button"
              class="text-btn repair-later"
              disabled={busy()}
              onClick={() => setStartingOver(true)}
            >
              Start over with a new, empty Sheet…
            </button>
          </Show>
          <button type="button" class="text-btn repair-later" onClick={props.onClose}>
            Not now — keep logging on this device
          </button>
        </div>
      </Show>
    </Sheet>
  )
}
