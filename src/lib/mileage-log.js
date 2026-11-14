//
// The parts of a mileage log beyond date, route, purpose and miles: which car,
// and what its odometer read. Pure, so it's tested.
//
// Neither is required for each trip — the IRS asks for the date, destination,
// business purpose and business miles of each use (Pub. 463, ch. 5; Treas. Reg.
// §1.274-5T(b)(6), (c)(6)) — but the log's own example has odometer columns for
// a reason: readings at each end of a trip make the miles checkable, and the
// year's total miles driven (which Schedule C, Part IV asks for, with how many
// were business, commuting and other) can only be backed up by readings.
//

const num = (v) => {
  const n = Number(v)
  return v === '' || v === null || v === undefined || !Number.isFinite(n) ? null : n
}

// Miles are kept to a tenth, as an odometer shows them.
const tenth = (n) => Math.round(n * 10) / 10

//
// The distance two readings give: a number, or null when either is missing or
// the end isn't past the start (the form says so in words; see odometerProblem).
//
export function odometerMiles(start, end) {
  const a = num(start)
  const b = num(end)
  if (a === null || b === null || b <= a) return null
  return tenth(b - a)
}

// What's wrong with a pair of readings, as a sentence for the form — or null.
export function odometerProblem(start, end) {
  const a = num(start)
  const b = num(end)
  if (a === null || b === null) return null
  return b <= a ? 'The ending reading should be higher than the starting one.' : null
}

// Whether miles typed in differ from what the readings add up to (by more than
// the tenth they're rounded to). Not an error — a detour, or a typo in either.
export function milesDisagree(miles, start, end) {
  const fromOdometer = odometerMiles(start, end)
  const typed = num(miles)
  return fromOdometer !== null && typed !== null && Math.abs(typed - fromOdometer) > 0.1
}

//
// Each vehicle's year, from the trips logged: how many, the business miles, and
// the odometer span the readings cover — for the Summary, so a person sees what
// Schedule C, Part IV will ask for and what they have toward it. Trips with no
// vehicle named are one group (`vehicle: ''`). Most businesses have one.
//
// `odometer` is null when no trip of that vehicle has both readings.
//
export function vehicleYear(trips) {
  const byVehicle = new Map()
  for (const trip of trips) {
    const name = String(trip.fields.vehicle ?? '').trim()
    // "Honda CR-V" and "honda cr-v" are one car; the first spelling is the one shown.
    const key = name.toLowerCase()
    const row = byVehicle.get(key) ?? { vehicle: name, trips: 0, miles: 0, odometer: null }
    row.trips++
    row.miles += Number(trip.fields.miles) || 0

    const start = num(trip.fields.odometerStart)
    const end = num(trip.fields.odometerEnd)
    if (start !== null && end !== null && end > start) {
      const o = row.odometer ?? {
        first: start,
        firstDate: trip.fields.date,
        last: end,
        lastDate: trip.fields.date,
      }
      if (start < o.first || (start === o.first && trip.fields.date < o.firstDate)) {
        o.first = start
        o.firstDate = trip.fields.date
      }
      if (end > o.last) {
        o.last = end
        o.lastDate = trip.fields.date
      }
      row.odometer = o
    }
    byVehicle.set(key, row)
  }
  return [...byVehicle.values()]
    .map((row) => ({
      ...row,
      miles: tenth(row.miles),
      odometer: row.odometer && {
        ...row.odometer,
        span: tenth(row.odometer.last - row.odometer.first),
      },
    }))
    .sort((a, b) => b.miles - a.miles || a.vehicle.localeCompare(b.vehicle))
}
