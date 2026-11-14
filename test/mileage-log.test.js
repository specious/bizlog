import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  milesDisagree,
  odometerMiles,
  odometerProblem,
  vehicleYear,
} from '../src/lib/mileage-log.js'

test('two readings give the distance, to a tenth', () => {
  assert.equal(odometerMiles('48210.5', '48222.9'), 12.4)
  assert.equal(odometerMiles(100, 112), 12)
  assert.equal(odometerMiles('0.1', '0.3'), 0.2)
})

test('a missing, equal or backwards reading gives no distance', () => {
  assert.equal(odometerMiles('', '100'), null)
  assert.equal(odometerMiles('100', ''), null)
  assert.equal(odometerMiles('100', '100'), null)
  assert.equal(odometerMiles('100', '90'), null)
  assert.equal(odometerMiles('abc', '90'), null)
})

test('only a pair of readings with the end not past the start is a problem', () => {
  assert.equal(odometerProblem('100', '90') !== null, true)
  assert.equal(odometerProblem('100', '100') !== null, true)
  assert.equal(odometerProblem('100', '101'), null)
  assert.equal(odometerProblem('100', ''), null, 'half a pair is just not finished')
  assert.equal(odometerProblem('', ''), null)
})

test('typed miles disagree with the readings by more than the rounding, and not otherwise', () => {
  assert.equal(milesDisagree('12.4', '100', '112.4'), false)
  assert.equal(milesDisagree('12.5', '100', '112.4'), false, 'within a tenth')
  assert.equal(milesDisagree('20', '100', '112.4'), true)
  assert.equal(milesDisagree('', '100', '112.4'), false, 'nothing typed')
  assert.equal(milesDisagree('20', '', ''), false, 'no readings to disagree with')
})

const trip = (date, miles, over = {}) => ({ fields: { date, miles, ...over } })

test('a year of trips is grouped by vehicle, busiest first, unnamed ones together', () => {
  const rows = vehicleYear([
    trip('2026-01-05', 10, { vehicle: 'Civic' }),
    trip('2026-01-06', 100, { vehicle: 'Truck' }),
    trip('2026-01-07', 5),
    trip('2026-01-08', 20, { vehicle: ' Civic ' }),
  ])
  assert.deepEqual(
    rows.map((r) => [r.vehicle, r.trips, r.miles]),
    [
      ['Truck', 1, 100],
      ['Civic', 2, 30],
      ['', 1, 5],
    ],
  )
})

test('the odometer span runs from the lowest start to the highest end, with their dates', () => {
  const [row] = vehicleYear([
    trip('2026-03-01', 12, { odometerStart: 5100, odometerEnd: 5112 }),
    trip('2026-01-02', 10, { odometerStart: 5000, odometerEnd: 5010 }),
    trip('2026-06-01', 30, { odometerStart: 5500, odometerEnd: 5530 }),
  ])
  assert.deepEqual(row.odometer, {
    first: 5000,
    firstDate: '2026-01-02',
    last: 5530,
    lastDate: '2026-06-01',
    span: 530,
  })
})

test('trips with only one reading, or a backwards pair, do not count toward the span', () => {
  const [row] = vehicleYear([
    trip('2026-01-02', 10, { odometerStart: 5000, odometerEnd: '' }),
    trip('2026-01-03', 10, { odometerStart: 5100, odometerEnd: 5000 }),
  ])
  assert.equal(row.odometer, null)
  assert.equal(row.trips, 2)
})

test('miles add up without floating-point crumbs', () => {
  const [row] = vehicleYear([trip('2026-01-01', 0.1), trip('2026-01-02', 0.2)])
  assert.equal(row.miles, 0.3)
})

test('no trips, no vehicles', () => {
  assert.deepEqual(vehicleYear([]), [])
})

// --- the remembered vehicle names -----------------------------------------
let store
beforeEach(() => {
  store = new Map()
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  }
})

test('the last vehicle used is remembered, and the others are suggested, newest first', async () => {
  const { knownVehicles, lastVehicle, rememberVehicle } = await import('../src/lib/vehicles.js')
  assert.equal(lastVehicle(), '')
  rememberVehicle('Civic')
  rememberVehicle('Truck')
  rememberVehicle('civic')
  assert.equal(lastVehicle(), 'civic')
  assert.deepEqual(knownVehicles(), ['civic', 'Truck'], 'a name is not kept twice')
})

test('a blank vehicle is not remembered, and storage that refuses changes nothing', async () => {
  const { knownVehicles, lastVehicle, rememberVehicle } = await import('../src/lib/vehicles.js')
  rememberVehicle('   ')
  assert.deepEqual(knownVehicles(), [])
  globalThis.localStorage = {
    getItem: () => {
      throw new Error('blocked')
    },
    setItem: () => {
      throw new Error('blocked')
    },
  }
  assert.doesNotThrow(() => rememberVehicle('Civic'))
  assert.equal(lastVehicle(), '')
  assert.deepEqual(knownVehicles(), [])
})
