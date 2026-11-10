//
// Which earlier entries a rebuilt Sheet can be given back, and what each
// can have with it. Two things on this device remember entries that already
// reached the old Sheet:
//   backups — the full record and its receipt files (backups.js), kept
//             until the person deletes them;
//   history — the outbox's short trail of recent synced entries, which has
//             the details and thumbnails but never the files.
// Where both know an entry the backup wins. An entry with no files in
// either, that had some, is `receiptsLost`: its row can come back but its
// receipt can't, and everything that shows it says so (see
// entry-files.js). Pure, so it's tested.
//
// Records are { id, businessId, type, fields, createdAt, attachments?,
// files?, hadFiles? }; `hadFiles` is set where the entry once had files
// but the record no longer says how many (an edit rebuilt its list).
//
function candidate(record, source) {
  const files = record.files ?? []
  const attachments = record.attachments ?? []
  const hadFiles = Boolean(record.hadFiles) || attachments.length > 0 || files.length > 0
  return {
    id: record.id,
    businessId: record.businessId,
    type: record.type,
    fields: record.fields,
    createdAt: record.createdAt,
    attachments,
    files,
    source,
    receiptsLost: hadFiles && files.length === 0,
  }
}

// Oldest first, so the new Sheet reads in the order things happened.
export function resendCandidates(backups, history) {
  const byId = new Map()
  for (const record of history) byId.set(record.id, candidate(record, 'history'))
  for (const record of backups) byId.set(record.id, candidate(record, 'backup'))
  return [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
}

// { total, restored, lost } — how many come back, how many of those get
// their receipts back, and how many can't.
export function summarizeResend(candidates) {
  return {
    total: candidates.length,
    restored: candidates.filter((c) => c.files.length > 0).length,
    lost: candidates.filter((c) => c.receiptsLost).length,
  }
}
