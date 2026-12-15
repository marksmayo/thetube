import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { position } from './services.js'
import { platformDirection } from './station.js'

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
