import * as T from 'three'

export function sampleTerrain(terrain, x, z) {
  const col = Math.max(0, Math.min(terrain.columns - 1, (x - terrain.minX) / terrain.spacingM))
  const row = Math.max(0, Math.min(terrain.rows - 1, (z - terrain.minZ) / terrain.spacingM))
  const x0 = Math.floor(col), z0 = Math.floor(row)
  const x1 = Math.min(x0 + 1, terrain.columns - 1), z1 = Math.min(z0 + 1, terrain.rows - 1)
  const tx = col - x0, tz = row - z0
  const at = (cx, cz) => terrain.elevations[cz * terrain.columns + cx]
  return (at(x0,z0)*(1-tx)+at(x1,z0)*tx)*(1-tz)+(at(x0,z1)*(1-tx)+at(x1,z1)*tx)*tz
}

export function terrainGeometry(terrain) {
  const geometry = new T.BufferGeometry()
  const positions = [], uvs = [], indices = []
  for (let row = 0; row < terrain.rows; row++) for (let col = 0; col < terrain.columns; col++) {
    const x = terrain.minX + col * terrain.spacingM
    const z = terrain.minZ + row * terrain.spacingM
    positions.push(x, terrain.elevations[row * terrain.columns + col], z)
    uvs.push((x + 10240) / 20480, 1 - (z + 10240) / 20480)
    if (col < terrain.columns - 1 && row < terrain.rows - 1) {
      const a = row * terrain.columns + col, b = a + 1, c = a + terrain.columns, d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  return geometry
}
