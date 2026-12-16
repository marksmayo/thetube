import * as T from 'three'

export function platformDirection(tangents) {
  const usable = tangents.filter((tangent) => tangent?.lengthSq() > 1e-8).map((tangent) => tangent.clone().normalize())
  if (!usable.length) return new T.Vector3(1, 0, 0)
  let opposed = null
  let alignment = 1
  for (let i = 0; i < usable.length; i++) {
    for (let j = i + 1; j < usable.length; j++) {
      const dot = usable[i].dot(usable[j])
      if (dot < alignment) {
        alignment = dot
        opposed = [usable[i], usable[j]]
      }
    }
  }
  if (alignment < -0.5) return opposed[0].clone().sub(opposed[1]).normalize()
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

export function stationAccess(depth) {
  const rise = Math.max(0, depth - 1)
  const run = rise * Math.sqrt(3)
  const offset = 10.5
  return {
    start: new T.Vector3(0, 0, offset),
    end: new T.Vector3(run, rise, offset),
    midpoint: new T.Vector3(run / 2, rise / 2, offset),
    angle: Math.atan2(rise, run),
  }
}

export function mappedStationInterior(station) {
  const group = new T.Group()
  group.position.set(station.pos[0], 0, station.pos[1])
  const features = (station.geometry?.features ?? []).filter((feature) => {
    const points = feature.points ?? []
    if (!points.length) return false
    const center = points.reduce((sum, [x, z]) => [sum[0] + x / points.length, sum[1] + z / points.length], [0, 0])
    if (Math.hypot(...center) > 130) return false
    if (feature.kind !== 'corridor' && feature.kind !== 'stairs') return true
    const length = points.slice(1).reduce((sum, point, index) => sum + Math.hypot(point[0] - points[index][0], point[1] - points[index][1]), 0)
    return Math.hypot(...center) < 90 && length < 65
  })
  const counts = { room: 0, corridor: 0, stairs: 0, lift: 0, gates: 0, entrance: 0 }
  const levels = features.flatMap((feature) => String(feature.level ?? '0').split(';').map(Number).filter(Number.isFinite))
  const floorSpan = Math.max(1, ...levels.map(Math.abs))
  const ground = Object.values(station.levels ?? {}).map(([depth, height]) => depth + height).sort((a, b) => a - b)
  const streetHeight = ground.length ? ground[Math.floor(ground.length / 2)] : 0
  const lowestPlatform = Math.min(streetHeight, ...Object.values(station.levels ?? {}).map(([, height]) => height))
  const floorHeight = Math.max(2.5, (streetHeight - lowestPlatform) / floorSpan)
  const yAt = (level) => {
    const values = String(level ?? '0').split(';').map(Number).filter(Number.isFinite)
    return streetHeight + (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0) * floorHeight
  }
  const materials = {
    room: new T.MeshStandardMaterial({ color: 0x405975, roughness: 0.78, side: T.DoubleSide }),
    corridor: new T.MeshStandardMaterial({ color: 0x39839a, roughness: 0.6 }),
    stairs: new T.MeshStandardMaterial({ color: 0xd3e0ee, roughness: 0.6 }),
    lift: new T.MeshStandardMaterial({ color: 0x62d7ce, transparent: true, opacity: 0.75, roughness: 0.25 }),
    gates: new T.MeshStandardMaterial({ color: 0xf0b83f, metalness: 0.35, roughness: 0.4 }),
    entrance: new T.MeshStandardMaterial({ color: 0x6ef0c3, emissive: 0x15583e, roughness: 0.38 }),
  }
  const addBox = (kind, x, y, z, width, height, depth, angle = 0) => {
    const mesh = new T.Mesh(new T.BoxGeometry(width, height, depth), materials[kind])
    mesh.position.set(x, y, z)
    mesh.rotation.y = angle
    group.add(mesh)
  }
  for (const feature of features) {
    const { kind, points = [] } = feature
    if (!(kind in counts) || !points.length) continue
    counts[kind]++
    const floor = yAt(feature.level)
    if (kind === 'room' && points.length >= 4) {
      const shape = new T.Shape()
      shape.moveTo(points[0][0], points[0][1])
      for (const [x, z] of points.slice(1)) shape.lineTo(x, z)
      if (points[0][0] !== points.at(-1)[0] || points[0][1] !== points.at(-1)[1])
        shape.lineTo(points[0][0], points[0][1])
      const mesh = new T.Mesh(new T.ShapeGeometry(shape), materials.room)
      mesh.rotation.x = Math.PI / 2
      mesh.position.y = floor
      group.add(mesh)
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i], b = points[i + 1]
        const dx = b[0] - a[0], dz = b[1] - a[1]
        const length = Math.hypot(dx, dz)
        if (length < 0.1) continue
        addBox('room', (a[0] + b[0]) / 2, floor + 1.35, (a[1] + b[1]) / 2, length, 2.7, 0.16, Math.atan2(dx, dz))
      }
    } else if (kind === 'corridor' && points.length > 1) {
      const vertices = []
      const indices = []
      for (let i = 0; i < points.length - 1; i++) {
        const [ax, az] = points[i], [bx, bz] = points[i + 1]
        const dx = bx - ax, dz = bz - az
        const length = Math.hypot(dx, dz)
        if (length < 0.1) continue
        const nx = (-dz / length) * 1.2, nz = (dx / length) * 1.2
        const base = vertices.length / 3
        vertices.push(ax + nx, floor + 0.12, az + nz, ax - nx, floor + 0.12, az - nz,
          bx + nx, floor + 0.12, bz + nz, bx - nx, floor + 0.12, bz - nz)
        indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3)
      }
      const geometry = new T.BufferGeometry()
      geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
      geometry.setIndex(indices)
      geometry.computeVertexNormals()
      group.add(new T.Mesh(geometry, materials.corridor))
    } else if (kind === 'stairs' && points.length > 1) {
      const a = points[0], b = points.at(-1)
      const dx = b[0] - a[0], dz = b[1] - a[1]
      const length = Math.hypot(dx, dz)
      const start = yAt(String(feature.level ?? '0').split(';')[0])
      const end = yAt(String(feature.level ?? '0').split(';').at(-1))
      const steps = Math.min(48, Math.max(3, Number(feature.steps) || Math.ceil(length / 0.45)))
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps
        addBox('stairs', a[0] + dx * t, start + (end - start) * t, a[1] + dz * t, 1.5, 0.18, Math.max(0.25, length / steps), Math.atan2(dx, dz))
      }
    } else if (kind === 'lift') {
      const [x, z] = points[0]
      addBox(kind, x, (streetHeight + floor) / 2, z, 1.6, Math.max(2.2, streetHeight - floor), 1.6)
    } else if (kind === 'entrance') {
      const [x, z] = points[0]
      addBox(kind, x, streetHeight + 1, z, 1.3, 2, 1.3)
    } else if (kind === 'gates') {
      for (let i = 0; i < points.length; i++) {
        const [x, z] = points[i]
        addBox(kind, x, floor + 0.55, z, 0.18, 1.1, 0.18)
      }
    }
  }
  group.userData.featureCounts = counts
  group.userData.source = station.geometry?.source
  group.userData.mapped = true
  return group
}

export function stationDetail(station, lines) {
  const active = lines.filter((line) => line.visible && station.anchors[line.index ?? 0])
  const baseKey = Object.keys(station.anchors).sort(
    (a, b) => station.levels[b][0] - station.levels[a][0],
  )[0]
  const baseAnchor = station.anchors[baseKey]
  const platform = new T.Group()
  const concourse = new T.Group()
  const depth = Math.max(...active.map((line) => station.levels[line.index ?? 0][0]))
  const access = stationAccess(depth)
  concourse.position.copy(access.end).add(new T.Vector3(0, -1, 0))
  const hall = new T.Mesh(
    new T.BoxGeometry(22, 0.7, 16),
    new T.MeshStandardMaterial({ color: 0x8192aa, roughness: 0.72 }),
  )
  hall.position.copy(concourse.position)
  concourse.add(hall)
  const roof = new T.Mesh(
    new T.BoxGeometry(20, 0.55, 15),
    new T.MeshStandardMaterial({ color: 0x176bae, roughness: 0.64 }),
  )
  roof.position.copy(access.end).add(new T.Vector3(0, 4, 0))
  platform.add(roof)
  for (const dx of [-9, 9])
    for (const dz of [-6.5, 6.5]) {
      const column = new T.Mesh(
        new T.BoxGeometry(0.5, 4, 0.5),
        new T.MeshStandardMaterial({ color: 0x18273c }),
      )
      column.position.copy(access.end).add(new T.Vector3(dx, 1.5, dz))
      platform.add(column)
    }
  platform.add(concourse)
  const escalatorCount = depth > 3 ? 1 : 0
  let stairCount = 0
  if (escalatorCount) {
    const run = access.start.distanceTo(access.end)
    const escalator = new T.Mesh(
      new T.BoxGeometry(run, 0.8, 2.6),
      new T.MeshStandardMaterial({ color: 0x72849a }),
    )
    escalator.position.copy(access.midpoint)
    escalator.rotation.z = access.angle
    platform.add(escalator)
    const steps = Math.ceil(access.end.y / 0.3)
    stairCount = steps
    for (let index = 0; index < steps; index++) {
      const t = (index + 0.5) / steps
      const tread = new T.Mesh(
        new T.BoxGeometry(run / steps + 0.12, 0.22, 2.8),
        new T.MeshStandardMaterial({ color: 0x9eacbd, roughness: 0.72 }),
      )
      tread.position.set(run * (t - 0.5), access.end.y * t, access.start.z + 3.5)
      platform.add(tread)
    }
    for (const side of [-1, 1]) {
      const rail = new T.Mesh(
        new T.BoxGeometry(run * 1.02, 0.18, 0.18),
        new T.MeshStandardMaterial({ color: 0x536780, metalness: 0.45, roughness: 0.4 }),
      )
      rail.position.copy(access.midpoint).add(new T.Vector3(0, 2.2, side * 2))
      rail.rotation.z = access.angle
      platform.add(rail)
    }
  }
  platform.userData.platformCount = active.length
  platform.userData.escalatorCount = escalatorCount
  platform.userData.stairCount = stairCount
  platform.userData.concourse = concourse
  platform.userData.accessPath = access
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

  group.updateMatrixWorld(true)
  if (maxDepth > 3)
    labels.push({
      text: 'Street level',
      pos: deep.localToWorld(stationAccess(maxDepth).end.clone().add(new T.Vector3(0, 8, 0))),
    })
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
  if (station.geometry?.features?.length) group.add(mappedStationInterior(station))
  else {
    const detail = stationDetail(station, lines)
    const firstLine = lines[levels[0]]
    if (firstLine) {
      detail.position.copy(station.anchors[levels[0]])
      group.add(detail)
    }
  }
  return group
}
