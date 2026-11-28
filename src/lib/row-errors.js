//
// What went wrong when a row Bizlog meant to change or delete wasn't as it was left.
// Shared by the Ledger (entries) and the record store (year records), so both
// speak the same way when someone has sorted, edited or deleted rows in the Sheet.
//

export class RowGoneError extends Error {
  constructor() {
    super('This entry is no longer in your Sheet — it was deleted there')
    this.name = 'RowGoneError'
  }
}

export class RowChangedError extends Error {
  constructor() {
    super(
      'This entry was changed in the Sheet after it was opened here, so nothing was saved. Close it and open it again to see the current version.',
    )
    this.name = 'RowChangedError'
  }
}
