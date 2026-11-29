import { test } from 'node:test'
import assert from 'node:assert/strict'
import { KM_TO_MILES, businessFlag, parseDistance, readTrips } from '../src/lib/trip-csv.js'

test('a distance is a positive number of miles, with its unit word allowed', () => {
  assert.equal(parseDistance('12.4'), 12.4)
  assert.equal(parseDistance('12.4 mi'), 12.4)
  assert.equal(parseDistance('12 miles'), 12)
  assert.equal(parseDistance('1,204.5'), 1204.5)
  assert.equal(parseDistance('8 km'), 8)
  for (const bad of ['', 'abc', '0', '-3', '12.4.5', null, undefined]) {
    assert.equal(parseDistance(bad), null, String(bad))
  }
})

test('a file’s own word for business and personal is passed on, and anything else is not a guess', () => {
  assert.equal(businessFlag('Business'), true)
  assert.equal(businessFlag('work'), true)
  assert.equal(businessFlag('Personal'), false)
  assert.equal(businessFlag('private'), false)
  assert.equal(businessFlag('Medical'), null)
  assert.equal(businessFlag(''), null)
})

const MILEIQ = `Start Date,End Date,Start Location,End Location,Distance (mi),Category,Purpose,Vehicle
03/04/2026,03/04/2026,"Home, Atlanta GA","Acme Corp, Marietta GA",14.2,Business,Site visit,Honda CR-V
03/05/2026,03/05/2026,"Home, Atlanta GA","Kroger, Atlanta GA",3.1,Personal,,Honda CR-V
03/09/2026,03/09/2026,"Acme Corp, Marietta GA","Home, Atlanta GA",14.2,Business,,Honda CR-V
`

test('a mileage app’s export: columns found by name, and its Business and Personal column kept', () => {
  const r = readTrips(MILEAGE_APP())
  assert.equal(r.ok, true)
  assert.equal(r.hasCategory, true)
  assert.deepEqual(
    r.trips.map((t) => [t.date, t.from, t.to, t.miles, t.purpose, t.vehicle, t.business]),
    [
      [
        '2026-03-04',
        'Home, Atlanta GA',
        'Acme Corp, Marietta GA',
        14.2,
        'Site visit',
        'Honda CR-V',
        true,
      ],
      ['2026-03-05', 'Home, Atlanta GA', 'Kroger, Atlanta GA', 3.1, '', 'Honda CR-V', false],
      ['2026-03-09', 'Acme Corp, Marietta GA', 'Home, Atlanta GA', 14.2, '', 'Honda CR-V', true],
    ],
  )
  // The first date column is the trip's day, not its end.
  assert.equal(r.columns.date, 0)
  assert.equal(r.unit, 'miles')
})
function MILEAGE_APP() {
  return MILEIQ
}

const SPREADSHEET = `Date,From,To,Miles,Odometer Start,Odometer End,Business Purpose
2026-03-04,Home office,Client site,12.5,45000,45012.5,Client visit
2026-03-05,Client site,Supplier,8,45012.5,45020.5,Pick up materials
`

test('a plain spreadsheet: purpose, odometer readings and miles are read, with the readings as text', () => {
  const r = readTrips(SPREADSHEET)
  assert.equal(r.ok, true)
  assert.equal(r.hasCategory, false)
  assert.deepEqual(
    r.trips.map((t) => [t.miles, t.purpose, t.odometerStart, t.odometerEnd, t.business]),
    [
      [12.5, 'Client visit', '45000', '45012.5', null],
      [8, 'Pick up materials', '45012.5', '45020.5', null],
    ],
  )
})

test('a file in kilometres is read as kilometres and converted, to a tenth of a mile', () => {
  const r = readTrips('Date,From,To,Distance (km)\n2026-03-04,A,B,10\n')
  assert.equal(r.unit, 'km')
  assert.equal(r.trips[0].miles, Math.round(10 * KM_TO_MILES * 10) / 10) // 6.2
  assert.equal(r.trips[0].miles, 6.2)
  // The person can say it's miles after all.
  assert.equal(
    readTrips('Date,From,To,Distance (km)\n2026-03-04,A,B,10\n', { unit: 'miles' }).trips[0].miles,
    10,
  )
})

test('a log with a preamble above its header, and rows that are not trips, is read and the rest counted', () => {
  const r = readTrips(`My mileage log
Year,2026

Date,From,To,Miles
03/04/2026,Home,Client,12
Total,,,12
03/06/2026,Home,Client,0
03/07/2026,Home,Client,6.5
`)
  assert.equal(r.ok, true)
  assert.deepEqual(
    r.trips.map((t) => t.miles),
    [12, 6.5],
  )
  assert.equal(r.unreadable, 2)
  assert.equal(r.trips[0].line, 5)
})

test('a log with no header is read from what is in its columns', () => {
  const r = readTrips(
    '03/04/2026,Home,Client site,12.5,Visit\n03/05/2026,Client site,Supplier,8,Parts\n',
  )
  assert.equal(r.ok, true)
  assert.deepEqual(
    r.trips.map((t) => [t.date, t.from, t.to, t.miles, t.purpose]),
    [
      ['2026-03-04', 'Home', 'Client site', 12.5, 'Visit'],
      ['2026-03-05', 'Client site', 'Supplier', 8, 'Parts'],
    ],
  )
})

test('trips come back oldest first', () => {
  const r = readTrips('Date,From,To,Miles\n03/09/2026,A,B,1\n03/02/2026,C,D,2\n')
  assert.deepEqual(
    r.trips.map((t) => t.date),
    ['2026-03-02', '2026-03-09'],
  )
})

test('the person can point at the right columns when the guess is wrong', () => {
  const text = 'When,Where from,Where to,How far\n03/04/2026,Home,Client,12\n'
  assert.equal(readTrips(text).ok, false)
  const fixed = readTrips(text, { columns: { date: 0, from: 1, to: 2, miles: 3 } })
  assert.equal(fixed.ok, true)
  assert.equal(fixed.trips[0].miles, 12)
})

test('what can’t be read says why', () => {
  assert.match(readTrips('').problem, /nothing in it/)
  assert.match(readTrips('Date,From,To,Miles\nfoo,bar,baz,qux\n').problem, /no rows/)
  const big = 'Date,From,To,Miles\n' + '03/04/2026,A,B,1\n'.repeat(5001)
  assert.match(readTrips(big).problem, /5,000/)
})
