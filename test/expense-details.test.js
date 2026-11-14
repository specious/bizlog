import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MEAL_ON_TRAVEL,
  MEAL_TYPES,
  MEAL_WITH_ASSOCIATE,
  detailGaps,
  isMeal,
  tidyDetails,
  travelApplies,
  travelDatesBackwards,
} from '../src/lib/expense-details.js'

const meal = (over = {}) => ({ category: 'Meals (50%)', ...over })

test('the two kinds of meal are the two the rules allow, and are saved by their id', () => {
  assert.deepEqual(
    MEAL_TYPES.map((t) => t.id),
    [MEAL_WITH_ASSOCIATE, MEAL_ON_TRAVEL],
  )
  assert.equal(isMeal('Meals (50%)'), true)
  assert.equal(isMeal('Supplies'), false)
})

test('trip details apply to travel, and to a meal eaten on a trip, and nothing else', () => {
  assert.equal(travelApplies({ category: 'Travel' }), true)
  assert.equal(travelApplies(meal({ mealType: MEAL_ON_TRAVEL })), true)
  assert.equal(travelApplies(meal({ mealType: MEAL_WITH_ASSOCIATE })), false)
  assert.equal(travelApplies(meal()), false)
  assert.equal(travelApplies({ category: 'Supplies', mealType: MEAL_ON_TRAVEL }), false)
})

test('a meal with no kind chosen is asked about, and nothing else is asked yet', () => {
  assert.deepEqual(
    detailGaps(meal()).map((g) => g.key),
    ['meal-type'],
  )
})

test('a business meal needs who it was with', () => {
  assert.deepEqual(
    detailGaps(meal({ mealType: MEAL_WITH_ASSOCIATE })).map((g) => g.key),
    ['associates'],
  )
  assert.deepEqual(
    detailGaps(meal({ mealType: MEAL_WITH_ASSOCIATE, businessAssociates: '  ' })).map((g) => g.key),
    ['associates'],
    'spaces are not an answer',
  )
  assert.deepEqual(
    detailGaps(meal({ mealType: MEAL_WITH_ASSOCIATE, businessAssociates: 'Jane Park, client' })),
    [],
  )
})

test('a meal on a trip needs the trip: where, and the dates left and returned', () => {
  assert.deepEqual(
    detailGaps(meal({ mealType: MEAL_ON_TRAVEL })).map((g) => g.key),
    ['destination', 'travel-dates'],
  )
  assert.deepEqual(
    detailGaps(
      meal({ mealType: MEAL_ON_TRAVEL, travelDestination: 'Denver', travelStart: '2026-09-16' }),
    ).map((g) => g.key),
    ['travel-dates'],
    'one date is not both',
  )
  assert.deepEqual(
    detailGaps(
      meal({
        mealType: MEAL_ON_TRAVEL,
        travelDestination: 'Denver',
        travelStart: '2026-09-16',
        travelEnd: '2026-09-18',
      }),
    ),
    [],
  )
})

test('plain travel asks for the trip too; other categories ask for nothing', () => {
  assert.deepEqual(
    detailGaps({ category: 'Travel' }).map((g) => g.key),
    ['destination', 'travel-dates'],
  )
  assert.deepEqual(detailGaps({ category: 'Supplies' }), [])
  assert.deepEqual(detailGaps({ category: 'Office expense', mealType: '' }), [])
})

test('every gap has a sentence to show', () => {
  for (const g of [
    ...detailGaps(meal()),
    ...detailGaps(meal({ mealType: MEAL_WITH_ASSOCIATE })),
    ...detailGaps({ category: 'Travel' }),
  ]) {
    assert.match(g.message, /\.$/)
  }
})

test('a trip that ends before it starts is backwards; a one-day trip and a half-filled one are not', () => {
  assert.equal(travelDatesBackwards('2026-09-18', '2026-09-16'), true)
  assert.equal(travelDatesBackwards('2026-09-16', '2026-09-16'), false)
  assert.equal(travelDatesBackwards('2026-09-16', ''), false)
  assert.equal(travelDatesBackwards('', ''), false)
})

test('changing the category cannot leave stale details behind in the Sheet', () => {
  const was = {
    category: 'Supplies',
    mealType: MEAL_WITH_ASSOCIATE,
    businessAssociates: 'Jane Park',
    travelDestination: 'Denver',
    travelStart: '2026-09-16',
    travelEnd: '2026-09-18',
  }
  const tidy = tidyDetails(was)
  assert.equal(tidy.mealType, '')
  assert.equal(tidy.businessAssociates, '')
  assert.equal(tidy.travelDestination, '')
  assert.equal(tidy.travelStart, '')
  assert.equal(tidy.travelEnd, '')
})

test('switching a meal from a trip to a business meal drops the trip', () => {
  const tidy = tidyDetails({
    category: 'Meals (50%)',
    mealType: MEAL_WITH_ASSOCIATE,
    businessAssociates: ' Jane Park ',
    travelDestination: 'Denver',
    travelStart: '2026-09-16',
    travelEnd: '2026-09-18',
  })
  assert.equal(tidy.businessAssociates, 'Jane Park', 'trimmed')
  assert.equal(tidy.travelDestination, '')
  assert.equal(tidy.travelStart, '')
})

test('switching a meal from a business meal to a trip drops the associates', () => {
  const tidy = tidyDetails({
    category: 'Meals (50%)',
    mealType: MEAL_ON_TRAVEL,
    businessAssociates: 'Jane Park',
    travelDestination: 'Denver',
    travelStart: '2026-09-16',
    travelEnd: '2026-09-18',
  })
  assert.equal(tidy.businessAssociates, '')
  assert.equal(tidy.travelDestination, 'Denver')
})

test('tidying keeps every other field exactly as it was', () => {
  const tidy = tidyDetails({ category: 'Supplies', vendor: 'V', amount: '4' })
  assert.equal(tidy.vendor, 'V')
  assert.equal(tidy.amount, '4')
})

test('a business gift asks who it was for, and keeps the answer', () => {
  assert.deepEqual(
    detailGaps({ category: 'Business gifts' }).map((g) => g.key),
    ['gift-recipient'],
  )
  assert.deepEqual(
    detailGaps({ category: 'Business gifts', businessAssociates: 'Jane Park, a basket' }),
    [],
  )
  const tidy = tidyDetails({ category: 'Business gifts', businessAssociates: ' Jane Park ' })
  assert.equal(tidy.businessAssociates, 'Jane Park')
  assert.equal(tidy.mealType, '')
})
