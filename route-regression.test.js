import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { position } from './services.js'
import { directionalPlatformOffsets, platformDirection, platformGroups, stationAccess } from './station.js'

test('zero-length timetable legs are ignored instead of producing an unsampleable train route', () => {
  const line = { route: () => ({ distance: 0, sample: () => undefined }) }
  const trip = { line: 0, start: 0, end: 60, calls: [['same', 0, 0], ['same', 60, 60]] }
  assert.equal(position(trip, 20, line), undefined)
})

test('platform direction follows the shared heading of curved track approaches', () => {
  const tangent = (angle) => new T.Vector3(Math.cos(angle), 0, -Math.sin(angle))
  const direction = platformDirection([tangent(0.35), tangent(0.42)])
  assert.ok(direction.angleTo(tangent(0.385)) < 1e-8)
})

test('a branch does not pull the platform axis away from its through tracks', () => {
  const through = new T.Vector3(0.5, 0, -Math.sqrt(0.75))
  const branch = new T.Vector3(0.8, 0, 0.6)
  const axis = platformDirection([through, through.clone().negate(), branch])
  assert.ok(Math.abs(axis.dot(through)) > 0.999)
})

test('station platform track centers match the network directional track separation', () => {
  const offsets = directionalPlatformOffsets()
  assert.deepEqual(offsets, [-1.7, 1.7])
})

test('complex interchange platforms group shared tracks but preserve distinct levels', () => {
  const station = {
    anchors: {
      0: new T.Vector3(0, 0, 0),
      1: new T.Vector3(3, 0, 2),
      2: new T.Vector3(-2, 0, 1),
      3: new T.Vector3(0, -22, 0),
    },
    levels: { 0: [7, 0], 1: [7.5, 0], 2: [8, 0], 3: [28, -21] },
  }
  const lines = ['Circle', 'District', 'H&C', 'Jubilee'].map((name, index) => ({
    name,
    index,
    visible: true,
  }))
  const groups = platformGroups(station, lines)
  assert.deepEqual(groups.map(({ lines: members }) => members.map((line) => line.name)), [
    ['Circle', 'District', 'H&C'],
    ['Jubilee'],
  ])
})

test('illustrative escalator runs upward from platform level into the concourse', () => {
  const access = stationAccess(28)
  assert.equal(access.start.y, 0)
  assert.equal(access.end.y, 27)
  assert.ok(access.start.z > 0)
  assert.equal(access.start.z, access.end.z)
  assert.ok(access.end.x > 0)
  assert.ok(access.midpoint.distanceTo(access.start) > 0)
  assert.equal(access.angle, Math.atan2(27, 27 * Math.sqrt(3)))
})
