import test from 'node:test'
import assert from 'node:assert/strict'
import { stationCameraDistance } from './camera-framing.js'

test('station view fits the cutaway and is closer than the old fixed wide shot', () => {
  const distance = stationCameraDistance(16 / 9, [132, 40, 48])
  assert.ok(distance >= 145)
  assert.ok(distance < 190)
})

test('station view allows more distance on narrow screens to keep the model in frame', () => {
  const landscape = stationCameraDistance(16 / 9, [132, 40, 48])
  const portrait = stationCameraDistance(0.55, [132, 40, 48])
  assert.ok(portrait > landscape)
  assert.ok(Number.isFinite(portrait))
})
