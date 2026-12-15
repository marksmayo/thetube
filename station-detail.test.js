import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { stationDetail } from './station.js'
test('station model includes a distinct platform hall, concourse and access escalator', () => {
  const station = {
    id: 'central',
    name: 'Central',
    anchors: { 0: new T.Vector3() },
    levels: { 0: [24, 0, false] },
  }
  const line = {
    name: 'Victoria',
    color: '#159bdb',
    visible: true,
    graph: new Map([
      ['central', new Map([['next', { sample: () => ({ center: new T.Vector3(1, 0, 0) }) }]])],
    ]),
  }
  const result = stationDetail(station, [line])
  assert.ok(result.userData.platformCount > 0)
  assert.ok(result.userData.escalatorCount > 0)
  assert.ok(result.userData.stairCount > 0)
  assert.ok(result.userData.concourse)
  assert.ok(result.userData.concourse.children.length > 0)
})
