//
// What a home-screen entry knows about its attached files, whatever state
// it's in:
//   - queued after attachments were tracked → `attachments` (name, size,
//     type, thumbnail), which outlives syncing;
//   - queued before that (a single `photo`, or `files`) and not yet
//     synced → described from the files still held locally;
//   - synced before that, so nothing but the Drive link survives →
//     `unknownCount`: we know something is attached, not what or how many.
// Pure, so it's tested.
//
export function localFilesOf(item) {
  if (item.files?.length) return item.files
  return item.photo ? [item.photo] : []
}

// Whether the files staged in a form are no longer the ones it opened with.
export function filesDiffer(staged, opened) {
  return staged.length !== opened.length || staged.some((file, i) => file !== opened[i])
}

//
// An entry that synced, had files, and now has none anywhere: it was added
// back to a rebuilt Sheet after its Drive files were deleted, and this
// device had no copy to send up again. It still remembers what it had (names,
// small previews) — which is how it's told apart from an entry that never
// had a receipt, and what lets the screen say what's missing instead of
// quietly showing nothing. Attaching a file again (editing the entry) puts
// a link back and ends this.
//
export function receiptsLost(item) {
  if (item.status !== 'synced' || item.evidenceUrl || localFilesOf(item).length) return false
  return Boolean(item.receiptsLost) || (item.attachments?.length ?? 0) > 0
}

export function describeEntryFiles(item) {
  const lost = receiptsLost(item)
  if (item.attachments?.length) return { files: item.attachments, unknownCount: false, lost }
  const local = localFilesOf(item)
  if (local.length) {
    return {
      files: local.map((f) => ({ name: f.name, size: f.size, type: f.type, thumb: null })),
      unknownCount: false,
      lost,
    }
  }
  return { files: [], unknownCount: Boolean(item.evidenceUrl), lost }
}
