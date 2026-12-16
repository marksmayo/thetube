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
