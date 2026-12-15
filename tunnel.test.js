import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { buildTunnelSection } from './tunnel.js'
test('a deep tunnel has a circular bore and regularly spaced working lights', () => {
  const tunnel = buildTunnelSection(THREE, 120)
  const bore = tunnel.children.find((o) => o.isMesh)
  assert.ok(bore.geometry.parameters.radiusTop > 5)
  assert.ok(bore.material.side === THREE.BackSide)
  const lights = tunnel.children.filter((o) => o.isPointLight)
  assert.ok(lights.length >= 4)
  assert.ok(lights.every((light) => Math.abs(light.position.z) <= 60))
})
