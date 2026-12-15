import test from 'node:test'
import assert from 'node:assert/strict'
import network from './public/network.json' with { type: 'json' }
import { auditNetworkData, normalizeTrackSegment } from './network-data.js'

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
