import { createRecordStore } from './record-store.js'
import {
  ASSET_COLUMNS,
  ASSET_ID_COLUMN,
  buildAssetRow,
  parseAssetRow,
  sameAssetFields,
} from './asset-records.js'

//
// The Assets tab (see asset-records.js), through the record store. Two assets can
// look alike (two laptops bought the same day), so nothing is refused as a
// duplicate; saving the same new one twice is still safe (see record-store.js).
//
const store = createRecordStore({
  tab: 'Assets',
  columns: ASSET_COLUMNS,
  idColumn: ASSET_ID_COLUMN,
  parse: parseAssetRow,
  build: buildAssetRow,
  same: sameAssetFields,
  isBlank: (r) => !(r.id || r.fields.description || r.fields.cost),
  // Newest placed in service first.
  sort: (a, b) => b.fields.placed.localeCompare(a.fields.placed),
})

export const fetchAssets = store.fetch
export const saveAsset = store.save
export const deleteAsset = store.remove
