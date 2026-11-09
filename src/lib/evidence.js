import {
  createDriveFolder,
  uploadEvidence,
  moveFileIntoFolder,
  countFolderFiles,
  listFolderFiles,
  getDriveFileInfo,
  downloadDriveFile,
} from './google-api.js'
import { buildEvidenceFilename, buildEvidenceFolderName } from './entry-format.js'
import { driveRefFromUrl } from './attachments.js'

//
// How an entry's attachments land in Drive, and what single link goes in
// the Sheet's Receipt/Evidence cell to point at them. The cell holds one
// link either way:
//   one file   → the file itself, exactly as before attachments could be
//                plural — so every existing row and every one-photo entry
//                looks and behaves the same.
//   several    → a folder named like a file would be (see
//                buildEvidenceFolderName), holding the files.
//
// `item` is { id, type, fields }, the shape entry-format.js names files
// from — a queued outbox record already has it, and the edit flow builds
// one.
//

//
// Where an entry's files go: expenses' in the business's Receipts folder,
// trips' in its Trips folder. A business set up by hand (or before Trips
// existed) may have no Trips folder ID; saying so beats handing Drive an
// undefined parent and surfacing its error.
//
export function evidenceFolderId(business, type) {
  const id = type === 'expense' ? business.receiptsFolderId : business.tripsFolderId
  if (!id) {
    throw new Error(
      `"${business.name}" has no ${type === 'expense' ? 'Receipts' : 'Trips'} folder set — add it in Configuration`,
    )
  }
  return id
}

//
// Uploads a new entry's files and returns the link for its row.
//
// Syncing can die partway through a folder of files (signal lost on file
// 3 of 5), and the outbox then retries the whole entry. Without care that
// retry would make a second folder and re-upload everything. So progress
// is reported through onProgress({ folderId, url, done }) for the caller
// to persist, and handed back as `resume` on the retry to carry on where
// it stopped. (A single file needs none of this — it's one request.)
//
export async function uploadEvidenceSet(parentFolderId, item, files, { resume, onProgress } = {}) {
  if (files.length === 1) {
    const uploaded = await uploadEvidence(
      parentFolderId,
      files[0],
      buildEvidenceFilename(item, files[0]),
    )
    return uploaded.webViewLink
  }

  let { folderId, url, done = 0 } = resume || {}
  if (!folderId) {
    const folder = await createDriveFolder(buildEvidenceFolderName(item), parentFolderId)
    folderId = folder.id
    url = folder.webViewLink
    await onProgress?.({ folderId, url, done })
  }

  for (let i = done; i < files.length; i++) {
    await uploadEvidence(folderId, files[i], buildEvidenceFilename(item, files[i], i + 1))
    await onProgress?.({ folderId, url, done: i + 1 })
  }
  return url
}

//
// Editing an entry that may already have something attached: new files
// are added to it, never swapped in for it. Returns the link the row
// should hold afterwards.
//
//   nothing attached → same as a new entry.
//   a folder         → files go into it; the link is unchanged.
//   a lone file      → it moves into a new folder alongside the new
//                      files, and the link becomes that folder's.
//
// Throws if the existing link isn't a Drive file or folder this app can
// reach (someone pasted their own URL into the cell) — better to say so
// than to quietly orphan what was there.
//
export async function addEvidence(parentFolderId, item, existingUrl, files) {
  if (files.length === 0) return existingUrl
  if (!existingUrl) return uploadEvidenceSet(parentFolderId, item, files)

  const ref = driveRefFromUrl(existingUrl)
  if (!ref) {
    throw new Error("Can't add to this entry's attachment — its link isn't a Drive file or folder")
  }

  let folderId
  let url
  let attached
  if (ref.kind === 'folder') {
    folderId = ref.id
    url = existingUrl
    attached = await countFolderFiles(folderId)
  } else {
    const folder = await createDriveFolder(buildEvidenceFolderName(item), parentFolderId)
    await moveFileIntoFolder(ref.id, folder.id)
    folderId = folder.id
    url = folder.webViewLink
    attached = 1
  }

  for (let i = 0; i < files.length; i++) {
    await uploadEvidence(
      folderId,
      files[i],
      buildEvidenceFilename(item, files[i], attached + i + 1),
    )
  }
  return url
}

//
// Reading evidence back out of Drive — for viewing an entry whose files
// are no longer held locally (everything that has synced). Given the
// row's link, lists what it points at as { id, name, mimeType, size },
// in the order the files were attached (numeric-aware, so "(10)" sorts
// after "(2)"); downloadEvidenceFile then fetches one as a File.
//
export async function listEvidenceFiles(url) {
  const ref = driveRefFromUrl(url)
  if (!ref) throw new Error("This attachment isn't a Drive link the app can open")
  if (ref.kind === 'file') return [await getDriveFileInfo(ref.id)]
  const files = await listFolderFiles(ref.id)
  return files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

export async function downloadEvidenceFile(info) {
  const blob = await downloadDriveFile(info.id)
  return new File([blob], info.name, { type: info.mimeType })
}
