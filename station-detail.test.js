import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { mappedStationInterior, stationDetail } from './station.js'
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

test('mapped station interior renders sourced room, passage, stairs, lift, gate and entrance geometry', () => {
  const station = {
    name: 'Example',
    pos: [100, 200],
    levels: { 0: [20, 0, false] },
    geometry: {
      features: [
        { kind: 'room', name: 'Ticket Hall', level: '-1', points: [[-4, -3], [4, -3], [4, 3], [-4, 3], [-4, -3]] },
        { kind: 'corridor', level: '-1', points: [[-4, 0], [0, 0], [4, 0]] },
        { kind: 'stairs', level: '-1;0', steps: '12', points: [[0, 0], [0, 8]] },
        { kind: 'lift', level: '-1', points: [[2, 2]] },
        { kind: 'gates', level: '-1', points: [[-2, 0], [2, 0]] },
        { kind: 'entrance', level: '0', points: [[0, 8]] },
      ],
    },
  }
  const model = mappedStationInterior(station)
  assert.deepEqual(model.userData.featureCounts, { room: 1, corridor: 0, stairs: 0, lift: 0, gates: 0, entrance: 0 })
  assert.deepEqual(model.userData.sourceFeatureCounts, { room: 1, corridor: 1, stairs: 1, lift: 1, gates: 1, entrance: 1 })
  assert.ok(model.children.length >= 5)
})

test('cutaway represents every surveyed hall, gate line, stairway, escalator, lift and entrance', () => {
  const station = {
    id: 'hub',
    name: 'Hub',
    anchors: { 0: new T.Vector3() },
    levels: { 0: [24, 0, false] },
    facilities: {
      ticketHalls: [{ name: 'North Hall' }, { name: 'South Hall' }],
      barriers: [{ name: 'Main gate line' }],
      stairs: [{ name: 'Stairs A', steps: 18 }, { name: 'Stairs B', steps: 24 }],
      escalators: [{ name: 'Escalator A' }, { name: 'Escalator B' }, { name: 'Escalator C' }],
      lifts: [{ name: 'Lift 1', internalWidthM: 1.4, depthM: 2.1 }],
      entrances: [{ name: 'North entrance' }, { name: 'South entrance' }],
    },
  }
  const lines = [{
    index: 0,
    name: 'Victoria',
    color: '#159bdb',
    visible: true,
    graph: new Map([['hub', new Map([['next', { sample: () => ({ tangent: new T.Vector3(1, 0, 0) }) }]])]]),
  }]
  const model = stationDetail(station, lines)
  assert.deepEqual(model.userData.facilityCounts, {
    ticketHalls: 2, barriers: 1, stairs: 2, escalators: 3, lifts: 1, entrances: 2,
  })
  assert.equal(model.userData.facilityObjects.length, 11)
})
