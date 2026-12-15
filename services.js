const london = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

export function localTime(date = new Date()) {
  const [day, month, year, h, m, s] = london.format(date).match(/\d+/g).map(Number)
  return {
    day: Date.UTC(year, month - 1, day),
    seconds: h * 3600 + m * 60 + s + date.getMilliseconds() / 1000,
  }
}

export function displayTime(seconds, full = false) {
  const time = new Date(Math.round(seconds * 1000)).toISOString()
  return time.slice(11, full ? 19 : 16)
}

function runs(calendar, day) {
  const [start, end, days, exceptions] = calendar
  const date = new Date(day)
  const stamp = date.toISOString().slice(0, 10).replaceAll('-', '')
  return (
    exceptions[stamp] ?? (stamp >= start && stamp <= end && days[(date.getUTCDay() + 6) % 7] === '1')
  )
}

function buildDay(data, day) {
  const trips = []
  const departures = new Set()
  // Prefer the later timetable revision if calendars overlap.
  const services = Object.entries(data.services).sort(([a], [b]) =>
    data.calendar[b][0].localeCompare(data.calendar[a][0]),
  )
  const stoppingPatterns = []
  // Include arrivals just past midnight on the station boards.
  for (const offset of [-1, 0, 1]) {
    for (const [id, service] of services) {
      if (!runs(data.calendar[id], day + 86400000 * offset)) continue
      for (const [line, index, seconds] of service) {
        const calls = data.patterns[index]
        const start = seconds + offset * 86400
        const end = start + calls.at(-1)[1]
        if (end <= 0 || start >= 90000) continue
        // Matching journeys can differ by a minute at intermediate stops.
        stoppingPatterns[index] ??= calls.map(([station]) => station).join(',')
        const key = line + '/' + stoppingPatterns[index] + '/' + start
        if (departures.has(key)) continue
        departures.add(key)
        trips.push({ id: key, line, calls, start, end })
      }
    }
  }
  return trips.sort((a, b) => a.start - b.start)
}

// TfL supplies countdowns at platforms. Infer the incoming leg from the
// following stop and current-location text where a branch has two approaches.
export function predictions(rows, line, stations, now) {
  const vehicles = new Map()
  for (const row of rows) {
    if (!stations[row.naptanId] || !row.vehicleId || row.vehicleId === '000') continue
    if (Math.abs(now - Date.parse(row.timestamp)) > 100000) continue
    // Direction can be absent on individual predictions for the same train.
    const key = row.vehicleId
    if (!vehicles.has(key)) vehicles.set(key, [])
    vehicles.get(key).push(row)
  }
  const trains = []
  for (const rows of vehicles.values()) {
    rows.sort((a, b) => Date.parse(a.expectedArrival) - Date.parse(b.expectedArrival))
    const first = rows[0]
    const next = rows.find((r) => r.naptanId !== first.naptanId)
    const to = first.naptanId
    const candidates = [...(line.graph.get(to)?.keys() ?? [])].filter((id) => id !== next?.naptanId)
    const from =
      candidates.find((s) => first.currentLocation?.includes(stations[s].name)) ?? candidates[0]
    if (!from) continue
    const duration = 22 + line.graph.get(to).get(from).distance / 13
    if (Date.parse(first.expectedArrival) - now > Math.max(240, duration * 2) * 1000) continue
    const calls = [[from, -duration, -duration]]
    const arrival = Date.parse(first.expectedArrival)
    for (const row of rows) {
      const seconds = (Date.parse(row.expectedArrival) - arrival) / 1000
      if (calls.at(-1)[0] !== row.naptanId) calls.push([row.naptanId, seconds, seconds])
    }
    trains.push({
      line: line.index,
      calls,
      start: arrival / 1000,
      end: Date.parse(rows.at(-1).expectedArrival) / 1000 + 15,
      destination: first.destinationNaptanId,
      predicted: true,
      id: line.id + '-' + first.vehicleId,
    })
  }
  return trains
}

export function service(data, lines, stations) {
  let day,
    trips,
    nextRefresh = 0,
    active = []
  const live = new Map()
  let request = 0
  async function refresh() {
    const line = lines[request++ % lines.length]
    try {
      const response = await fetch('https://api.tfl.gov.uk/Line/' + line.id + '/Arrivals', {
        signal: AbortSignal.timeout(12000),
      })
      if (!response.ok) return
      const rows = await response.json()
      const now = Date.now()
      const trains = predictions(rows, line, stations, now)
      if (trains.length) live.set(line.index, { trains, updated: now })
    } catch {
      // The packaged schedule remains available offline.
    }
  }
  // Stagger lines to avoid a burst on page load.
  function poll() {
    refresh()
    setTimeout(poll, request < lines.length ? 750 : 3000)
  }
  poll()

  function update(time) {
    if (day !== time.day) {
      day = time.day
      trips = buildDay(data, day)
      nextRefresh = 0
    }
    const now = Date.now()
    if (
      now >= nextRefresh ||
      Math.abs(time.seconds - (active.seconds ?? -100)) > 3 ||
      time.live !== active.live
    ) {
      for (const [id, feed] of live) if (now - feed.updated > 85000) live.delete(id)
      active = trips.filter(
        (t) =>
          t.start <= time.seconds + 4 && t.end >= time.seconds - 4 && !(time.live && live.has(t.line)),
      )
      if (time.live) for (const feed of live.values()) active.push(...feed.trains)
      active.seconds = time.seconds
      active.live = time.live
      nextRefresh = now + 1500
    }
    return active
  }
  function arrivals(id, time) {
    const board = []
    function collect(trip, seconds) {
      if (!lines[trip.line].visible || trip.end < seconds || trip.start > seconds + 3600) return
      for (const [station, arr] of trip.calls) {
        const wait = trip.start + arr - seconds
        const dest = trip.destination || trip.calls.at(-1)[0]
        if (station === id && wait >= 0 && dest !== id && stations[dest]) {
          board.push({ line: trip.line, destination: stations[dest].name, wait })
        }
      }
    }
    for (const t of trips) if (!time.live || !live.has(t.line)) collect(t, time.seconds)
    if (time.live)
      for (const feed of live.values()) for (const t of feed.trains) collect(t, Date.now() / 1000)
    return board.sort((a, b) => a.wait - b.wait).slice(0, 4)
  }
  return { update, arrivals, live }
}

export function position(trip, seconds, line) {
  const elapsed = (trip.predicted ? Date.now() / 1000 : seconds) - trip.start
  const calls = trip.calls
  if (trip.predicted ? elapsed > calls.at(-1)[1] + 15 : elapsed < 0 || elapsed > calls.at(-1)[1]) return
  let i = 1
  while (i < calls.length - 1 && elapsed > calls[i][1]) i++
  const [from, arr, dep] = calls[i - 1]
  const [to, end] = calls[i]
  if (from === to) return
  const start = Math.max(dep, arr + Math.min(16, (end - arr) * 0.24))
  const edge = line.route(from, to)
  if (!edge) return
  const t = Math.max(0, Math.min(1, (elapsed - start) / Math.max(1, end - start)))
  // Acceleration and braking occupy the first and last fifth of each run.
  const progress = t < 0.2 ? (t * t) / 0.32 : t > 0.8 ? 1 - (1 - t) ** 2 / 0.32 : (t - 0.1) / 0.8
  return { edge, progress }
}
