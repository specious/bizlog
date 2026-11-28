import { createRecordStore } from './record-store.js'
import {
  HOME_OFFICE_COLUMNS,
  HOME_OFFICE_ID_COLUMN,
  buildHomeOfficeRow,
  parseHomeOfficeRow,
  sameHomeOfficeFields,
} from './home-office.js'

//
// The Home Office tab (see home-office.js): one record per tax year, through the
// record store; a second for the same year is refused.
//
const store = createRecordStore({
  tab: 'Home Office',
  columns: HOME_OFFICE_COLUMNS,
  idColumn: HOME_OFFICE_ID_COLUMN,
  parse: parseHomeOfficeRow,
  build: buildHomeOfficeRow,
  same: sameHomeOfficeFields,
  isBlank: (r) => !(r.id || r.fields.year),
  sort: (a, b) => b.fields.year - a.fields.year,
  keyOf: (f) => String(Number(f.year)),
  duplicateMessage: (f) =>
    `There are already home office details for ${f.year}. Open them to change them.`,
})

export const fetchHomeOffice = store.fetch
export const saveHomeOffice = store.save
export const deleteHomeOffice = store.remove
