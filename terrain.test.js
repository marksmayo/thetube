import test from 'node:test'
import assert from 'node:assert/strict'
import { sampleTerrain, terrainGeometry } from './terrain.js'

const terrain = { minX: 0, minZ: 0, spacingM: 10, columns: 2, rows: 2, elevations: [0, 10, 20, 30] }

test('surface elevation interpolates across the terrain grid and clamps at its edge', () => {
  assert.equal(sampleTerrain(terrain, 5, 5), 15)
  assert.equal(sampleTerrain(terrain, 100, 0), 10)
})

test('terrain geometry places sampled elevations on a triangulated geographic grid', () => {
  const geometry = terrainGeometry(terrain)
  assert.deepEqual(Array.from(geometry.attributes.position.array), [0,0,0, 10,10,0, 0,20,10, 10,30,10])
  assert.deepEqual(Array.from(geometry.index.array), [0,2,1,1,2,3])
})
