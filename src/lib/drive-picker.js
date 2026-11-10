import { getAccessToken } from './google-auth.js'
import { downloadDriveFile } from './google-api.js'

//
// "Attach from Google Drive" via Google's own Picker. The Picker — rather
// than a file browser of our own built on the Drive API — is the only way
// this app can reach a file it didn't create: the `drive.file` scope only
// ever covers files the app made or files the user explicitly picks in the
// Picker, and that scope is deliberate (see google-auth.js). The Picker
// grants access to exactly what's selected and nothing else, so no extra
// consent screen or scope is needed.
//
// It does need two identifiers beyond the OAuth client id: an API key
// (VITE_GOOGLE_API_KEY) and the Cloud project number (VITE_GOOGLE_APP_ID).
// Without the app id Google doesn't extend the drive.file grant to the
// picked files, and the download below would 404. Unset either and the
// Drive source simply doesn't appear (see attachment-sources.js). Both are
// safe to ship in the bundle — restrict the key to this site's origin and
// to the Picker API in the console.
//
const API_KEY = import.meta.env.VITE_GOOGLE_API_KEY
const APP_ID = import.meta.env.VITE_GOOGLE_APP_ID

const GOOGLE_APPS_PREFIX = 'application/vnd.google-apps.'
const NOT_ATTACHABLE = new Set([
  `${GOOGLE_APPS_PREFIX}folder`,
  `${GOOGLE_APPS_PREFIX}shortcut`,
  `${GOOGLE_APPS_PREFIX}form`,
  `${GOOGLE_APPS_PREFIX}site`,
  `${GOOGLE_APPS_PREFIX}map`,
])

export function isDrivePickerConfigured() {
  return Boolean(API_KEY && APP_ID)
}

let pickerReady = null

function loadPicker() {
  pickerReady ??= new Promise((resolve, reject) => {
    const el = document.createElement('script')
    el.src = 'https://apis.google.com/js/api.js'
    el.async = true
    el.onerror = () => {
      pickerReady = null
      reject(new Error("Couldn't load Google Drive — check your connection"))
    }
    el.onload = () => window.gapi.load('picker', { callback: resolve, onerror: reject })
    document.head.appendChild(el)
  })
  return pickerReady
}

// Warm the script up when the form opens, so the Drive tap itself opens
// the Picker without a visible wait.
export function preloadDrivePicker() {
  if (isDrivePickerConfigured()) loadPicker().catch(() => {})
}

function showPicker(token) {
  return new Promise((resolve) => {
    const { picker } = window.google
    const view = new picker.DocsView(picker.ViewId.DOCS).setIncludeFolders(true)
    new picker.PickerBuilder()
      .setAppId(APP_ID)
      .setDeveloperKey(API_KEY)
      .setOAuthToken(token)
      .setOrigin(window.location.origin)
      .addView(view)
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setCallback((data) => {
        if (data.action === picker.Action.PICKED) resolve(data.docs)
        else if (data.action === picker.Action.CANCEL) resolve([])
      })
      .build()
      .setVisible(true)
  })
}

// A Google Doc has no bytes of its own — it's exported to PDF, so the
// file's name gets the extension it now actually has.
function fileNameFor(doc, exported) {
  if (!exported) return doc.name
  return /\.pdf$/i.test(doc.name) ? doc.name : `${doc.name}.pdf`
}

//
// Opens the Picker and downloads whatever was chosen, returning plain
// File objects — from here on they're indistinguishable from files picked
// off the device, which is the point: staging, preview, queueing and
// upload never need to know where a file came from. Rejects (and the
// caller toasts) if a download fails; resolves [] if the user cancelled.
//
export async function pickFromDrive() {
  await loadPicker()
  const token = await getAccessToken()
  const docs = (await showPicker(token)).filter((doc) => !NOT_ATTACHABLE.has(doc.mimeType))

  return Promise.all(
    docs.map(async (doc) => {
      const exported = doc.mimeType.startsWith(GOOGLE_APPS_PREFIX)
      const blob = await downloadDriveFile(doc.id, { exportAsPdf: exported })
      return new File([blob], fileNameFor(doc, exported), {
        type: exported ? 'application/pdf' : doc.mimeType,
        lastModified: doc.lastEditedUtc || Date.now(),
      })
    }),
  )
}

//
// Picks one existing Sheet or folder — the replacement for one a business
// lost (see storage-repair.js). Resolves { id, name }, or null if the
// person cancelled. Picking is also what grants the app access to it under
// drive.file, which is why this goes through the Picker and not a pasted ID.
//
export async function pickDriveItem(kind) {
  await loadPicker()
  const token = await getAccessToken()
  return new Promise((resolve) => {
    const { picker } = window.google
    const view =
      kind === 'folder'
        ? new picker.DocsView(picker.ViewId.FOLDERS).setSelectFolderEnabled(true)
        : new picker.DocsView(picker.ViewId.SPREADSHEETS)
    new picker.PickerBuilder()
      .setAppId(APP_ID)
      .setDeveloperKey(API_KEY)
      .setOAuthToken(token)
      .setOrigin(window.location.origin)
      .addView(view)
      .setCallback((data) => {
        if (data.action === picker.Action.PICKED)
          resolve({ id: data.docs[0].id, name: data.docs[0].name })
        else if (data.action === picker.Action.CANCEL) resolve(null)
      })
      .build()
      .setVisible(true)
  })
}
