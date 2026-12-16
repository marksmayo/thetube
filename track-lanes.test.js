import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { directionalTrackOffsets, stationTrackSeparation } from './track-lanes.js'

test('directional track lanes are parallel, evenly spaced and centered on the mapped route', () => {
  for (const tangent of [new T.Vector3(1, 0, 0), new T.Vector3(0, 0, -1), new T.Vector3(4, 0, 7)]) {
    const [forward, reverse] = directionalTrackOffsets(tangent, 3.4)
    const horizontal = new T.Vector3(tangent.x, 0, tangent.z).normalize()
    assert.ok(Math.abs(forward.length() - 1.7) < 1e-8)
    assert.ok(Math.abs(reverse.length() - 1.7) < 1e-8)
    assert.ok(Math.abs(forward.dot(horizontal)) < 1e-8)
    assert.ok(forward.distanceTo(reverse.clone().negate()) < 1e-8)
    assert.ok(forward.clone().add(reverse).length() < 1e-8)
  }
})

test('a vertical or empty track tangent produces finite coincident lane offsets', () => {
  for (const tangent of [new T.Vector3(0, 1, 0), new T.Vector3()]) {
    const offsets = directionalTrackOffsets(tangent, 3.4)
    assert.ok(offsets.every((offset) => offset.toArray().every(Number.isFinite)))
    assert.ok(offsets.every((offset) => offset.length() === 0))
  }
})

test('Canary Wharf Jubilee tracks spread around the island platform and merge smoothly outside it', () => {
  assert.equal(stationTrackSeparation('Canary Wharf', 'Jubilee', 0), 10)
  assert.equal(stationTrackSeparation('Canary Wharf', 'Jubilee', 65), 10)
  assert.ok(Math.abs(stationTrackSeparation('Canary Wharf', 'Jubilee', 185) - 3.4) < 1e-9)
  assert.equal(stationTrackSeparation('Waterloo', 'Jubilee', 0), 3.4)
})
