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

export function describeEntryFiles(item) {
  if (item.attachments?.length) return { files: item.attachments, unknownCount: false }
  const local = localFilesOf(item)
  if (local.length) {
    return {
      files: local.map((f) => ({ name: f.name, size: f.size, type: f.type, thumb: null })),
      unknownCount: false,
    }
  }
  return { files: [], unknownCount: Boolean(item.evidenceUrl) }
}
