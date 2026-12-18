import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { junctionsForSegment } from './junctions.js'

const network = JSON.parse(readFileSync(new URL('./public/network.json', import.meta.url), 'utf8'))
const junctionData = JSON.parse(readFileSync(new URL('./public/track-junctions.json', import.meta.url), 'utf8'))

test('switch records attach only to their mapped route segment in travel order', () => {
  const records = [
    { id: 'later', lineId: 'jubilee', from: 'a', to: 'b', progress: 0.8 },
    { id: 'other-line', lineId: 'district', from: 'a', to: 'b', progress: 0.2 },
    { id: 'other-segment', lineId: 'jubilee', from: 'b', to: 'c', progress: 0.3 },
    { id: 'earlier', lineId: 'jubilee', from: 'a', to: 'b', progress: 0.2 },
  ]
  assert.deepEqual(junctionsForSegment(records, 'jubilee', 'a', 'b').map((item) => item.id), ['earlier', 'later'])
})

test('published switch records are line matched, close to mapped tracks and have three branches', () => {
  assert.ok(junctionData.records.length > 0)
  for (const record of junctionData.records) {
    assert.equal(network.lines[record.lineIndex].id, record.lineId, record.id)
    assert.ok(network.lines[record.lineIndex].segments.some(([from, to]) => from === record.from && to === record.to), record.id)
    assert.ok(record.progress >= 0 && record.progress <= 1, record.id)
    assert.ok(record.distanceM <= junctionData.snapToleranceM, record.id)
    assert.ok(record.branches.length >= 3, record.id)
    assert.match(record.source, /^https:\/\/www\.openstreetmap\.org\/node\//)
  }
})
