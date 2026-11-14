import { GIFTS_CATEGORY, MEALS_CATEGORY, TRAVEL_CATEGORY } from './categories.js'

//
// What the IRS asks you to be able to show about a meal, about a business gift,
// and about the travel a meal (or a plane ticket, or a hotel) belongs to. Pure,
// so it's tested.
//
// A business meal is deductible, at 50% (tax and tip included), only in two
// situations — and the person has to be able to say which one it was:
//
//   - With a business associate: you, or someone who works for you, were
//     there, and the food was for you and a customer, client, supplier,
//     employee, agent, partner or professional adviser (current or prospective),
//     and wasn't lavish. (IRC §274(k); Treas. Reg. §1.274-12(a), (b)(3).)
//   - Away from home overnight: your own meals while travelling for business
//     far enough, for long enough, that you need to stop for sleep or rest.
//     These carry the full travel record — where, and the dates you left and
//     returned. (Pub. 463, ch. 1; Treas. Reg. §1.274-5T(b)(2).)
//
// A meal eaten alone near home isn't either of those, however long the working
// day — which is the one gig workers and anyone on the road locally most often
// get wrong. The form says so, rather than leaving it to be learned at an audit.
//
// A business gift is deductible up to $25 per person per year, and the record
// is the cost, the date, what it was, why, and who it was for (Pub. 463, ch. 3,
// Table 5-1). Who it was for is kept in `businessAssociates`, like a meal's.
//
// Entertainment (tickets, golf, a night out) isn't deductible at all, and the
// food at an event is deductible only when it's billed separately from it.
//
// Nothing here blocks a save: a person at a counter with a receipt in hand must
// be able to log it. A meal that's missing its explanation is flagged instead
// (see detailGaps), in the form and in the year's summary.
//

export const MEAL_WITH_ASSOCIATE = 'Business associate'
export const MEAL_ON_TRAVEL = 'Travel'

// Saved in the Sheet as `id`; `label` is what the chips say.
export const MEAL_TYPES = [
  { id: MEAL_WITH_ASSOCIATE, label: 'With a business associate' },
  { id: MEAL_ON_TRAVEL, label: 'Away from home overnight' },
]

export const isMeal = (category) => category === MEALS_CATEGORY
export const isTravel = (category) => category === TRAVEL_CATEGORY
export const isGift = (category) => category === GIFTS_CATEGORY

const text = (v) => String(v ?? '').trim()

// Whether the trip's where-and-when applies: lodging and fares on a trip, and
// the meals eaten on one.
export function travelApplies(fields) {
  return (
    isTravel(fields.category) || (isMeal(fields.category) && fields.mealType === MEAL_ON_TRAVEL)
  )
}

// Both dates given, and the trip ends before it starts.
export const travelDatesBackwards = (start, end) => Boolean(start && end && end < start)

//
// The fields as they should be saved: what doesn't apply to this category is
// emptied, so changing a category (or the kind of meal) afterwards can't leave
// a stale associate or destination behind in the Sheet.
//
export function tidyDetails(fields) {
  const meal = isMeal(fields.category)
  const travel = travelApplies(fields)
  return {
    ...fields,
    mealType: meal ? text(fields.mealType) : '',
    businessAssociates:
      (meal && fields.mealType === MEAL_WITH_ASSOCIATE) || isGift(fields.category)
        ? text(fields.businessAssociates)
        : '',
    travelDestination: travel ? text(fields.travelDestination) : '',
    travelStart: travel ? text(fields.travelStart) : '',
    travelEnd: travel ? text(fields.travelEnd) : '',
  }
}

//
// What's still missing from an expense for the IRS's questions to be answered:
// a list of { key, message }, empty when there's nothing to ask. `message` is
// the one-line nudge shown on the form; `key` lets the summary count them.
//
export function detailGaps(fields) {
  const gaps = []
  if (isMeal(fields.category)) {
    if (!text(fields.mealType)) {
      gaps.push({
        key: 'meal-type',
        message:
          'Say whether this meal was with a business associate or while away from home overnight.',
      })
    } else if (fields.mealType === MEAL_WITH_ASSOCIATE && !text(fields.businessAssociates)) {
      gaps.push({
        key: 'associates',
        message: 'Note who the meal was with, and how they relate to your business.',
      })
    }
  }
  if (isGift(fields.category) && !text(fields.businessAssociates)) {
    gaps.push({ key: 'gift-recipient', message: 'Note who the gift was for, and what it was.' })
  }
  if (travelApplies(fields)) {
    if (!text(fields.travelDestination)) {
      gaps.push({ key: 'destination', message: 'Note where the trip was to.' })
    }
    if (!text(fields.travelStart) || !text(fields.travelEnd)) {
      gaps.push({ key: 'travel-dates', message: 'Note the dates you left and returned.' })
    }
  }
  return gaps
}
