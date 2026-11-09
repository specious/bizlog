import { isDrivePickerConfigured, pickFromDrive } from './drive-picker.js'

//
// Where attachments can come from. The staging tray (AttachmentTray.jsx)
// renders whatever is listed here and knows nothing about any particular
// source, so adding one — OneDrive, Dropbox, a scanner, "recent
// downloads" — is one entry in this list and no change to the UI.
//
// A source is one of two kinds:
//   input   — the browser's own file dialog, configured by `accept`,
//             `multiple` and (camera only) `capture`. These must stay real
//             <input type="file"> elements, because that's the only way a
//             browser lets a page open the camera or the OS file picker.
//   picker  — anything else: `pick()` is async and resolves to File[]
//             ([] if the user backs out) or rejects with an Error whose
//             message is safe to show the user.
//
// `available()` is optional and is checked each time the tray renders, so
// a source can hide itself where it can't work (no camera on a laptop, no
// credentials configured for an online drive).
//
// Why camera and photo library are separate inputs: `capture` makes most
// mobile browsers skip the system picker and open the camera directly —
// the fast path for a receipt in hand — but it also removes any way to
// choose an existing image, and a screenshot of an online order is a
// first-class kind of evidence here. One input can't be both.
//
const touchFirst = () => window.matchMedia?.('(pointer: coarse)').matches ?? false

export const SOURCES = [
  {
    id: 'camera',
    label: 'Camera',
    icon: 'camera',
    kind: 'input',
    accept: 'image/*',
    capture: 'environment',
    available: touchFirst,
  },
  {
    id: 'photos',
    label: 'Photos',
    icon: 'image',
    kind: 'input',
    accept: 'image/*',
    multiple: true,
    // A laptop's file dialog already shows photos; a second button that
    // opens the same dialog would just be noise.
    available: touchFirst,
  },
  {
    id: 'files',
    label: 'Browse files',
    icon: 'file',
    kind: 'input',
    multiple: true,
  },
  {
    id: 'drive',
    label: 'Drive',
    icon: 'drive',
    kind: 'picker',
    available: isDrivePickerConfigured,
    pick: pickFromDrive,
  },
]

export function availableSources() {
  return SOURCES.filter((source) => !source.available || source.available())
}
