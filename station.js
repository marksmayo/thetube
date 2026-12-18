import * as T from 'three'
import { directionalTrackOffsets } from './track-lanes.js'

export function directionalPlatformOffsets(separationM = 3.4) {
  const offsets = directionalTrackOffsets(new T.Vector3(1, 0, 0), separationM)
  return [offsets[1].z, offsets[0].z]
}

export function platformLayout(separationM = 3.4, clearance = 0.75, platformWidth = 5, trackWidth = 2.7, island = false) {
  const trackCenters = directionalPlatformOffsets(separationM)
  const platformCenters = island ? [0] : trackCenters.map((center, index) => {
    const side = index === 0 ? -1 : 1
    return center + side * (trackWidth / 2 + clearance + platformWidth / 2)
  })
  return { trackCenters, platformCenters, clearance, platformWidth, trackWidth, island }
}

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

export function platformNumberRecords(station, lines) {
  if (station.platforms?.length) {
    const records = new Map()
    for (const source of station.platforms) {
      if (!source.number || !source.direction) continue
      const line = lines.find((item) => item.id === source.lineId)
      if (!line) continue
      const lineIndex = line.index ?? 0
      const record = { lineIndex, direction: source.direction, number: String(source.number) }
      records.set([lineIndex, record.direction, record.number].join(':'), record)
    }
    return [...records.values()].sort((a, b) => a.lineIndex - b.lineIndex || a.direction.localeCompare(b.direction) || a.number.localeCompare(b.number, undefined, { numeric: true }))
  }
  const pattern = /^(.*?)\s+(Northbound|Southbound|Eastbound|Westbound)\s+\(Platform\s+(\d+)\)$/i
  const records = new Map()
  const sources = [...(station.facilities?.rooms ?? []), ...(station.facilities?.amenities ?? [])]
  for (const source of sources) {
    const match = pattern.exec(source.name ?? source.location ?? '')
    if (!match) continue
    const prefix = match[1].toLowerCase().replace(/[^a-z0-9]/g, '')
    const direction = match[2][0].toUpperCase() + match[2].slice(1).toLowerCase()
    const number = match[3]
    for (const line of lines) {
      const lineName = (line.name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
      if (!lineName || !prefix.includes(lineName)) continue
      const lineIndex = line.index ?? 0
      records.set([lineIndex, direction, number].join(':'), { lineIndex, direction, number })
    }
  }
  return [...records.values()].sort((a, b) => a.lineIndex - b.lineIndex || a.direction.localeCompare(b.direction) || Number(a.number) - Number(b.number))
}

export function stationAccess(depth, profile = null) {
  const rise = Math.max(0, Number(profile?.escalatorVerticalRiseM) || depth - 1)
  const measuredLength = Number(profile?.escalatorLengthM)
  const run = measuredLength > rise
    ? Math.sqrt(measuredLength ** 2 - rise ** 2)
    : rise * Math.sqrt(3)
  const offset = 10.5
  return {
    start: new T.Vector3(0, 0, offset),
    end: new T.Vector3(run, rise, offset),
    midpoint: new T.Vector3(run / 2, rise / 2, offset),
    angle: Math.atan2(rise, run),
  }
}

export function passengerWalkwayRoutes(station, lines, access, frameAngle, baseAnchor) {
  return lines.filter((line) => line.visible && station.anchors[line.index ?? 0]).map((line) => {
    const index = line.index ?? 0
    const anchor = station.anchors[index]
    const delta = anchor.y - baseAnchor.y
    const approaches = [...(line.graph.get(station.id)?.values() ?? [])]
    const direction = platformDirection(approaches.map((edge) => edge.sample(0).tangent))
    let angle = Math.atan2(-direction.z, direction.x)
    if (Math.cos(angle) < 0) angle += Math.PI
    const stationOffset = anchor.clone().sub(baseAnchor)
      .applyAxisAngle(new T.Vector3(0, 1, 0), -frameAngle)
    const start = new T.Vector3(stationOffset.x, delta, stationOffset.z)
      .add(new T.Vector3(0, 0, 5.7).applyAxisAngle(new T.Vector3(0, 1, 0), angle - frameAngle))
    const halls = (station.facilities?.ticketHalls ?? []).filter((item) => item.name && item.name !== 'None')
    const hallCount = Math.max(1, halls.length)
    const columns = Math.ceil(Math.sqrt(hallCount))
    const rows = Math.ceil(hallCount / columns)
    const hallDepth = Number(station.escalatorProfile?.ticketHallDepthsM?.[0]) || 0
    const passage = new T.Vector3(
      access.end.x - ((columns - 1) / 2) * 18,
      access.end.y - hallDepth,
      access.start.z - ((rows - 1) / 2) * 14,
    )
    return {
      line: line.name,
      from: line.name + ' platform',
      to: 'Shared station access',
      platform: start,
      passage,
      access: passage.clone(),
      estimated: true,
      source: 'Illustrative connection; public indoor route coordinates unavailable',
    }
  })
}

function passengerWalkwayModel(routes) {
  const group = new T.Group()
  group.userData.kind = 'passengerWalkways'
  const floor = new T.MeshStandardMaterial({ color: 0x34485c, roughness: 0.72 })
  const wall = new T.MeshStandardMaterial({ color: 0x38536b, roughness: 0.74, transparent: true, opacity: 0.72 })
  const light = new T.MeshStandardMaterial({ color: 0x8cecf0, emissive: 0x2b959b, roughness: 0.3 })
  const renderedRoutes = []
  for (const route of routes) {
    const delta = route.passage.clone().sub(route.platform)
    const length = delta.length()
    if (length < 0.5) continue
    const center = route.platform.clone().add(route.passage).multiplyScalar(0.5)
    const tunnel = new T.Group()
    tunnel.userData = { kind: 'passage', line: route.line, estimated: route.estimated, route }
    const place = (material, x, y, z, w, h, d) => {
      const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), material)
      const axis = delta.clone().normalize()
      const lateral = new T.Vector3(0, 0, 1).applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(1, 0, 0), axis))
      mesh.position.copy(center).addScaledVector(axis, x).addScaledVector(lateral, z)
      mesh.position.y += y
      mesh.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), axis)
      tunnel.add(mesh)
      return mesh
    }
    const floorMesh = place(floor, 0, -0.16, 0, length, 0.32, 2.6)
    floorMesh.userData.route = route
    for (const side of [-1, 1]) {
      place(wall, 0, 1.15, side * 1.25, length, 2.3, 0.18)
      place(light, 0, 2.34, side * 0.95, length * 0.92, 0.08, 0.12)
    }
    group.add(tunnel)
    renderedRoutes.push(route)
  }
  group.userData.routes = renderedRoutes
  return group
}

export function mappedStationInterior(station) {
  const group = new T.Group()
  group.position.set(station.pos[0], 0, station.pos[1])
  const sourceFeatures = station.geometry?.features ?? []
  const counts = { room: 0, corridor: 0, stairs: 0, lift: 0, gates: 0, entrance: 0 }
  const features = sourceFeatures.filter((feature) => {
    const points = feature.points ?? []
    if (!points.length || !(feature.kind in counts)) return false
    const center = points.reduce((sum, [x, z]) => [sum[0] + x / points.length, sum[1] + z / points.length], [0, 0])
    return Math.hypot(...center) <= 130
  })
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
  group.userData.sourceFeatureCounts = Object.fromEntries(
    sourceFeatures.reduce((result, feature) => result.set(feature.kind, (result.get(feature.kind) ?? 0) + 1), new Map()),
  )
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
  const access = stationAccess(depth, station.escalatorProfile)
  const accessLine = active.find((line) => String(line.index ?? 0) === baseKey) ?? active[0]
  if (accessLine) {
    const approaches = [...(accessLine.graph.get(station.id)?.values() ?? [])]
    const direction = platformDirection(approaches.map((edge) => edge.sample(0).tangent))
    platform.rotation.y = Math.atan2(-direction.z, direction.x)
    if (Math.cos(platform.rotation.y) < 0) platform.rotation.y += Math.PI
  }
  const walkwayRoutes = passengerWalkwayRoutes(station, active, access, platform.rotation.y, baseAnchor ?? new T.Vector3())
  const walkways = passengerWalkwayModel(walkwayRoutes)
  platform.add(walkways)
  platform.userData.walkwayRoutes = walkways.userData.routes
  if (station.facilities) {
    const source = station.facilities
    const lists = {
      ticketHalls: (source.ticketHalls ?? []).filter((item) => item.name && item.name !== 'None'),
      barriers: (source.barriers ?? []).filter((item) => item.name && item.name !== 'None'),
      stairs: (source.stairs ?? []).filter((item) => item.name && item.name !== 'None'),
      escalators: (source.escalators ?? []).filter((item) => item.name && item.name !== 'None'),
      lifts: (source.lifts ?? []).filter((item) => item.name && item.name !== 'None'),
      entrances: (source.entrances ?? []).filter((item) => item.name && item.name !== 'None'),
    }
    const counts = Object.fromEntries(Object.entries(lists).map(([key, items]) => [key, items.length]))
    const objects = []
    const layout = new T.Group()
    const material = {
      hall: new T.MeshStandardMaterial({ color: 0x8093aa, roughness: 0.75 }),
      roof: new T.MeshStandardMaterial({ color: 0x176bae, roughness: 0.6, side: T.DoubleSide }),
      gate: new T.MeshStandardMaterial({ color: 0xe9bc4a, metalness: 0.25, roughness: 0.4 }),
      stairs: new T.MeshStandardMaterial({ color: 0xd4deeb, roughness: 0.6 }),
      escalator: new T.MeshStandardMaterial({ color: 0x52768b, roughness: 0.62 }),
      handrail: new T.MeshStandardMaterial({ color: 0x91a4b8, metalness: 0.2, roughness: 0.55 }),
      lift: new T.MeshStandardMaterial({ color: 0x65d3c5, transparent: true, opacity: 0.75, roughness: 0.25 }),
      entrance: new T.MeshStandardMaterial({ color: 0x63ddb5, roughness: 0.5 }),
      room: new T.MeshStandardMaterial({ color: 0x586b81, roughness: 0.78 }),
    }
    const addBox = (parent, color, x, y, z, w, h, d, angle = 0) => {
      const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), color)
      mesh.position.set(x, y, z)
      mesh.rotation.y = angle
      parent.add(mesh)
      return mesh
    }
    const hallRecords = lists.ticketHalls
    const hallCount = Math.max(1, hallRecords.length)
    const columns = Math.ceil(Math.sqrt(hallCount))
    const hallPositions = []
    for (let i = 0; i < hallCount; i++) {
      const row = Math.floor(i / columns), column = i % columns
      const x = access.end.x + (column - (columns - 1) / 2) * 18
      const z = access.start.z + (row - (Math.ceil(hallCount / columns) - 1) / 2) * 14
      const floor = access.end.y - (Number(station.escalatorProfile?.ticketHallDepthsM?.[i]) || 0)
      hallPositions.push([x, z, floor])
      const unit = new T.Group()
      unit.userData = { kind: 'ticketHall', name: hallRecords[i]?.name ?? 'Concourse' }
      addBox(unit, material.hall, x, floor - 0.4, z, 16, 0.8, 10)
      addBox(unit, material.roof, x, floor + 3.8, z, 16, 0.35, 10)
      for (const side of [-1, 1]) {
        addBox(unit, material.room, x + side * 7.9, floor + 1.4, z, 0.2, 2.8, 10)
        addBox(unit, material.room, x, floor + 1.4, z + side * 4.9, 16, 2.8, 0.2)
      }
      layout.add(unit)
      objects.push(unit)
      if (hallRecords[i]?.name) {
        const shortName = hallRecords[i].name
          .replace(/ticket hall|ticket office/gi, '')
          .replace(/\s*[-–].*$/, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 24)
        platform.userData.labels = [...(platform.userData.labels ?? []), {
          text: shortName || 'Ticket hall ' + (i + 1),
          pos: new T.Vector3(x, floor + 5, z),
        }]
      }
    }
    const main = hallPositions[0]
    concourse.position.set(main[0], main[2] - 0.4, main[1])
    concourse.userData.halls = hallRecords

    lists.barriers.forEach((record, i) => {
      const [hx, hz] = hallPositions[i % hallPositions.length]
      const unit = new T.Group()
      unit.userData = { kind: 'barrierLine', name: record.name, accessible: record.accessible === 'Yes' }
      const hallFloor = hallPositions[i % hallPositions.length][2]
      const z = hz - 3.2 - (i % 2) * 1.4
      for (let gate = 0; gate < 5; gate++) {
        const x = hx + (gate - 2) * 1.25
        addBox(unit, material.gate, x, hallFloor + 0.55, z, 0.12, 1.1, 0.12)
        addBox(unit, material.gate, x + 0.45, hallFloor + 0.78, z, 0.72, 0.06, 0.12)
      }
      layout.add(unit)
      objects.push(unit)
    })

    const buildIncline = (record, kind, i, total) => {
      const unit = new T.Group()
      unit.userData = { kind, name: record.name, direction: record.direction }
      if (kind === 'escalator') {
        const offset = (i - (total - 1) / 2) * 2.2
        const platform = access.start.clone()
        const ticketHall = access.end.clone()
        platform.z += offset
        ticketHall.z += offset
        const rise = ticketHall.y - platform.y
        const run = Math.hypot(ticketHall.x - platform.x, ticketHall.z - platform.z)
        const length = platform.distanceTo(ticketHall)
        const angle = Math.atan2(rise, run)
        const middle = platform.clone().add(ticketHall).multiplyScalar(0.5)
        const direction = String(record.direction ?? '').toLowerCase()
        unit.userData.route = {
          platform,
          ticketHall,
          lengthM: length,
          verticalRiseM: rise,
          estimated: !(Number.isFinite(Number(station.escalatorProfile?.escalatorLengthM)) &&
            Number.isFinite(Number(station.escalatorProfile?.escalatorVerticalRiseM))),
          source: station.escalatorProfile?.source ?? 'Estimated from station platform depth',
          travelFrom: direction === 'down' ? 'ticketHall' : 'platform',
          travelTo: direction === 'down' ? 'platform' : 'ticketHall',
        }
        const width = 1.8
        const deck = addBox(unit, material.escalator, middle.x, middle.y, middle.z, length, 0.42, width)
        deck.userData.part = 'deck'
        deck.rotation.z = angle
        const stepCount = Math.max(20, Math.ceil(length / 0.3))
        const treads = new T.InstancedMesh(
          new T.BoxGeometry(length / stepCount + 0.08, 0.12, width * 0.88),
          material.escalator,
          stepCount,
        )
        const transform = new T.Object3D()
        for (let step = 0; step < stepCount; step++) {
          const t = (step + 0.5) / stepCount
          transform.position.copy(platform).lerp(ticketHall, t)
          transform.rotation.z = angle
          transform.updateMatrix()
          treads.setMatrixAt(step, transform.matrix)
        }
        unit.add(treads)
        for (const side of [-1, 1]) {
          const rail = addBox(unit, material.handrail, middle.x, middle.y + 1.15, middle.z + side * (width / 2 + 0.12), length, 0.08, 0.08)
          rail.rotation.z = angle
        }
        layout.add(unit)
        objects.push(unit)
        return
      }
      const hall = hallPositions[i % hallPositions.length]
      const hallFloor = hall[2]
      const lane = hall[1] + 11 + (i - (total - 1) / 2) * 1.8
      const run = kind === 'stairs'
        ? Math.min(9, Math.max(3, (Number(record.steps) || 18) * 0.28))
        : 12
      const rise = kind === 'stairs'
        ? Math.min(4.2, Math.max(2.2, (Number(record.steps) || 18) * 0.17))
        : 5.2
      const angle = Math.atan2(rise, run)
      const middle = new T.Vector3(hall[0], hallFloor - rise / 2, lane)
      const width = kind === 'stairs' ? 1.45 : 1.8
      const deck = addBox(unit, kind === 'stairs' ? material.stairs : material.escalator, middle.x, middle.y, middle.z, run, 0.42, width)
      deck.rotation.z = angle
      const stepCount = kind === 'stairs'
        ? Math.min(40, Math.max(4, Number(record.steps) || Math.ceil(rise / 0.17)))
        : 20
      const treads = new T.InstancedMesh(new T.BoxGeometry(run / stepCount + 0.08, 0.12, width * 0.88),
        kind === 'stairs' ? material.stairs : material.escalator, stepCount)
      treads.userData.part = 'treads'
      const transform = new T.Object3D()
      for (let step = 0; step < stepCount; step++) {
        const t = (step + 0.5) / stepCount
        transform.position.set(middle.x + run * (t - 0.5), middle.y - rise * (0.5 - t), lane)
        transform.rotation.z = angle
        transform.updateMatrix()
        treads.setMatrixAt(step, transform.matrix)
      }
      unit.add(treads)
      for (const side of [-1, 1]) {
        const rail = addBox(unit, material.handrail, middle.x, middle.y + 1.15, lane + side * (width / 2 + 0.12), run, 0.08, 0.08)
        rail.rotation.z = angle
      }
      layout.add(unit)
      objects.push(unit)
    }
    if (station.escalatorProfile?.escalatorBanks?.length) {
      const surfaceY = access.end.y
      for (const [bankIndex, bank] of station.escalatorProfile.escalatorBanks.entries()) {
        const rise = Number(bank.verticalRiseM)
        const length = rise * 2
        const run = Math.sqrt(length ** 2 - rise ** 2)
        const hall = hallPositions[bank.hallIndex ?? 0]
        const z = (hall?.[1] ?? access.start.z) + (Number(bank.laneOffsetM) || 0)
        const topX = bank.origin === 'eastIntermediate'
          ? access.end.x - 20
          : bank.reversed ? hall[0] + run : hall[0]
        const topY = surfaceY - Number(bank.fromDepthM)
        const top = new T.Vector3(topX, topY, z)
        const bottom = new T.Vector3(topX - run, topY - rise, z)
        const unit = new T.Group()
        unit.userData = {
          kind: 'escalatorBank',
          name: bank.name,
          count: bank.count,
          route: {
            from: bank.from,
            to: bank.to,
            top,
            bottom,
            lengthM: length,
            verticalRiseM: rise,
            estimatedLength: true,
            source: station.escalatorProfile.source,
          },
        }
        const angle = Math.atan2(rise, run)
        const middle = top.clone().add(bottom).multiplyScalar(0.5)
        const steps = Math.ceil(length / 0.3)
        for (let escalatorIndex = 0; escalatorIndex < bank.count; escalatorIndex++) {
          const lane = (escalatorIndex - (bank.count - 1) / 2) * 1.15
          const deck = addBox(unit, material.escalator, middle.x, middle.y, middle.z + lane, length, 0.42, 0.96)
          deck.userData.part = 'deck'
          deck.rotation.z = angle
          const treads = new T.InstancedMesh(
            new T.BoxGeometry(length / steps + 0.08, 0.12, 0.82),
            material.escalator,
            steps,
          )
          const transform = new T.Object3D()
          for (let step = 0; step < steps; step++) {
            const t = (step + 0.5) / steps
            transform.position.copy(bottom).lerp(top, t)
            transform.position.z += lane
            transform.rotation.z = angle
            transform.updateMatrix()
            treads.setMatrixAt(step, transform.matrix)
          }
          unit.add(treads)
          for (const side of [-1, 1]) {
            const rail = addBox(unit, material.handrail, middle.x, middle.y + 1.15, middle.z + lane + side * 0.56, length, 0.08, 0.08)
            rail.rotation.z = angle
          }
        }
        layout.add(unit)
        objects.push(unit)
      }
    } else {
      lists.escalators.forEach((record, i) => buildIncline(record, 'escalator', i, lists.escalators.length))
    }
    lists.stairs.forEach((record, i) => buildIncline(record, 'stairs', i, lists.stairs.length))

    lists.lifts.forEach((record, i) => {
      const unit = new T.Group()
      unit.userData = { kind: 'lift', name: record.name, direction: record.direction }
      const [hx, hz] = hallPositions[i % hallPositions.length]
      const width = Math.max(1.8, Number(record.internalWidthM) || 1.8)
      const carDepth = Math.max(1.8, Number(record.depthM) || 2)
      const x = hx + 10 + Math.floor(i / hallPositions.length) * 2.7
      const z = hz + 7
      addBox(unit, material.lift, x, access.end.y / 2, z, width + 0.65, Math.max(2, access.end.y), carDepth + 0.65)
      addBox(unit, material.gate, x, access.end.y / 2, z, width, Math.max(1.8, access.end.y - 1), carDepth)
      layout.add(unit)
      objects.push(unit)
    })

    lists.entrances.forEach((record, i) => {
      const unit = new T.Group()
      unit.userData = { kind: 'entrance', name: record.name, type: record.type }
      const [hx, hz] = hallPositions[i % hallPositions.length]
      const x = hx + (i % 2 ? -10 : 10)
      const z = hz + (Math.floor(i / 2) - (Math.ceil(lists.entrances.length / 2) - 0.5)) * 2.4
      const hallFloor = hallPositions[i % hallPositions.length][2]
      for (const side of [-1, 1]) addBox(unit, material.entrance, x + side * 1.1, hallFloor + 1.4, z, 0.18, 2.8, 0.18)
      addBox(unit, material.entrance, x, hallFloor + 2.7, z, 2.4, 0.18, 0.18)
      layout.add(unit)
      objects.push(unit)
    })

    const roomRecords = [
      ...(source.rooms ?? []),
      ...(source.amenities ?? []).filter((item) => /toilet|waiting room|retail|shop/i.test(item.type ?? '')),
    ]
    roomRecords.slice(0, 12).forEach((record, i) => {
      const unit = new T.Group()
      unit.userData = { kind: 'room', name: record.name || record.location, roomType: record.type }
      const [hx, hz] = hallPositions[i % hallPositions.length]
      const x = hx - 4 + (i % 3) * 3.5, z = hz + 1.5
      const hallFloor = hallPositions[i % hallPositions.length][2]
      addBox(unit, material.room, x, hallFloor + 0.25, z, 3, 0.5, 3)
      for (const side of [-1, 1]) addBox(unit, material.room, x + side * 1.4, hallFloor + 1.6, z, 0.2, 2.5, 3)
      addBox(unit, material.room, x, hallFloor + 1.6, z + 1.4, 3, 2.5, 0.2)
      layout.add(unit)
      objects.push(unit)
    })
    platform.add(layout)
    platform.add(concourse)
    platform.userData.platformCount = active.length
    platform.userData.escalatorCount = counts.escalators
    platform.userData.modelledEscalatorCount = station.escalatorProfile?.escalatorBanks?.reduce(
      (sum, bank) => sum + bank.count,
      0,
    ) ?? counts.escalators
    platform.userData.stairCount = counts.stairs
    platform.userData.facilityCounts = counts
    platform.userData.facilityObjects = objects
    platform.userData.concourse = concourse
    platform.userData.accessPath = access
    return platform
  }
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
    const island = station.name === 'Canary Wharf' && line.name === 'Jubilee'
    const layout = platformLayout(island ? 10 : 3.4, island ? 0.65 : 0.75, island ? 6 : 5, 2.7, island)
    const numbersBySide = new Map([[-1, new Map()], [1, new Map()]])
    for (const record of platformNumberRecords(station, platform.lines)) {
      const compass = {
        Northbound: new T.Vector3(0, 0, -1),
        Southbound: new T.Vector3(0, 0, 1),
        Eastbound: new T.Vector3(1, 0, 0),
        Westbound: new T.Vector3(-1, 0, 0),
      }[record.direction]
      if (!compass) continue
      const recordLine = platform.lines.find((item) => (item.index ?? 0) === record.lineIndex)
      const approaches = [...(recordLine?.graph.get(station.id)?.values() ?? [])]
      const alignment = Math.max(-1, ...approaches.map((edge) => edge.sample(0).tangent.clone().normalize().dot(compass)))
      if (alignment < 0.55) continue
      const normal = directionalTrackOffsets(compass)[0]
      const localZ = normal.x * Math.sin(local.rotation.y) + normal.z * Math.cos(local.rotation.y)
      const side = Math.sign(localZ)
      if (side) {
        const numbers = numbersBySide.get(side).get(record.direction) ?? new Set()
        numbers.add(record.number)
        numbersBySide.get(side).set(record.direction, numbers)
      }
    }
    for (const [side, directions] of numbersBySide) {
      const entries = [...directions]
      entries.forEach(([platformDirection, numbers], index) => {
        const sorted = [...numbers].sort((a, b) => Number(a) - Number(b))
        labels.push({
          text: platformDirection + ' · ' + (sorted.length > 1 ? 'Platforms ' : 'Platform ') + sorted.join(' / '),
          pos: local.localToWorld(new T.Vector3((index - (entries.length - 1) / 2) * 28, 3.2, island ? side * 2.2 : side * 4.7)),
        })
      })
    }
    platform.numberedSides = Object.fromEntries([...numbersBySide].map(([side, directions]) => [
      side,
      Object.fromEntries([...directions].map(([bearing, numbers]) => [bearing, [...numbers].sort((a, b) => Number(a) - Number(b))])),
    ]))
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
      group.userData.angle = local.rotation.y - 0.52
      group.userData.target = anchor.clone()
    }
    for (const side of [-1, 1]) {
      const index = side < 0 ? 0 : 1
      const z = layout.trackCenters[index]
      box(local, 0, -0.38, z, 134, 0.55, layout.trackWidth, navy)
      for (let x = -66; x < 67; x += 1.25) box(local, x, -0.07, z, 0.28, 0.13, 2.3, steel)
      for (const offset of [-0.72, 0.72]) box(local, 0, 0.04, z + offset, 134, 0.15, 0.14, concrete)
      if (!layout.island) {
        const platformZ = layout.platformCenters[index]
        const innerEdge = platformZ - side * layout.platformWidth / 2
        box(local, 0, 0.25, platformZ, 132, 1.4, layout.platformWidth, concrete)
        box(local, 0, 1, platformZ, 132, 0.16, layout.platformWidth, tile)
        box(local, 0, 1.1, innerEdge + side * 0.3, 132, 0.06, 0.24, '#ffca25')
        if (side < 0) {
          box(local, 0, 2.6, side * 9, 132, 5, 0.25, '#3a516b')
          box(local, 0, 3.6, side * 8.83, 132, 0.65, 0.18, line.color)
          box(local, 0, 5.2, side * 8, 132, 0.25, 2.3, steel)
          box(local, 0, 5, side * 7, 132, 0.08, 0.2, '#efffff')
        } else box(local, 0, 0.6, side * 9, 132, 0.55, 0.15, line.color)
      } else if (side < 0) {
        const platformZ = layout.platformCenters[0]
        box(local, 0, 0.25, platformZ, 132, 1.4, layout.platformWidth, concrete)
        box(local, 0, 1, platformZ, 132, 0.16, layout.platformWidth, tile)
      }
      if (layout.island) {
        const edgeZ = side * (layout.platformWidth / 2 - 0.3)
        box(local, 0, 1.1, edgeZ, 132, 0.06, 0.24, '#ffca25')
        box(local, 0, 0.6, side * 1.9, 132, 0.55, 0.15, line.color)
      }
      for (let x = -60; x <= 60; x += 12) {
        if (!layout.island && side > 0) continue
        const furnishingZ = layout.island ? side * 1.9 : side * 7
        box(local, x, 3, furnishingZ, 0.34, 4.1, 0.34, navy)
        box(local, x, 2, furnishingZ, 0.36, 0.6, 0.36, line.color)
        box(local, x + 2, 1.6, furnishingZ + side * 0.8, 3, 0.24, 0.74, navy)
        box(local, x + 2, 1.34, furnishingZ + side * 0.8, 2, 0.5, 0.4, steel)
        box(local, x + 5, 3, side * (layout.island ? 2.75 : 8.68), 3.6, 1.3, 0.12, tile)
        box(local, x + 5, 3, side * (layout.island ? 2.63 : 8.56), 2.9, 0.35, 0.15, '#15386b')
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
    layout: station.name === 'Canary Wharf' && members.some((line) => line.name === 'Jubilee')
      ? platformLayout(10, 0.65, 6, 2.7, true)
      : platformLayout(),
    numberedSides: platforms.find((item) => item.lines === members)?.numberedSides ?? {},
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
    group.updateMatrixWorld(true)
    for (const label of detail.userData.labels ?? [])
      labels.push({ text: label.text, pos: detail.localToWorld(label.pos.clone()) })
  }
  if (station.geometry?.features?.some((feature) => ['room', 'corridor', 'stairs', 'lift', 'gates', 'entrance'].includes(feature.kind)))
    group.add(mappedStationInterior(station))
  group.updateMatrixWorld(true)
  const bounds = new T.Box3().setFromObject(group)
  if (!bounds.isEmpty()) {
    group.userData.target = bounds.getCenter(new T.Vector3())
    group.userData.cameraBounds = bounds.getSize(new T.Vector3()).toArray()
  }
  return group
}
