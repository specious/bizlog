//
// The header row of each tab that keeps year records. Kept apart from the modules
// that read and write them, because the Sheet code (google-api.js, part of what the
// home screen loads) needs only these lists to check and make tabs, and shouldn't
// pull in the depreciation tables and the rest to get them.
//

export const VEHICLE_HEADERS = [
  'Year',
  'Vehicle',
  'Placed In Service',
  'Odometer Start',
  'Odometer End',
  'Commuting Miles',
  'Available Off-Duty',
  'Other Vehicle Available',
  'Has Evidence',
  'Evidence Written',
  'Notes',
  'Logged At',
  'Entry ID',
  'Edited At',
]

export const TAX_PAYMENT_HEADERS = [
  'Date Paid',
  'Amount',
  'Tax Year',
  'Method',
  'Confirmation',
  'Notes',
  'Logged At',
  'Entry ID',
  'Edited At',
]

export const TAX_YEAR_HEADERS = [
  'Tax Year',
  'Prior-Year Tax',
  'Prior-Year AGI Over Limit',
  'Prior-Year Had No Tax',
  'Expected Tax This Year',
  'Withholding This Year',
  'Notes',
  'Logged At',
  'Entry ID',
  'Edited At',
]

export const ASSET_HEADERS = [
  'Description',
  'Class',
  'Date Acquired',
  'Date Placed In Service',
  'Cost',
  'Business Use %',
  'Section 179',
  'Special Allowance',
  'Election',
  'Disposed On',
  'Notes',
  'Logged At',
  'Entry ID',
  'Edited At',
]

export const HOME_OFFICE_HEADERS = [
  'Tax Year',
  'Method',
  'Office Square Feet',
  'Home Square Feet',
  'Months Used',
  'Mortgage Interest',
  'Real Estate Taxes',
  'Insurance',
  'Rent',
  'Repairs',
  'Utilities',
  'Other Expenses',
  'Home Cost Without Land',
  'First Used For Business',
  'Carryover From Last Year',
  'Notes',
  'Logged At',
  'Entry ID',
  'Edited At',
]
