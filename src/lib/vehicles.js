//
// The vehicle names a person has used, kept on this device so the trip form can
// start on the last one and suggest the others. A nicety, like the remembered
// payment method: storage that refuses (a private window, a full disk) leaves
// the field empty and nothing else changes.
//
const LAST_KEY = 'bizlog.lastVehicle'
const ALL_KEY = 'bizlog.vehicles'
const KEEP = 6

function read(key) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Not remembered; the next trip starts without it.
  }
}

export const lastVehicle = () => read(LAST_KEY) || ''

export function knownVehicles() {
  try {
    const list = JSON.parse(read(ALL_KEY) || '[]')
    return Array.isArray(list) ? list.filter((v) => typeof v === 'string' && v) : []
  } catch {
    return []
  }
}

// Called when a trip is saved with a vehicle named; most recent first.
export function rememberVehicle(name) {
  const vehicle = String(name ?? '').trim()
  if (!vehicle) return
  write(LAST_KEY, vehicle)
  const others = knownVehicles().filter((v) => v.toLowerCase() !== vehicle.toLowerCase())
  write(ALL_KEY, JSON.stringify([vehicle, ...others].slice(0, KEEP)))
}
