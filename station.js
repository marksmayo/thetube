import * as T from 'three'

export function platformDirection(tangents) {
  const usable = tangents.filter((tangent) => tangent?.lengthSq() > 1e-8).map((tangent) => tangent.clone().normalize())
  if (!usable.length) return new T.Vector3(1, 0, 0)
  const axis = usable[0].clone()
  for (const tangent of usable.slice(1)) axis.addScaledVector(tangent, tangent.dot(usable[0]) < 0 ? -1 : 1)
  return axis.normalize()
}

export function platformGroups(station, lines) {
  const groups = []
  for (const line of lines) {
    const index = line.index ?? 0
    const anchor = station.anchors[index]
    if (!line.visible || !anchor) continue
    const depth = station.levels[index][0]
    let group = groups.find((item) => item.anchor.distanceTo(anchor) < 10 && Math.abs(item.depth - depth) < 2)
    if (!group) {
      group = { anchor, depth, lines: [] }
      groups.push(group)
    }
    group.lines.push(line)
  }
  return groups
}

export function stationDetail(station, lines) {
  const active = lines.filter((line) => line.visible && station.anchors[line.index ?? 0])
  const baseKey = Object.keys(station.anchors).sort(
    (a, b) => station.levels[b][0] - station.levels[a][0],
  )[0]
  const baseAnchor = station.anchors[baseKey]
  const platform = new T.Group()
  const concourse = new T.Group()
  concourse.position.set(0, station.levels[baseKey][0] - 1, 0)
  platform.add(concourse)
  const escalatorCount = active.some((line) => station.levels[line.index ?? 0][0] > 3) ? 1 : 0
  for (let index = 0; index < escalatorCount; index++) {
    const depth = Math.max(...active.map((line) => station.levels[line.index ?? 0][0]))
    const run = Math.max(8, depth * 0.7)
    const escalator = new T.Mesh(
      new T.BoxGeometry(run, 0.8, 2.6),
      new T.MeshStandardMaterial({ color: 0x72849a }),
    )
    escalator.position.set(-run / 2, -depth / 2, 0)
    escalator.rotation.z = Math.atan2(depth, run)
    platform.add(escalator)
  }
  platform.userData.platformCount = active.length
  platform.userData.escalatorCount = escalatorCount
  platform.userData.concourse = concourse
  return platform
}

// All local dimensions in metres. Station layouts are explanatory cutaways.
export function cutaway(station, lines) {
  const group = new T.Group()
  const labels = (group.userData.labels = [])
  const concrete = '#8192aa',
    tile = '#c8d3df',
    steel = '#627895',
    navy = '#18273c'
  const blocks = []
  function box(parent, x, y, z, w, h, d, color, angle = 0) {
    const item = new T.Object3D()
    item.position.set(x, y, z)
    item.rotation.z = angle
    item.scale.set(w, h, d)
    parent.add(item)
    blocks.push({ item, color })
  }
  let maxDepth = -Infinity
  let deep
  const platforms = platformGroups(station, lines).sort((a, b) => b.depth - a.depth)
  const levels = platforms.map((platform) => String(platform.lines[0].index ?? 0))
  for (const platform of platforms) {
    const { anchor, depth } = platform
    const line = platform.lines[0]
    const local = new T.Group()
    local.position.copy(anchor)
    const edges = [...line.graph.get(station.id).values()]
    const direction = platformDirection(edges.map((edge) => edge.sample(0).tangent))
    local.rotation.y = Math.atan2(-direction.z, direction.x)
    if (Math.cos(local.rotation.y) < 0) local.rotation.y += Math.PI
    group.add(local)
    if (!labels.length) {
      group.userData.angle = local.rotation.y - 0.52
      group.userData.target = anchor
    }
    const label = {
      text: platform.lines.map((item) => item.name).join(' / ') + ' · ' + Math.abs(depth) + ' m ' + (depth < 0 ? 'above' : 'deep'),
      pos: local.localToWorld(new T.Vector3(-37, 10, -4)),
    }
    labels.push(label)
    if (depth > maxDepth) {
      maxDepth = depth
      deep = local
    }
    for (const side of [-1, 1]) {
      const z = side * 2.5
      box(local, 0, -0.38, z, 134, 0.55, 4.9, navy)
      for (let x = -66; x < 67; x += 1.25) box(local, x, -0.07, z, 0.28, 0.13, 2.3, steel)
      for (const offset of [-0.72, 0.72]) box(local, 0, 0.04, z + offset, 134, 0.15, 0.14, concrete)
      const edge = side * 4.05
      box(local, 0, 0.25, side * 6.55, 132, 1.4, 5, concrete)
      box(local, 0, 1, side * 6.55, 132, 0.16, 5, tile)
      box(local, 0, 1.1, edge + side * 0.65, 132, 0.06, 0.24, '#ffca25')
      if (side < 0) {
        box(local, 0, 2.6, side * 9, 132, 5, 0.25, '#3a516b')
        box(local, 0, 3.6, side * 8.83, 132, 0.65, 0.18, line.color)
        box(local, 0, 5.2, side * 8, 132, 0.25, 2.3, steel)
        box(local, 0, 5, side * 7, 132, 0.08, 0.2, '#efffff')
      } else box(local, 0, 0.6, 9, 132, 0.55, 0.15, line.color)
      for (let x = -60; x <= 60; x += 12) {
        if (side > 0) continue
        box(local, x, 3, side * 7, 0.34, 4.1, 0.34, navy)
        box(local, x, 2, side * 7, 0.36, 0.6, 0.36, line.color)
        box(local, x + 2, 1.6, side * 7.8, 3, 0.24, 0.74, navy)
        box(local, x + 2, 1.34, side * 7.8, 2, 0.5, 0.4, steel)
        box(local, x + 5, 3, side * 8.68, 3.6, 1.3, 0.12, tile)
        box(local, x + 5, 3, side * 8.56, 2.9, 0.35, 0.15, '#15386b')
      }
    }
  }

  if (maxDepth > 3) {
    const rise = maxDepth - 1
    const run = rise * Math.sqrt(3)
    const z = 16
    const steps = Math.ceil(rise / 0.22)
    box(deep, -run / 2 - 3, 0.8, 13, 7, 0.48, 12, concrete)
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps
      box(deep, run * (t - 0.5), 0.83 + rise * t, z, run / steps, 0.24, 3.2, steel)
      box(deep, run * (t - 0.5) - (run / steps) * 0.46, 0.96 + rise * t, z, 0.05, 0.025, 3.2, '#ffcf57')
    }
    for (const side of [-1, 1]) {
      box(deep, 0, 1 + rise / 2, z + side * 1.9, run * 1.05, 0.16, 0.16, steel, Math.PI / 6)
      box(deep, 0, 1.95 + rise / 2, z + side * 1.9, run * 1.05, 0.12, 0.12, navy, Math.PI / 6)
    }
    const x = run / 2 + 7
    box(deep, x, maxDepth - 0.36, z, 14, 0.66, 12, concrete)
    for (const dx of [-6.5, 6.5])
      for (const dz of [-5.5, 5.5]) box(deep, x + dx, maxDepth + 2, z + dz, 0.45, 4, 0.45, navy)
    box(deep, x, maxDepth + 4, z, 15, 0.5, 13, tile)
    box(deep, x, maxDepth + 3.7, z, 15, 0.5, 13, '#176bae')
    for (let j = -3; j <= 3; j += 1.5) box(deep, x + 2, maxDepth + 0.56, z + j, 0.86, 1.1, 0.38, steel)
    labels.push({ text: 'Street level', pos: deep.localToWorld(new T.Vector3(x, maxDepth + 7, z)) })
  }
  group.updateMatrixWorld(true)
  group.userData.platformGroups = platforms.map(({ depth, lines: members }) => ({
    depth,
    lines: members.map((line) => line.name),
  }))
  const mesh = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.MeshStandardMaterial({ roughness: 0.69 }),
    blocks.length,
  )
  blocks.forEach(({ item, color }, i) => {
    mesh.setMatrixAt(i, item.matrixWorld)
    mesh.setColorAt(i, new T.Color(color))
  })
  group.clear()
  group.add(mesh)
  const detail = stationDetail(station, lines)
  const firstLine = lines[levels[0]]
  if (firstLine) {
    detail.position.copy(station.anchors[levels[0]])
    group.add(detail)
  }
  return group
}
