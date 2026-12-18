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

function normalizeFacilities(facilities) {
  if (!facilities) return null
  const ticketHalls = []
  const barriers = [...(facilities.barriers ?? [])]
  for (const item of facilities.ticketHalls ?? []) {
    if ((item.type ?? '').toLowerCase().includes('barrier') || /ticket\s+gate/i.test(item.name ?? '')) barriers.push(item)
    else ticketHalls.push(item)
  }
  return { ...facilities, ticketHalls, barriers }
}

export async function loadAppData(fetcher = fetch) {
  const [network, cityResult, timetableResult, facilitiesResult, geometryResult, engineeringResult, platformsResult, terrainResult, junctionsResult] = await Promise.all([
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
    readJson(fetcher, 'station-facilities')
      .then((data) => ({ data, unavailable: false }))
      .catch(() => ({ data: null, unavailable: true })),
    readJson(fetcher, 'station-geometry')
      .then((data) => ({ data, unavailable: false }))
      .catch(() => ({ data: null, unavailable: true })),
    readJson(fetcher, 'station-engineering')
      .then((data) => ({ data, unavailable: false }))
      .catch(() => ({ data: null, unavailable: true })),
    readJson(fetcher, 'station-platforms')
      .then((data) => ({ data, unavailable: false }))
      .catch(() => ({ data: null, unavailable: true })),
    readJson(fetcher, 'terrain')
      .then((data) => ({ data, unavailable: false }))
      .catch(() => ({ data: null, unavailable: true })),
    readJson(fetcher, 'track-junctions')
      .then((data) => ({ data: Array.isArray(data.records) ? data.records : [], unavailable: false }))
      .catch(() => ({ data: [], unavailable: true })),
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
  const normalizeName = (name) => (name ?? '').toLowerCase().replaceAll('&', 'and').replace(/[^a-z0-9]/g, '')
  const facilityIndex = new Map(
    Object.entries(facilitiesResult.data?.stations ?? {}).map(([name, facilities]) => [normalizeName(name), facilities]),
  )
  const facilityAliases = new Map([
    ['Bank', 'Bank Monument'],
    ['Monument', 'Bank Monument'],
    ['Edgware Road (Circle Line)', 'Edgware Road'],
    ['Paddington (H&C Line)', 'Paddington Hammersmith & City'],
    ['Hammersmith (H&C Line)', 'Hammersmith (H & City)'],
    ['Hammersmith (Dist&Picc Line)', 'Hammersmith'],
    ['Heathrow Terminals 2 & 3', 'Heathrow Terminals 1,2,3'],
  ].map(([stationName, facilityName]) => [normalizeName(stationName), normalizeName(facilityName)]))
  for (const station of Object.values(stations)) {
    const key = normalizeName(station.name)
    const facilities = facilityIndex.get(key) ?? facilityIndex.get(facilityAliases.get(key))
    station.facilities = normalizeFacilities(facilities)
    station.facilitySurveyAvailable = Boolean(facilities)
  }
  for (const [id, station] of Object.entries(stations))
    station.platforms = platformsResult.data?.stations?.[id] ?? []
  const engineeringIndex = new Map(
    Object.entries(engineeringResult.data?.stations ?? {}).map(([name, profile]) => [normalizeName(name), profile]),
  )
  for (const station of Object.values(stations))
    station.escalatorProfile = engineeringIndex.get(normalizeName(station.name)) ?? null
  const geometryIndex = new Map(
    Object.entries(geometryResult.data?.models ?? {}).map(([name, model]) => [normalizeName(name), model]),
  )
  for (const station of Object.values(stations))
    station.geometry = geometryIndex.get(normalizeName(station.name)) ?? null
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
    terrain: terrainResult.data,
    terrainUnavailable: terrainResult.unavailable,
    junctions: junctionsResult.data,
    junctionsUnavailable: junctionsResult.unavailable,
    cityUnavailable: cityResult.unavailable,
    timetableUnavailable: timetableResult.unavailable,
    facilitiesUnavailable: facilitiesResult.unavailable,
    platformsUnavailable: platformsResult.unavailable,
    geometryUnavailable: geometryResult.unavailable,
    droppedStations,
    droppedSegments,
  }
}
