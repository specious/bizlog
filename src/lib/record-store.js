import { makeId, shortId } from './id.js'
import { RowChangedError, RowGoneError } from './row-errors.js'
import {
  appendRow,
  deleteTabRow,
  ensureTabReady,
  tabExists,
  fetchColumn,
  fetchRow,
  fetchTabValues,
  updateTabRow,
} from './google-api.js'

//
// Records that live in a tab of their own — a vehicle's year, a tax payment, an
// asset — as opposed to entries logged on the go. They're written straight to
// the Sheet rather than through the offline queue: the form needs a connection
// and a sign-in, and says so. What they share is the care taken with a row that
// someone else may have moved, changed or deleted in the Sheet:
//   - a row is found again by its Entry ID wherever it has gone;
//   - before it's written over or deleted it's compared with what was opened,
//     and if it's different nothing is touched (RowChangedError);
//   - saving the same new record twice — a retry after a lost response — never
//     adds a second row, because each new record carries an ID chosen before the
//     first attempt, and a row with that ID is the record already saved.
//
// `createRecordStore` takes a definition and returns { fetch, save, remove }:
//   tab        the Sheet tab
//   columns    how many columns a row has; idColumn which one holds the Entry ID
//   parse(row, rowNumber)         -> { rowNumber, id, loggedAt, editedAt, fields }
//   build(fields, id, loggedAt, editedAt?) -> a row
//   same(a, b)                    whether two sets of fields say the same thing
//   isBlank(record)               a row with nothing in it (left out of lists)
//   sort(a, b)                    the order lists come in
//   keyOf(fields)                 optional: records with the same key are the same
//                                 thing (one vehicle, one year); a second is refused
//   duplicateMessage(fields)      what to say when it is
//

export class DuplicateRecordError extends Error {
  constructor(message) {
    super(message)
    this.name = 'DuplicateRecordError'
  }
}

export function createRecordStore(def) {
  // `create: false` reads the tab only if it's there: a business that doesn't use
  // this part of Bizlog never gets the tab just because a screen asked about it.
  const readAll = async (business, { create = true } = {}) => {
    if (!create && !(await tabExists(business.spreadsheetId, def.tab))) return []
    await ensureTabReady(business.spreadsheetId, def.tab)
    const rows = await fetchTabValues(business.spreadsheetId, def.tab, def.columns)
    return rows
      .map((row, i) => def.parse(row, i + 2))
      .filter((r) => !def.isBlank(r))
      .sort(def.sort)
  }

  // The row a record is in now, found by position and then by ID, and checked to
  // be unchanged since it was opened. Throws RowGoneError / RowChangedError.
  async function resolve(business, existing) {
    let current = null
    if (existing.rowNumber) {
      const { main } = await fetchRow(
        business.spreadsheetId,
        def.tab,
        existing.rowNumber,
        def.columns,
      )
      if (main.length > 0) {
        const row = def.parse(main, existing.rowNumber)
        if (row.id === existing.id) current = row
      }
    }
    if (!current) {
      const ids = await fetchColumn(business.spreadsheetId, def.tab, def.idColumn)
      const index = ids.findIndex((cell) => String(cell) === existing.id)
      if (index === -1) throw new RowGoneError()
      const { main } = await fetchRow(business.spreadsheetId, def.tab, index + 2, def.columns)
      current = def.parse(main, index + 2)
    }
    const unchanged =
      def.same(existing.fields, current.fields) &&
      (existing.editedAt === undefined || existing.editedAt === current.editedAt)
    if (!unchanged) throw new RowChangedError()
    return current
  }

  const clashWith = (records, fields, exceptId) =>
    def.keyOf
      ? records.find((r) => r.id !== exceptId && def.keyOf(r.fields) === def.keyOf(fields))
      : undefined

  return {
    // Every record, in order. Makes the tab if the Sheet has never had one (unless
    // `create` is false, in which case a missing tab is no records).
    fetch: readAll,

    //
    // Adds a record, or (with `existing`, a record as read) changes one, and
    // returns it as saved. `id` is a new record's Entry ID, chosen once by the
    // caller and passed on every attempt (see above); one is made if it isn't.
    //
    async save(business, fields, existing = null, { id: chosen } = {}) {
      const now = new Date().toISOString()
      if (existing) {
        const current = await resolve(business, existing)
        if (clashWith(await readAll(business), fields, existing.id)) {
          throw new DuplicateRecordError(def.duplicateMessage(fields))
        }
        await updateTabRow(
          business.spreadsheetId,
          def.tab,
          current.rowNumber,
          def.build(fields, existing.id, existing.loggedAt || current.loggedAt, now),
        )
        return { ...existing, rowNumber: current.rowNumber, editedAt: now, fields }
      }

      const id = chosen ?? shortId(makeId())
      const records = await readAll(business)
      // An earlier attempt got through and its answer was lost: that row is this one.
      const already = records.find((r) => r.id === id)
      if (already) return already
      if (clashWith(records, fields, null)) {
        // The same thing again with no ID to go by (an older caller) is the
        // record already there; anything different is a clash.
        const same = clashWith(records, fields, null)
        if (def.same(same.fields, fields)) return same
        throw new DuplicateRecordError(def.duplicateMessage(fields))
      }
      await appendRow(business.spreadsheetId, def.tab, def.build(fields, id, now))
      return { id, rowNumber: null, loggedAt: now, editedAt: '', fields }
    },

    // Deletes a record, if it's still the one that was opened. One already gone
    // is done; one changed in the Sheet is left alone.
    async remove(business, existing) {
      let current
      try {
        current = await resolve(business, existing)
      } catch (err) {
        if (err instanceof RowGoneError) return
        throw err
      }
      await deleteTabRow(business.spreadsheetId, def.tab, current.rowNumber)
    },
  }
}
