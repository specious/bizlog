//
// What to tell someone before an entry goes. Which words are true depends
// on where the entry actually is, so the wording follows from that rather
// than from the button that was tapped:
//   'unsent'  — it's still only on this device; discarding it is final.
//   'in-sheet' — its row is in the Sheet; deleting removes the row.
//   'gone'    — this device remembers an entry whose row is no longer in the
//               Sheet; only the local record is left to clear.
//   'queued'  — its row is in the Sheet but the Sheet can't be reached right now
//               (offline, signed out): the delete waits, marked on this device,
//               and is made when it can be.
// `noun` is what the entry is called ('expense', 'trip', 'entry').
//
// `files` is about the entry's files in Drive — null when it has none — and
// is what the keep-or-delete switch is about:
//   { phase: 'checking' }                  still being looked at.
//   { phase: 'unavailable' }               couldn't be (offline, signed out).
//   { phase: 'foreign', reason }           not Bizlog's to delete.
//   { phase: 'gone' }                      already deleted or trashed.
//   { phase: 'ok', count, name, trash }    deletable; `trash` is the switch.
//
// Said when a record already in the Sheet is about to go. The IRS can ask to see
// the records behind a return for a while after it's filed.
const KEEP_RECORDS =
  'Records a tax return relies on are generally kept for at least three years after it’s filed.'

export function deleteCopy(situation, noun = 'entry', files = null) {
  const fileLines = filesPoints(files)
  if (situation === 'unsent') {
    return {
      title: `Discard this ${noun}?`,
      lead: 'It hasn’t reached your Sheet yet, so this device holds the only copy.',
      points: [
        'Its details, and any files attached to it, are deleted from this device.',
        ...fileLines,
        'This can’t be undone.',
      ],
      confirmLabel: 'Discard',
      busyLabel: 'Discarding…',
    }
  }
  if (situation === 'in-sheet') {
    return {
      title: `Delete this ${noun}?`,
      lead: 'Its row is removed from your Sheet.',
      points: [
        ...fileLines,
        'Google Sheets’ version history (File → Version history) keeps the Sheet as it was, so the row can be recovered from there.',
        'Bizlog’s own copy of it on this device is deleted too.',
        KEEP_RECORDS,
      ],
      confirmLabel: 'Delete',
      busyLabel: 'Deleting…',
    }
  }
  if (situation === 'queued') {
    return {
      title: `Delete this ${noun} when you’re back online?`,
      lead: 'Your Sheet can’t be reached right now, so its row can’t be removed yet.',
      points: [
        'It’s marked for deletion on this device, and its row is removed from your Sheet the next time Bizlog can reach it. Until then it stays in the Sheet.',
        'You can take it back before then (Undo on the entry).',
        ...fileLines,
        'Once it’s gone, Google Sheets’ version history (File → Version history) still has the Sheet as it was.',
        KEEP_RECORDS,
      ],
      confirmLabel: 'Delete when online',
      busyLabel: 'Saving…',
    }
  }
  return {
    title: 'Remove this entry from the list?',
    lead: 'It’s no longer in your Sheet, so there’s nothing there to delete.',
    points: ['Only this device’s record of it is removed.', ...fileLines],
    confirmLabel: 'Remove',
    busyLabel: 'Removing…',
  }
}

// How the attached files are named in a sentence: the file itself when
// there's one, otherwise how many.
function describeFiles(files) {
  if (files.count === 1) return { subject: `The attached file “${files.name}”`, plural: false }
  if (files.count === 0) return { subject: 'The entry’s empty folder', plural: false }
  return { subject: `The ${files.count} attached files and their folder`, plural: true }
}

function filesPoints(files) {
  if (!files) return []
  switch (files.phase) {
    case 'checking':
      // Nothing to claim yet; the screen shows a placeholder meanwhile.
      return []
    case 'unavailable':
      return ['Its files in Drive can’t be checked right now, so they’ll be left where they are.']
    case 'foreign':
      return [`Its files stay in Drive — Bizlog won’t delete them because ${files.reason}.`]
    case 'gone':
      return ['Its files have already been deleted from Drive, or are in its trash.']
    default: {
      const { subject, plural } = describeFiles(files)
      if (!files.trash) {
        return [
          `${subject} ${plural ? 'stay' : 'stays'} in Drive, where you can still open or delete ${plural ? 'them' : 'it'} yourself.`,
        ]
      }
      return [
        `${subject} ${plural ? 'are' : 'is'} moved to Google Drive’s trash. Drive keeps ${plural ? 'them' : 'it'} there for 30 days, so you can restore ${plural ? 'them' : 'it'} until then — after that ${plural ? 'they’re' : 'it’s'} gone for good.`,
        `Bizlog’s own copy of ${plural ? 'them' : 'it'} on this device goes with the entry, so once Drive empties its trash no copy will exist anywhere. Receipts are part of your tax records.`,
      ]
    }
  }
}
