const emptyCity = () => ({ water: [], park: [], major: [], street: [], rail: [] })
const emptyTimetable = () => ({
  patterns: [],
  services: {},
  calendar: {},
  info: { feed_version: 'Unavailable' },
})

async function readJson(fetcher, name) {
  const response = await fetcher('/' + name + '.json')
  if (!response?.ok) throw new Error(name + ' data is unavailable' + (response?.status ? ' (' + response.status + ')' : ''))
  return response.json()
}

export async function loadAppData(fetcher = fetch) {
  const [network, cityResult, timetableResult] = await Promise.all([
    readJson(fetcher, 'network'),
    readJson(fetcher, 'city')
      .then((city) => {
        if (!city || !['water', 'park', 'major', 'street', 'rail'].every((key) => Array.isArray(city[key])))
          throw new Error('invalid city data')
        return { city, unavailable: false }
      })
      .catch(() => ({ city: emptyCity(), unavailable: true })),
    readJson(fetcher, 'timetable')
      .then((timetable) => {
        if (!Array.isArray(timetable.patterns) || !timetable.services || !timetable.calendar || !timetable.info)
          throw new Error('invalid timetable data')
        return { timetable, unavailable: false }
      })
      .catch(() => ({ timetable: emptyTimetable(), unavailable: true })),
  ])
  if (!Array.isArray(network.lines) || !network.stations || typeof network.stations !== 'object')
    throw new Error('Network data has an invalid format')
  const stations = {}
  for (const [id, station] of Object.entries(network.stations)) {
    if (station?.pos?.length !== 2 || !station.pos.every(Number.isFinite) || !station.levels) continue
    station.levels = Object.fromEntries(
      Object.entries(station.levels).filter(([, level]) =>
        Array.isArray(level) && Number.isFinite(level[0]) && Number.isFinite(level[1]),
      ),
    )
    if (!Object.keys(station.levels).length) continue
    stations[id] = station
  }
  const droppedStations = Object.keys(network.stations).length - Object.keys(stations).length
  network.stations = stations
  let droppedSegments = 0
  network.lines = network.lines.map((line, index) =>
    line && typeof line === 'object' ? line : { id: String(index), name: 'Unavailable line', segments: [] },
  )
  for (const [lineIndex, line] of network.lines.entries()) {
    line.index = lineIndex
    const segments = Array.isArray(line.segments) ? line.segments : []
    line.segments = segments.filter((segment) => {
      const [from, to, points] = Array.isArray(segment) ? segment : []
      const valid =
        from !== to &&
        stations[from]?.levels[lineIndex] &&
        stations[to]?.levels[lineIndex] &&
        Array.isArray(points)
      if (!valid) droppedSegments++
      return valid
    })
  }
  return {
    network,
    timetable: timetableResult.timetable,
    city: cityResult.city,
    cityUnavailable: cityResult.unavailable,
    timetableUnavailable: timetableResult.unavailable,
    droppedStations,
    droppedSegments,
  }
}
