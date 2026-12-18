import test from 'node:test'
import assert from 'node:assert/strict'
import { loadAppData } from './app-data.js'

const valid = {
  network: { lines: [], stations: {} },
  timetable: { patterns: [], services: {}, calendar: {}, info: { feed_version: 'test' } },
  city: { water: [], park: [], major: [], street: [], rail: [] },
}
const response = (body, ok = true, status = 200) => ({ ok, status, json: async () => body })

test('app data loads with a plain-map fallback when optional city data is unavailable', async () => {
  const result = await loadAppData(async (url) => {
    const name = url.slice(1, -5)
    if (name === 'city') throw new Error('offline')
    return response(valid[name])
  })
  assert.equal(result.cityUnavailable, true)
  assert.deepEqual(result.city.street, [])
})

test('required network failures identify the missing asset', async () => {
  await assert.rejects(
    loadAppData(async (url) => url === '/network.json' ? response(null, false, 503) : response(valid[url.slice(1, -5)])),
    /network data is unavailable \(503\)/,
  )
})

test('unavailable timetable falls back cleanly so the map can still start', async () => {
  const result = await loadAppData(async (url) =>
    url === '/timetable.json' ? response(null, false, 503) : response(valid[url.slice(1, -5)]),
  )
  assert.equal(result.timetableUnavailable, true)
  assert.deepEqual(result.timetable.patterns, [])
  assert.equal(result.timetable.info.feed_version, 'Unavailable')
})

test('malformed network is rejected before scene startup', async () => {
  await assert.rejects(loadAppData(async () => response({})), /Network data has an invalid format/)
})

test('invalid stations and links are removed without discarding the rest of the network', async () => {
  const network = {
    lines: [{ name: 'Test', segments: [['good', 'missing', []], ['good', 'good', []]] }],
    stations: {
      good: { pos: [0, 0], levels: { 0: [0, 0, false] } },
      invalid: { pos: ['bad', 0], levels: { 0: [0, 0, false] } },
    },
  }
  const result = await loadAppData(async (url) => response(url === '/network.json' ? network : valid[url.slice(1, -5)]))
  assert.equal(result.droppedStations, 1)
  assert.equal(result.droppedSegments, 2)
  assert.equal(result.network.lines[0].segments.length, 0)
})

test('published station facility records attach to stations by normalized name', async () => {
  const network = {
    lines: [],
    stations: { angel: { name: 'Angel', pos: [0, 0], levels: { 0: [20, 0, false] } } },
  }
  const facilities = {
    stations: {
      Angel: { ticketHalls: [{ name: 'Ticket Hall' }], escalators: [{ direction: 'Up' }], stairs: [], lifts: [], entrances: [], barriers: [], rooms: [] },
    },
  }
  const result = await loadAppData(async (url) =>
    response(url === '/network.json' ? network : url === '/station-facilities.json' ? facilities : valid[url.slice(1, -5)]),
  )
  assert.equal(result.network.stations.angel.facilities.ticketHalls[0].name, 'Ticket Hall')
  assert.equal(result.network.stations.angel.facilities.escalators.length, 1)
})

test('TfL platform records attach directly by station NaPTAN id, including stations without facility references', async () => {
  const network = {
    lines: [{ id: 'district', name: 'District', segments: [] }],
    stations: {
      '940GZZLUEPY': { name: 'East Putney', pos: [0, 0], levels: { 0: [0, 0, false] } },
    },
  }
  const platforms = {
    stations: {
      '940GZZLUEPY': [{ lineId: 'district', direction: 'Westbound', number: '2', platformId: 'ep-west' }],
    },
  }
  const result = await loadAppData(async (url) =>
    response(url === '/network.json' ? network : url === '/station-platforms.json' ? platforms : valid[url.slice(1, -5)]),
  )
  assert.deepEqual(result.network.stations['940GZZLUEPY'].platforms, [
    { lineId: 'district', direction: 'Westbound', number: '2', platformId: 'ep-west' },
  ])
})

test('station-specific measured escalator profiles attach to the matching station', async () => {
  const network = {
    lines: [],
    stations: { angel: { name: 'Angel', pos: [0, 0], levels: { 7: [35.6, -6, false] } } },
  }
  const engineering = {
    stations: { Angel: { escalatorLengthM: 60, escalatorVerticalRiseM: 27.5, source: 'museum' } },
  }
  const result = await loadAppData(async (url) =>
    response(
      url === '/network.json' ? network :
        url === '/station-engineering.json' ? engineering : valid[url.slice(1, -5)],
    ),
  )
  assert.deepEqual(result.network.stations.angel.escalatorProfile, engineering.stations.Angel)
})

test('facility records attach across TfL interchange naming variants', async () => {
  const network = {
    lines: [],
    stations: Object.fromEntries([
      'Bank', 'Monument', 'Edgware Road (Circle Line)', 'Paddington (H&C Line)',
      'Hammersmith (H&C Line)', 'Hammersmith (Dist&Picc Line)', 'Heathrow Terminals 2 & 3',
      'Nine Elms', 'Battersea Power Station',
    ].map((name, index) => [String(index), { name, pos: [0, index], levels: { 0: [10, 0, false] } }])),
  }
  const record = { ticketHalls: [{ name: 'Surveyed hall' }], barriers: [], stairs: [], escalators: [], lifts: [], entrances: [], rooms: [] }
  const facilities = { stations: {
    'Bank Monument': record,
    'Edgware Road': record,
    'Paddington Hammersmith & City': record,
    'Hammersmith': record,
    'Hammersmith (H & City)': record,
    'Heathrow Terminals 1,2,3': record,
  } }
  const result = await loadAppData(async (url) =>
    response(url === '/network.json' ? network : url === '/station-facilities.json' ? facilities : valid[url.slice(1, -5)]),
  )
  for (const station of Object.values(result.network.stations).slice(0, 7))
    assert.equal(station.facilities?.ticketHalls[0].name, 'Surveyed hall', station.name)
  for (const station of Object.values(result.network.stations).slice(7))
    assert.equal(station.facilitySurveyAvailable, false, station.name)
})

test('mapped indoor geometry attaches to matching stations and preserves source metadata', async () => {
  const network = {
    lines: [],
    stations: { westminster: { name: 'Westminster', pos: [0, 0], levels: { 0: [7, 0, false] } } },
  }
  const geometry = {
    models: { Westminster: { source: 'https://www.openstreetmap.org/relation/1561581', features: [{ kind: 'room', points: [[0, 0], [8, 0], [8, 4], [0, 0]] }] } },
  }
  const result = await loadAppData(async (url) =>
    response(url === '/network.json' ? network : url === '/station-geometry.json' ? geometry : valid[url.slice(1, -5)]),
  )
  assert.equal(result.network.stations.westminster.geometry.features[0].kind, 'room')
  assert.equal(result.network.stations.westminster.geometry.source, 'https://www.openstreetmap.org/relation/1561581')
})

test('barrier-only survey entries are modeled as gates rather than ticket halls', async () => {
  const network = {
    lines: [],
    stations: { example: { name: 'Example', pos: [0, 0], levels: { 0: [10, 0, false] } } },
  }
  const facilities = {
    stations: {
      Example: {
        ticketHalls: [{ name: 'North Hall', type: 'Ticket Office' }, { name: 'Oyster readers', type: 'Barriers only' }],
        barriers: [], stairs: [], escalators: [], lifts: [], entrances: [], rooms: [], amenities: [],
      },
    },
  }
  const result = await loadAppData(async (url) =>
    response(url === '/network.json' ? network : url === '/station-facilities.json' ? facilities : valid[url.slice(1, -5)]),
  )
  assert.equal(result.network.stations.example.facilities.ticketHalls.length, 1)
  assert.equal(result.network.stations.example.facilities.barriers[0].name, 'Oyster readers')
})

test('a ticket hall record named for ticket gates is rendered as a gate line', async () => {
  const facilities = {
    stations: { Example: {
      ticketHalls: [{ name: "Ticket Gate's for Bakerloo line", type: 'Ticket Office' }],
      barriers: [], stairs: [], escalators: [], lifts: [], entrances: [], rooms: [], amenities: [],
    } },
  }
  const network = { lines: [], stations: { example: { name: 'Example', pos: [0, 0], levels: { 0: [10, 0, false] } } } }
  const result = await loadAppData(async (url) =>
    response(url === '/network.json' ? network : url === '/station-facilities.json' ? facilities : valid[url.slice(1, -5)]),
  )
  assert.deepEqual(result.network.stations.example.facilities.ticketHalls, [])
  assert.equal(result.network.stations.example.facilities.barriers[0].name, "Ticket Gate's for Bakerloo line")
})

test('terrain surface data is optional and attached when available', async () => {
  const network = { lines: [], stations: { a: { name: 'A', pos: [0, 0], levels: { 0: [1, 0, false] } } } }
  const terrain = { minX: 0, minZ: 0, spacingM: 250, columns: 2, rows: 2, elevations: [1, 2, 3, 4] }
  const loaded = await loadAppData(async (url) => response(url === '/network.json' ? network : url === '/terrain.json' ? terrain : valid[url.slice(1, -5)]))
  assert.deepEqual(loaded.terrain, terrain)
  const absent = await loadAppData(async (url) => url === '/network.json' ? response(network) : response(null, false, 404))
  assert.equal(absent.terrain, null)
  assert.equal(absent.terrainUnavailable, true)
})

test('verified track switch records attach to the application data and fail soft when absent', async () => {
  const network = { lines: [], stations: { a: { name: 'A', pos: [0, 0], levels: { 0: [1, 0, false] } } } }
  const junctionData = { records: [{ id: 'switch-1', lineId: 'central', branches: [[0, 0], [1, 1], [2, 2]] }] }
  const loaded = await loadAppData(async (url) => response(url === '/network.json' ? network : url === '/track-junctions.json' ? junctionData : valid[url.slice(1, -5)]))
  assert.deepEqual(loaded.junctions, junctionData.records)
  const missing = await loadAppData(async (url) => url === '/network.json' ? response(network) : response(null, false, 404))
  assert.deepEqual(missing.junctions, [])
  assert.equal(missing.junctionsUnavailable, true)
})
