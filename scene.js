import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { gsap } from 'gsap'
import { position } from './services.js'
import { rideCamera } from './ride.js'
import { buildTunnelSection } from './tunnel.js'
import { cutaway } from './station.js'
import { networkConfidence, normalizeTrackSegment } from './network-data.js'
import { directionalTrackOffsets, stationTrackSeparation } from './track-lanes.js'
import { stationCameraDistance } from './camera-framing.js'
import { junctionsForSegment } from './junctions.js'
import { terrainGeometry } from './terrain.js'

const V = T.Vector3
const palette = [
  '#bd7140',
  '#ff3836',
  '#ffd329',
  '#12c273',
  '#ff91bc',
  '#bac3d2',
  '#cd2678',
  '#61677b',
  '#5362ff',
  '#1ab6fc',
  '#79e7d1',
]
const keyStations = [
  'Waterloo',
  'Victoria',
  'Bank',
  'Baker Street',
  'Oxford Circus',
  'Westminster',
  'London Bridge',
  "King's Cross St. Pancras",
  'Green Park',
  'Paddington',
  'Liverpool Street',
  'Holborn',
  'Piccadilly Circus',
  'Embankment',
  'Tottenham Court Road',
  'Euston',
  'South Kensington',
  'Tower Hill',
  'Blackfriars',
  'Bond Street',
  'Elephant & Castle',
  'Moorgate',
  "St Paul's",
  'Charing Cross',
  'Leicester Square',
  'Farringdon',
  'Russell Square',
  'Hyde Park Corner',
  'Southwark',
  'Covent Garden',
  'Pimlico',
]

function cityMap(city, terrain) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 4096
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#0b1423'
  ctx.fillRect(0, 0, 4096, 4096)
  ctx.translate(2048, 2048)
  ctx.scale(0.2, 0.2)
  function paint(paths, color, width = 0) {
    ctx.strokeStyle = ctx.fillStyle = color
    ctx.lineWidth = width
    for (const points of paths) {
      ctx.beginPath()
      ctx.moveTo(points[0], points[1])
      for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1])
      if (width) ctx.stroke()
      else ctx.fill()
    }
  }
  paint(city.park, '#102327')
  paint(city.street, '#202f40', 6)
  paint(city.rail, '#223145', 6)
  paint(city.major, '#2b394e', 11)
  paint(city.water, '#184263')
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  const map = new T.Mesh(
    terrain ? terrainGeometry(terrain) : new T.PlaneGeometry(20480, 20480),
    new T.MeshBasicMaterial({ map: texture, side: T.DoubleSide, depthWrite: false }),
  )
  map.rotation.x = -Math.PI / 2
  map.renderOrder = -3
  return map
}

function connect(line) {
  const cache = new Map()
  return (start, end) => {
    const direct = line.graph.get(start)?.get(end)
    if (direct) return direct
    const key = start + end
    if (cache.has(key)) return cache.get(key)
    const queue = [[start, []]],
      seen = new Set([start])
    for (const [id, path] of queue) {
      if (id === end) {
        const distance = path.reduce((total, e) => total + e.distance, 0)
        const combined = {
          distance,
          sample(t) {
            let metres = t * distance
            for (const edge of path) {
              if (metres <= edge.distance || edge === path.at(-1))
                return edge.sample(metres / edge.distance)
              metres -= edge.distance
            }
          },
        }
        cache.set(key, combined)
        return combined
      }
      for (const [next, edge] of line.graph.get(id) ?? []) {
        if (!seen.has(next)) {
          seen.add(next)
          queue.push([next, [...path, edge]])
        }
      }
    }
    cache.set(key, null)
  }
}

function platformAnchors(line, stations) {
  const ends = {}
  for (const [a, b, points] of line.segments) {
    if (!points.length) continue
    ;(ends[a] ??= []).push(points[0])
    ;(ends[b] ??= []).push(points.at(-1))
  }
  for (const station of Object.values(stations)) {
    const level = station.levels[line.index]
    if (!level) continue
    const samples = ends[station.id] ?? [station.pos]
    const center = new V()
    for (const [x, z] of samples) center.add(new V(x, 0, z))
    center.divideScalar(samples.length)
    center.y = level[1]
    station.anchors[line.index] = center
  }
}

export function createScene(network, city, elements, terrain = null, junctions = []) {
  const { lines, stations } = network
  const quality = networkConfidence(network)
  const estimatedSegments = new Set(quality.estimatedSegments.map(({ lineIndex, from, to }) =>
    [lineIndex, ...[from, to].sort()].join(':'),
  ))
  const estimatedDepths = new Set(quality.estimatedDepths.map(({ stationId, lineIndex }) => stationId + ':' + lineIndex))
  const scene = new T.Scene()
  scene.background = new T.Color('#091220')
  scene.fog = new T.FogExp2('#091220', 0.000055)
  const camera = new T.PerspectiveCamera(37, innerWidth / innerHeight, 1, 180000)
  const renderer = new T.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  elements.world.append(renderer.domElement)
  const canvas = elements.labels
  const ctx = canvas.getContext('2d')
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.105
  controls.minDistance = 42
  controls.maxDistance = 110000
  controls.zoomToCursor = true
  controls.screenSpacePanning = true
  const sunlight = new T.DirectionalLight(0xfffaff, 2.3)
  sunlight.position.set(-0.5, 1, 0.35)
  scene.add(sunlight, new T.HemisphereLight(0xe8f5ff, 0x98adc8, 1.85))
  const map = cityMap(city, terrain)
  scene.add(map)
  const stationList = Object.entries(stations)
    .map(([id, s]) => {
      s.id = id
      s.anchors = {}
      const rank = keyStations.indexOf(s.name)
      s.rank = rank < 0 ? 100 - Object.keys(s.levels).length : rank
      return s
    })
    .sort((a, b) => a.rank - b.rank)
  let factor = 12,
    model = null,
    flat = false,
    selected = null,
    animation,
    hover
  let targets = [],
    ratio = 1
  map.scale.y = factor
  const thickness = { value: 1 }
  const tunnels = new T.Group()
  scene.add(tunnels)
  const networkGroup = new T.Group()
  scene.add(networkGroup)
  const confidenceGroup = new T.Group()
  const confidenceMaterial = new T.MeshBasicMaterial({
    color: 0xffb648,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  })
  networkGroup.add(confidenceGroup)
  const junctionVisuals = []
  const junctionMarkerGeometry = new T.BoxGeometry(5, 0.35, 1.1)
  const junctionMarkerMaterial = new T.MeshStandardMaterial({ color: 0xf2c05c, emissive: 0x49320d, roughness: 0.48 })
  const junctionRailMaterial = new T.MeshStandardMaterial({ color: 0xc5d4e5, metalness: 0.45, roughness: 0.4 })
  // Retain a legible minimum rail diameter at city scale without inflating
  // the horizontal track coordinates or the actual vertical profile.
  function railMaterial(color, halo = false) {
    const mat = halo
      ? new T.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.1,
          depthWrite: false,
          blending: T.AdditiveBlending,
        })
      : new T.MeshPhongMaterial({
          color,
          shininess: 32,
          specular: 0x454545,
          emissive: color,
          emissiveIntensity: 0.34,
        })
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.railRadius = thickness
      shader.vertexShader =
        'uniform float railRadius; attribute vec3 lane; attribute vec3 trackOffset;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          'vec3 transformed = position + trackOffset + lane * max(0., railRadius - 1.45) + normal * (railRadius * ' +
            (halo ? '2.5' : '1.0') +
            ' - 1.0);',
        )
    }
    return mat
  }
  lines.forEach((line, index) => {
    line.segments = line.segments.map(([from, to, points]) => [
      from,
      to,
      normalizeTrackSegment(points, stations[from].pos, stations[to].pos).points,
    ])
    Object.assign(line, {
      index,
      color: palette[index],
      visible: true,
      material: railMaterial(palette[index]),
      halo: railMaterial(palette[index], true),
    })
    platformAnchors(line, stations)
  })
  function rebuild() {
    tunnels.clear()
    junctionVisuals.length = 0
    for (const item of confidenceGroup.children) item.geometry?.dispose()
    confidenceGroup.clear()
    for (const line of lines) {
      if (line.mesh) {
        networkGroup.remove(line.mesh)
        line.mesh.traverse((obj) => {
          if (obj.userData.kind === 'switchBranch') obj.geometry.dispose()
        })
        line.mesh.geometry.dispose()
      }
      const geometries = []
      line.graph = new Map()
      line.route = connect(line)
      const anchor = (id) => {
        const p = stations[id].anchors[line.index].clone()
        p.y *= factor
        return p
      }
      for (const [a, b, points] of line.segments) {
        const start = anchor(a),
          end = anchor(b)
        const positions = [start]
        for (const [x, z] of points.slice(1, -1)) {
          const v = new V(x, 0, z)
          if (
            Math.hypot(x - positions.at(-1).x, z - positions.at(-1).z) > 3 &&
            Math.hypot(x - end.x, z - end.z) > 3
          )
            positions.push(v)
        }
        positions.push(end)
        const lengths = [0]
        for (let i = 1; i < positions.length; i++) {
          const p = positions[i],
            q = positions[i - 1]
          lengths.push(lengths.at(-1) + Math.hypot(p.x - q.x, p.z - q.z))
        }
        const distance = lengths.at(-1)
        positions.forEach((p, i) => (p.y = T.MathUtils.lerp(start.y, end.y, lengths[i] / distance)))
        const curve = new T.CatmullRomCurve3(positions)
        const steps = Math.max(12, positions.length * 2, Math.ceil(distance / 65))
        const trackSeparationAt = (u) => Math.max(
          stationTrackSeparation(stations[a].name, line.name, u * distance),
          stationTrackSeparation(stations[b].name, line.name, (1 - u) * distance),
        )
        const tube = new T.TubeGeometry(curve, steps, 1, 10, false)
        if (estimatedSegments.has([line.index, ...[a, b].sort()].join(':'))) {
          const estimated = new T.Mesh(new T.TubeGeometry(curve, steps, 2.15, 8, false), confidenceMaterial)
          estimated.userData.line = line.index
          confidenceGroup.add(estimated)
        }
        // Separate coincident services only at diagram scale.
        const shared = lines.filter((l) =>
          l.segments.some(([u, v]) => (a === u && b === v) || (a === v && b === u)),
        )
        const side = (shared.indexOf(line) - (shared.length - 1) / 2) * 2.25
        const orientation =
          Math.abs(end.x - start.x) > Math.abs(end.z - start.z)
            ? Math.sign(end.x - start.x)
            : Math.sign(end.z - start.z)
        function separation(dir, u) {
          const amount = side * orientation * Math.min(1, (Math.min(u, 1 - u) * distance) / 120)
          return new V(-dir.z * amount, 0, dir.x * amount)
        }
        const lane = []
        for (let j = 0; j <= steps; j++) {
          const vector = separation(tube.tangents[j], j / steps)
          for (let k = 0; k <= 10; k++) lane.push(vector.x, 0, vector.z)
        }
        tube.setAttribute('lane', new T.Float32BufferAttribute(lane, 3))
        for (const direction of [0, 1]) {
          const directional = tube.clone()
          const trackOffset = []
          for (let j = 0; j <= steps; j++) {
            const offset = directionalTrackOffsets(curve.getTangentAt(j / steps), trackSeparationAt(j / steps))[direction]
            for (let k = 0; k <= 10; k++) trackOffset.push(offset.x, offset.y, offset.z)
          }
          directional.setAttribute('trackOffset', new T.Float32BufferAttribute(trackOffset, 3))
          geometries.push(directional)
        }
        function insert(from, to, reverse) {
          if (!line.graph.has(from)) line.graph.set(from, new Map())
          line.graph.get(from).set(to, {
            distance,
            estimated: !points.length,
            sample(t) {
              const u = T.MathUtils.clamp(reverse ? 1 - t : t, 0, 1)
              const tangent = curve.getTangentAt(u)
              const center = curve.getPointAt(u)
              center.add(directionalTrackOffsets(tangent, trackSeparationAt(u))[0])
              if (side)
                center.addScaledVector(separation(tangent, u), Math.max(0, thickness.value - 1.45))
              if (reverse) tangent.negate()
              if (t < 0 || t > 1) center.addScaledVector(tangent, (t - Math.round(t)) * distance)
              return { center, tangent }
            },
          })
        }
        insert(a, b, false)
        insert(b, a, true)
        const meanDepth = (stations[a].levels[line.index][0] + stations[b].levels[line.index][0]) / 2
        if (meanDepth > 12 && distance > 90) {
          const tunnel = buildTunnelSection(T, Math.min(42, distance * 0.7))
          tunnel.userData.line = line.index
          tunnel.userData.edge = line.graph.get(a).get(b)
          tunnels.add(tunnel)
        }
      }
      if (geometries.length) {
        line.mesh = new T.Mesh(mergeGeometries(geometries), line.material)
        line.mesh.add(new T.Mesh(line.mesh.geometry, line.halo))
        const switchGroup = new T.Group()
        switchGroup.visible = false
        for (const junction of line.segments.flatMap(([a, b, points]) => {
          const link = line.graph.get(a)?.get(b)
          return link ? junctionsForSegment(junctions, line.id, a, b).map((record) => ({ record, link })) : []
        })) {
          const { record, link } = junction
          if (!Array.isArray(record.branches) || record.branches.length < 3) continue
          const sample = link.sample(record.progress)
          const start = sample.center.clone()
          const angle = Math.atan2(-sample.tangent.z, sample.tangent.x)
          const marker = new T.Mesh(junctionMarkerGeometry, junctionMarkerMaterial)
          marker.position.copy(start).add(new V(0, 0.25, 0))
          marker.rotation.y = angle
          marker.userData = { kind: 'trackSwitch', source: record.source, switchId: record.id }
          switchGroup.add(marker)
          for (const [x, z] of record.branches) {
            const end = start.clone().add(new V(x - record.position[0], 0, z - record.position[1]))
            const vector = end.clone().sub(start)
            if (vector.length() < 2) continue
            const rail = new T.Mesh(
              new T.TubeGeometry(new T.LineCurve3(start, end), 6, 0.2, 5, false),
              junctionRailMaterial,
            )
            rail.userData = { kind: 'switchBranch', source: record.source, switchId: record.id }
            switchGroup.add(rail)
          }
        }
        if (switchGroup.children.length) {
          line.mesh.add(switchGroup)
          junctionVisuals.push(switchGroup)
        }
        networkGroup.add(line.mesh)
      } else line.mesh = null
    }
    // Through workings can join another service's tracks beyond the usual terminus.
    for (const line of lines) {
      const own = line.route
      line.route = (from, to) => {
        if (line.graph.has(from) && line.graph.has(to)) return own(from, to)
        for (const other of lines) {
          const link = other.graph.get(from)?.get(to)
          if (link) return link
        }
      }
    }
    map.position.y = -12 * factor
  }
  rebuild()

  const parts = []
  function instances(geometry, color, capacity) {
    const mesh = new T.InstancedMesh(
      geometry,
      new T.MeshPhongMaterial({ color, shininess: 20 }),
      capacity,
    )
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    scene.add(mesh)
    parts.push(mesh)
    return mesh
  }
  const ring = instances(new T.CylinderGeometry(1, 1, 0.56, 24), 0xeaf4ff, 500)
  const regularDepthColor = new T.Color(0xeaf4ff)
  const estimatedDepthColor = new T.Color(0xff6b7b)
  const dot = instances(new T.CylinderGeometry(0.58, 0.58, 0.6, 24), 0x0a1220, 500)
  const base = instances(new T.CylinderGeometry(1.09, 1.09, 0.64, 24), 0x101828, 500)
  const body = instances(new T.BoxGeometry(), 0xf4f7fb, 5500)
  const carriage = instances(new RoundedBoxGeometry(1, 1, 6.5, 2, 0.24), 0xe3e9f1, 1200)
  const windows = instances(new T.BoxGeometry(), 0x122b47, 12000)
  const doors = instances(new T.BoxGeometry(), 0xdf242e, 3200)
  const nose = instances(new T.BoxGeometry(), 0xff3838, 1800)
  const temp = new T.Object3D()
  const forward = new V(0, 0, 1)
  function add(mesh, p, x, y, z, dir, color) {
    if (mesh.count >= mesh.instanceMatrix.count) return
    temp.position.copy(p)
    temp.scale.set(x, y, z)
    if (dir) temp.quaternion.setFromUnitVectors(forward, dir)
    else temp.quaternion.identity()
    temp.updateMatrix()
    const index = mesh.count++
    mesh.setMatrixAt(index, temp.matrix)
    if (color) mesh.setColorAt(index, color)
  }

  function resize() {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(innerWidth, innerHeight)
    ratio = Math.min(devicePixelRatio, 2)
    canvas.width = innerWidth * ratio
    canvas.height = innerHeight * ratio
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  }
  resize()
  addEventListener('resize', resize)
  function project(v) {
    const p = v.clone().project(camera)
    if (p.z > 1 || p.z < -1 || Math.abs(p.x) > 1.06 || Math.abs(p.y) > 1.1) return null
    return { x: ((p.x + 1) * innerWidth) / 2, y: ((1 - p.y) * innerHeight) / 2 }
  }
  function label(text, x, y, bold, color) {
    ctx.font = (bold ? '620 ' : '500 ') + (bold ? 14 : 12) + 'px Inter, sans-serif'
    ctx.textAlign = 'center'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 4
    ctx.strokeStyle = '#08101eed'
    ctx.strokeText(text, x, y)
    ctx.fillStyle = color || (bold ? '#f5f8ff' : '#d1dfef')
    ctx.fillText(text, x, y)
  }

  function drawStations(unit) {
    const boxes = []
    targets = []
    const simple = controls.getDistance() > 19000
    for (const st of stationList) {
      const ids = Object.keys(st.anchors).filter((i) => lines[i].visible)
      if (!ids.length) continue
      let best
      for (const id of ids) {
        const v = st.anchors[id].clone()
        v.y *= factor
        const p = project(v)
        if (!p) continue
        if (!best || p.y < best.y) best = p
        targets.push({ ...p, st })
        if (model && st === selected) continue
        const size = Math.max(4, unit * (simple ? 3.2 : ids.length > 1 ? 8 : 5.4))
        add(base, v, size, size, size)
        v.y += size * 0.24
        const estimatedDepth = elements.confidence.checked && estimatedDepths.has(st.id + ':' + id)
        add(ring, v, size, size, size, undefined, estimatedDepth ? estimatedDepthColor : regularDepthColor)
        v.y += size * 0.07
        add(dot, v, size, size, size)
      }
      if (!best || (model && st === selected)) continue
      const bold = st.rank < 14 || st === hover || st === selected
      if ((!elements.names.checked && st !== hover) || (simple && st.rank > 10 && st !== hover)) continue
      const x = best.x,
        y = best.y - (bold ? 19 : 14)
      const w = st.name.length * (bold ? 4.45 : 3.75) + 9
      if (x < w || x > innerWidth - w || y < 78 || y > innerHeight - 42) continue
      if (
        x - w < 275 &&
        innerWidth > 720 &&
        y < 690 &&
        !elements.linePanel.hidden &&
        !elements.lines.hidden
      )
        continue
      if (
        innerWidth <= 720 &&
        (y < 130 || (x + w > innerWidth - 53 && Math.abs(y - innerHeight / 2) < 162))
      )
        continue
      if (
        st !== hover &&
        st !== selected &&
        boxes.some((box) => Math.abs(x - box.x) < box.w + w && Math.abs(y - box.y) < (simple ? 45 : 34))
      )
        continue
      boxes.push({ x, y, w })
      targets.push({ x, y: y - 5, w, st })
      label(st.name, x, y, bold, st === hover || st === selected ? '#73e2ff' : null)
    }
    if (ring.instanceColor) ring.instanceColor.needsUpdate = true
    if (model && selected && elements.names.checked) {
      const placed = []
      for (const item of model.userData.labels) {
        const p = project(item.pos)
        if (!p) continue
        while (placed.some((q) => Math.abs(q.x - p.x) < 210 && Math.abs(q.y - p.y) < 22)) p.y -= 24
        placed.push(p)
        label(item.text, p.x, p.y, true)
      }
    }
  }
  const ride = rideCamera(camera, controls)
  let trainHits = []
  elements.exitRide.onclick = ride.stop
  elements.cab.onclick = ride.toggleCab
  function drawTrains(active, seconds, unit) {
    trainHits = []
    let count = 0
    for (const trip of active) {
      const line = lines[trip.line]
      if (!line.visible) continue
      const state = position(trip, seconds, line)
      if (!state) continue
      count++
      if (ride.cab && trip.id === ride.id) continue
      if (!elements.trains.checked) continue
      const { edge, progress } = state
      const head = edge.sample(progress)
      if (!head?.center || !head?.tangent || !Number.isFinite(edge.distance) || edge.distance <= 0) continue
      const screen = project(head.center)
      if (!screen) continue
      trainHits.push({ ...screen, trip })
      const width = Math.max(2.65, unit * (innerWidth < 721 ? 3.8 : 5.5))
      const length = Math.max(17.6, unit * (innerWidth < 721 ? 2.4 : 3.8))
      const cars = trip.line === 10 ? 4 : trip.line === 9 || trip.line === 1 ? 8 : 7
      for (let j = 0; j < cars; j++) {
        const sampled = edge.sample(
          progress + (((cars - 1) / 2 - j) * length) / edge.distance,
        )
        if (!sampled?.center || !sampled?.tangent) continue
        const { center, tangent } = sampled
        const offset = Math.max(2.5, unit * 1.22)
        center.x -= tangent.z * offset
        center.z += tangent.x * offset
        center.y += thickness.value + width * 0.5
        if (unit < 1.15) {
          add(carriage, center, width, width, (length * 0.94) / 6.5, tangent)
          for (const sign of [-1, 1]) {
            add(
              doors,
              center.clone().addScaledVector(tangent, sign * length * 0.22),
              width * 1.01,
              width * 0.8,
              length * 0.095,
              tangent,
            )
            for (const offset of [0.045, 0.13, 0.22, 0.31, 0.39]) {
              add(
                windows,
                center.clone().addScaledVector(tangent, sign * length * offset),
                width * 1.025,
                width * 0.33,
                length * 0.066,
                tangent,
              )
            }
          }
        } else {
          add(body, center, width, width, length * 0.94, tangent)
          if (unit < 3) add(windows, center, width * 1.03, width * 0.42, length * 0.82, tangent)
        }
        if (j === 0 || j === cars - 1) {
          center.addScaledVector(tangent, (j === 0 ? 1 : -1) * length * 0.37)
          if (unit < 1.15) {
            const dir = j === 0 ? 1 : -1
            center.addScaledVector(tangent, dir * length * 0.07)
            add(nose, center, width * 1.01, width * 0.98, length * 0.093, tangent)
            center.addScaledVector(tangent, dir * length * 0.048)
            center.y += 0.26
            add(windows, center, width * 0.8, 0.88, 0.1, tangent)
          } else add(nose, center, width * 1.05, width * 1.05, length * 0.28, tangent)
        }
      }
    }
    return count
  }
  function draw(active, seconds) {
    if (ride.id) {
      const trip = active.find(t => t.id === ride.id)
      const line = trip && lines[trip.line]
      const state = line?.visible && elements.trains.checked && position(trip, seconds, line)
      if (state) {
        const { edge, progress } = state
        const cars = trip.line === 10 ? 4 : trip.line === 9 || trip.line === 1 ? 8 : 7
        const front = edge.sample(progress + cars * 8.8 / edge.distance)
        ride.update([{ id: trip.id, ...edge.sample(progress), front: front.center, frontTangent: front.tangent }])
      } else ride.stop()
    }
    elements.rideBar.hidden = !ride.id
    elements.cab.textContent = ride.cab ? 'Chase view' : 'Cab view'
    elements.cab.setAttribute('aria-pressed', ride.cab)
    controls.update()
    camera.updateMatrixWorld()
    const distance = controls.getDistance()
    tunnels.visible = elements.tunnels.checked && ride.cab
    confidenceGroup.visible = elements.confidence.checked
    for (const item of confidenceGroup.children) item.visible = lines[item.userData.line]?.visible ?? true
    for (const tunnel of tunnels.children) {
      const ridingTrain = ride.id && active.find(train => train.id === ride.id)
      const currentLine = ridingTrain?.line
      tunnel.visible = Boolean(ride.cab && lines[tunnel.userData.line].visible && tunnel.userData.line === currentLine)
      if (!tunnel.visible) continue
      const trip = active.find(train => train.id === ride.id)
      const state = trip && position(trip, seconds, lines[trip.line])
      if (!state) {
        tunnel.visible = false
        continue
      }
      const edge = state.edge
      if (Math.abs(edge.distance - tunnel.userData.edge.distance) > 2) {
        tunnel.visible = false
        continue
      }
      const center = edge.sample(state.progress).center
      const tangent = edge.sample(state.progress).tangent
      tunnel.position.copy(center)
      tunnel.quaternion.setFromUnitVectors(new V(0, 0, -1), tangent)
    }
    const unit = (distance * 0.67) / innerHeight
    scene.fog.density = ride.cab ? 0.001 : 0.42 / distance
    thickness.value = Math.max(model ? 0.18 : 1.45, unit * (innerWidth < 721 ? 2.55 : 3.45))
    for (const l of lines) l.mesh.visible = l.visible
    map.visible = elements.roads.checked && camera.position.y > map.position.y && distance > 180
    map.material.color.setScalar(T.MathUtils.clamp((distance - 180) / 800, 0, 1))
    for (const part of parts) part.count = 0
    ctx.clearRect(0, 0, innerWidth, innerHeight)
    drawStations(unit)
    const count = drawTrains(active, seconds, unit)
    for (const part of parts) part.instanceMatrix.needsUpdate = true
    renderer.render(scene, camera)
    const showJunctions = camera.position.distanceTo(controls.target) < 6000
    for (const junction of junctionVisuals) junction.visible = showJunctions
    elements.north.style.transform = 'rotate(' + controls.getAzimuthalAngle() + 'rad)'
    const metres =
      [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].find((m) => m / unit >= 52) ?? 10000
    elements.scale.style.width = metres / unit + 'px'
    elements.scale.textContent = metres >= 1000 ? metres / 1000 + ' km' : metres + ' m'
    return count
  }
  function setFlat(value) {
    flat = value
    controls.enableRotate = !flat
    controls.mouseButtons.LEFT = flat ? T.MOUSE.PAN : T.MOUSE.ROTATE
    controls.touches.ONE = flat ? T.TOUCH.PAN : T.TOUCH.ROTATE
    elements.flat.classList.toggle('active', flat)
    elements.orbit.classList.toggle('active', !flat)
  }
  function fly(
    target,
    distance,
    azimuth = controls.getAzimuthalAngle(),
    tilt = flat ? 0.0001 : 0.87,
    duration = 0.95,
  ) {
    animation?.kill()
    const offset = new V().setFromSphericalCoords(distance, tilt, azimuth)
    const goal = target.clone().add(offset)
    animation = gsap.timeline({ defaults: { duration, ease: 'power3.inOut' } })
    animation.to(controls.target, { x: target.x, y: target.y, z: target.z }, 0)
    animation.to(camera.position, { x: goal.x, y: goal.y, z: goal.z }, 0)
  }
  controls.addEventListener('start', () => animation?.kill())
  function home(duration) {
    setFlat(false)
    const distance = Math.max(7750, 6800 / camera.aspect)
    fly(new V(innerWidth > 720 ? -550 : 0, -70, -130), distance, -0.28, 0.81, duration)
  }
  function clear() {
    ride.stop()
    if (model) {
      scene.remove(model)
      model.traverse((obj) => {
        obj.geometry?.dispose()
        obj.material?.dispose()
      })
      model = null
    }
    selected = null
    if (factor !== Number(elements.depth.value)) {
      factor = Number(elements.depth.value)
      map.scale.y = factor
      rebuild()
    }
  }
  function select(st, detail = false) {
    clear()
    selected = st
    if (detail) {
      setFlat(false)
      factor = 1
      map.scale.y = factor
      rebuild()
      model = cutaway(st, lines)
      scene.add(model)
    }
    const point = st.anchors[Object.keys(st.anchors).find((i) => lines[i].visible)].clone()
    point.y *= factor
    const shift = innerWidth > 720 ? 0.11 : 0
    if (detail) {
      const d = stationCameraDistance(camera.aspect, model.userData.cameraBounds, camera.fov)
      const angle = model.userData.angle
      fly(
        model.userData.target
          .clone()
          .add(
            new V(-d * shift, innerWidth < 721 ? d * 0.12 : 9, 0).applyAxisAngle(new V(0, 1, 0), angle),
          ),
        d,
        angle,
        0.98,
      )
    } else fly(point.clone().add(new V(-shift * 1500, 0, 0)), 1800)
  }
  function hit(event) {
    const d = (p) =>
      Math.hypot(Math.max(0, Math.abs(event.clientX - p.x) - (p.w ?? 0)), event.clientY - p.y)
    const train = trainHits.filter(p => d(p) < 10).sort((a,b) => d(a)-d(b))[0]
    return train ?? targets.filter((p) => d(p) < 16).sort((a, b) => d(a) - d(b))[0]?.st
  }
  let down
  renderer.domElement.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]))
  renderer.domElement.addEventListener('pointermove', (e) => {
    hover = e.buttons ? null : hit(e)
    renderer.domElement.style.cursor = hover ? 'pointer' : ''
  })
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || e.button || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return
    const st = hit(e)
    if (st?.trip) {
      const trip = st.trip
      animation?.kill()
      ride.start(trip.id)
      const destination = stations[trip.destination] ?? stations[trip.calls.at(-1)[0]]
      elements.rideName.textContent = lines[trip.line].name + ' → ' + destination.name
    } else if (st) elements.onStation(st)
  })
  function view(mode) {
    ride.stop()
    const d = controls.getDistance()
    if (mode === 'home') return home()
    if (mode === 'fit')
      return fly(new V(-3900, 0, -4200), Math.max(59000, 88000 / camera.aspect), 0, flat ? 0.0001 : 0.33)
    if (mode === 'flat' || mode === 'orbit') setFlat(mode === 'flat')
    const zoom = mode === 'plus' ? 0.62 : mode === 'minus' ? 1.6 : 1
    const angle = ['flat', 'north'].includes(mode) ? 0 : controls.getAzimuthalAngle()
    const tilt = flat ? 0.0001 : mode === 'orbit' ? 0.88 : controls.getPolarAngle()
    fly(controls.target.clone(), T.MathUtils.clamp(d * zoom, 42, 110000), angle, tilt, 0.52)
  }
  home(0)
  return { draw, select, view, clear }
}
