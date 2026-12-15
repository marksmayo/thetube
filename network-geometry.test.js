import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import network from './public/network.json' with { type: 'json' }
import { platformDirection } from './station.js'

test('platform orientation remains finite across network track approaches', () => {
  let checked = 0
  for (const [id, station] of Object.entries(network.stations)) {
    for (const lineIndex of Object.keys(station.levels).map(Number)) {
      const tangents = []
      for (const [from, to, points] of network.lines[lineIndex].segments) {
        if (points.length < 2) continue
        if (from === id) tangents.push(new T.Vector3(points[1][0] - points[0][0], 0, points[1][1] - points[0][1]))
        if (to === id) tangents.push(new T.Vector3(points.at(-2)[0] - points.at(-1)[0], 0, points.at(-2)[1] - points.at(-1)[1]))
      }
      if (!tangents.length) continue
      const direction = platformDirection(tangents)
      assert.ok(Number.isFinite(direction.x) && Number.isFinite(direction.z), station.name)
      assert.ok(Math.abs(direction.length() - 1) < 1e-8, station.name)
      checked++
    }
  }
  assert.ok(checked > 370, `only checked ${checked} line platforms`)
})
