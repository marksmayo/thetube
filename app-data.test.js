import test from 'node:test'
import assert from 'node:assert/strict'
import { loadAppData } from './app-data.js'

const valid = {
  network: { lines: [], stations: {} },
  timetable: { patterns: [], services: {} },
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

test('required data failures identify the missing asset', async () => {
  await assert.rejects(
    loadAppData(async (url) => url === '/network.json' ? response(null, false, 503) : response(valid.timetable)),
    /network data is unavailable \(503\)/,
  )
})

test('invalid required data is rejected before scene startup', async () => {
  await assert.rejects(loadAppData(async () => response({})), /invalid format/)
})
