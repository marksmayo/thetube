import test from 'node:test'
import assert from 'node:assert/strict'
import network from './public/network.json' with { type: 'json' }
import { auditNetworkData, networkConfidence, normalizeTrackSegment } from './network-data.js'

test('mapped route segments are snapped to station coordinates when source endpoints are close', () => {
  const result = normalizeTrackSegment([[1, 0], [5, 4], [11, 0]], [0, 0], [10, 0])
  assert.equal(result.estimated, false)
  assert.deepEqual(result.points, [[0, 0], [5, 4], [10, 0]])
})

test('misaligned or missing source geometry is marked for an approximate route', () => {
  assert.deepEqual(normalizeTrackSegment([[1000, 0], [2000, 0]], [0, 0], [10, 0]), {
    points: [],
    estimated: true,
  })
  assert.equal(normalizeTrackSegment([], [0, 0], [10, 0]).estimated, true)
})

test('network audit counts mapped links and marked depth estimates', () => {
  const report = auditNetworkData(network)
  assert.equal(report.segmentCount, network.lines.reduce((count, line) => count + line.segments.length, 0))
  assert.ok(report.estimatedSegments > 0)
  assert.ok(report.estimatedDepths > 0)
  assert.equal(report.invalidDepths, 0)
  assert.equal(report.missingStations, 0)
})

test('confidence overlay identifies estimated links and platform depths without marking mapped links', () => {
  const fixture = {
    stations: {
      a: { pos: [0, 0], levels: { 0: [12, -4, true] } },
      b: { pos: [10, 0], levels: { 0: [8, 0, false] } },
      c: { pos: [20, 0], levels: { 0: [14, -7, true] } },
    },
    lines: [{ segments: [
      ['a', 'b', [[0, 0], [5, 2], [10, 0]]],
      ['b', 'c', [[1000, 1000], [2000, 1000]]],
    ] }],
  }
  assert.deepEqual(networkConfidence(fixture), {
    estimatedSegments: [{ lineIndex: 0, from: 'b', to: 'c' }],
    estimatedDepths: [
      { stationId: 'a', lineIndex: 0 },
      { stationId: 'c', lineIndex: 0 },
    ],
  })
})
