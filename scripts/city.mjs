// Optional rebuild dependencies: npm install --no-save @mapbox/vector-tile pbf
import { writeFileSync } from 'node:fs'
import { VectorTile } from '@mapbox/vector-tile'
import * as pbf from 'pbf'

const city = { water: [], park: [], major: [], street: [], rail: [] }
const { tiles } = await (await fetch('https://tiles.openfreemap.org/planet')).json()
for (let x = 2044; x <= 2049; x++)
  for (let y = 1360; y <= 1363; y++) {
    const url = tiles[0].replace('{z}', 12).replace('{x}', x).replace('{y}', y)
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Tile ${x},${y} failed with status ${response.status}`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    const tile = new VectorTile(new (pbf.PbfReader ?? pbf.default)(bytes))
    for (const name of ['transportation', 'water', 'park', 'landcover']) {
      const layer = tile.layers[name]
      if (!layer) continue
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i)
        const kind = feature.properties.class
        let target
        if (name === 'transportation') {
          if (
            ['path', 'track', 'service', 'aerialway', 'ferry', 'transit'].includes(kind) ||
            feature.type !== 2
          )
            continue
          target = kind === 'rail' ? 'rail' : ['minor', 'tertiary'].includes(kind) ? 'street' : 'major'
        } else {
          if (feature.type !== 3 || (name === 'landcover' && !['wood', 'grass'].includes(kind))) continue
          target = name === 'water' ? 'water' : 'park'
        }
        for (const path of feature.loadGeometry()) {
          city[target].push(
            path.flatMap((p) => {
              const lon = ((x + p.x / feature.extent) * 360) / 4096 - 180
              const lat =
                (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + p.y / feature.extent)) / 4096))) * 180) /
                Math.PI
              return [Math.round((lon + 0.125) * 69428), Math.round((51.51 - lat) * 111260)]
            }),
          )
        }
      }
    }
  }
console.log(Object.entries(city).map(([key, paths]) => [key, paths.length]))
writeFileSync('public/city.json', JSON.stringify(city))
