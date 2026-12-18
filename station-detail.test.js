import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { loadAppData } from './app-data.js'
import { cutaway, mappedStationInterior, platformLayout, platformNumberRecords, stationAccess, stationDetail } from './station.js'

const facilityData = JSON.parse(readFileSync(new URL('./public/station-facilities.json', import.meta.url)))
const platformData = JSON.parse(readFileSync(new URL('./public/station-platforms.json', import.meta.url)))
const publicData = Object.fromEntries(
  ['network', 'city', 'timetable', 'station-facilities', 'station-geometry', 'station-engineering', 'station-platforms'].map((name) => [
    name,
    JSON.parse(readFileSync(new URL('./public/' + name + '.json', import.meta.url))),
  ]),
)

test('platform number records map surveyed line, direction and number without duplicates', () => {
  const station = {
    facilities: {
      rooms: [
        { name: 'Northern Northbound (Platform 1)' },
        { name: 'Northern Southbound (Platform 2)' },
      ],
      amenities: [
        { location: 'Northern Northbound (Platform 1)' },
        { location: 'District and Piccadilly Eastbound (Platform 3)' },
        { location: 'Unstructured platform area' },
      ],
    },
  }
  const lines = [
    { name: 'Northern', index: 0 },
    { name: 'District', index: 1 },
    { name: 'Piccadilly', index: 2 },
  ]
  assert.deepEqual(platformNumberRecords(station, lines), [
    { lineIndex: 0, direction: 'Northbound', number: '1' },
    { lineIndex: 0, direction: 'Southbound', number: '2' },
    { lineIndex: 1, direction: 'Eastbound', number: '3' },
    { lineIndex: 2, direction: 'Eastbound', number: '3' },
  ])
})

test('TfL detailed platform records take precedence and map by line id', () => {
  const station = {
    platforms: [
      { lineId: 'district', direction: 'Eastbound', number: '1', platformId: 'east' },
      { lineId: 'district', direction: 'Westbound', number: '2', platformId: 'west' },
      { lineId: 'victoria', direction: 'Northbound', number: '9', platformId: 'other-line' },
    ],
    facilities: { rooms: [{ name: 'District Eastbound (Platform 7)' }] },
  }
  const lines = [{ id: 'district', name: 'District', index: 3 }]
  assert.deepEqual(platformNumberRecords(station, lines), [
    { lineIndex: 3, direction: 'Eastbound', number: '1' },
    { lineIndex: 3, direction: 'Westbound', number: '2' },
  ])
})

test('TfL public platform feed covers East Putney, Waterloo and Piccadilly Circus', () => {
  const lines = publicData.network.lines.map((line, index) => ({ ...line, index }))
  const read = (stationId) => platformNumberRecords(
    { platforms: platformData.stations[stationId] ?? [] },
    lines,
  ).map((record) => ({
    lineId: lines[record.lineIndex].id,
    direction: record.direction,
    number: record.number,
  }))
  const eastPutney = read('940GZZLUEPY')
  assert.deepEqual(eastPutney, [
    { lineId: 'district', direction: 'Eastbound', number: '1' },
    { lineId: 'district', direction: 'Westbound', number: '2' },
  ])
  const waterloo = read('940GZZLUWLO')
  assert.ok(waterloo.some((item) => item.lineId === 'bakerloo' && item.direction === 'Northbound' && item.number === '3'))
  assert.ok(waterloo.some((item) => item.lineId === 'jubilee' && item.direction === 'Eastbound' && item.number === '6'))
  assert.ok(waterloo.some((item) => item.lineId === 'waterloo-city' && item.direction === 'Westbound' && item.number === '26'))
  const piccadillyCircus = read('940GZZLUPCC')
  assert.ok(piccadillyCircus.some((item) => item.lineId === 'bakerloo' && item.direction === 'Northbound' && item.number === '1'))
  assert.ok(piccadillyCircus.some((item) => item.lineId === 'piccadilly' && item.direction === 'Westbound' && item.number === '4'))
})

test('Waterloo ticket gate inventory is not misread as a fourth ticket hall', async () => {
  const { network } = await loadAppData(async (url) => ({ ok: true, json: async () => publicData[url.slice(1, -5)] }))
  const station = Object.values(network.stations).find((item) => item.name === 'Waterloo')
  assert.equal(station.facilities.ticketHalls.length, 3)
  assert.ok(station.facilities.barriers.some((item) => /ticket gate.*bakerloo/i.test(item.name)))
})

test('surveyed northbound and southbound platform numbers label their matching tracks', () => {
  const station = {
    id: 'woodside-park',
    name: 'Woodside Park',
    anchors: { 0: new T.Vector3() },
    levels: { 0: [6, 0] },
    facilities: facilityData.stations['Woodside Park'],
  }
  const line = {
    name: 'Northern',
    index: 0,
    color: '#5362ff',
    visible: true,
    graph: new Map([
      ['woodside-park', new Map([
        ['north', { sample: () => ({ tangent: new T.Vector3(0, 0, -1) }) }],
        ['south', { sample: () => ({ tangent: new T.Vector3(0, 0, 1) }) }],
      ])],
    ]),
  }
  const model = cutaway(station, [line])
  assert.deepEqual(model.userData.platformGroups[0].numberedSides, {
    '-1': { Southbound: ['2'] },
    '1': { Northbound: ['1'] },
  })
  assert.ok(model.userData.labels.some((label) => label.text === 'Northbound · Platform 1'))
  assert.ok(model.userData.labels.some((label) => label.text === 'Southbound · Platform 2'))
})
test('station model includes a distinct platform hall, concourse and access escalator', () => {
  const station = {
    id: 'central',
    name: 'Central',
    anchors: { 0: new T.Vector3() },
    levels: { 0: [24, 0, false] },
  }
  const line = {
    name: 'Victoria',
    color: '#159bdb',
    visible: true,
    graph: new Map([
      ['central', new Map([['next', { sample: () => ({ center: new T.Vector3(1, 0, 0) }) }]])],
    ]),
  }
  const result = stationDetail(station, [line])
  assert.ok(result.userData.platformCount > 0)
  assert.ok(result.userData.escalatorCount > 0)
  assert.ok(result.userData.stairCount > 0)
  assert.ok(result.userData.concourse)
  assert.ok(result.userData.concourse.children.length > 0)
})

test('station access and facility layout rotate to follow its actual platform heading', () => {
  const heading = new T.Vector3(0.6, 0, 0.8).normalize()
  const station = { id: 'angled', name: 'Angled', anchors: { 0: new T.Vector3() }, levels: { 0: [18, 0, false] } }
  const line = { name: 'Jubilee', index: 0, color: '#a50068', visible: true,
    graph: new Map([['angled', new Map([
      ['one', { sample: () => ({ tangent: heading.clone() }) }],
      ['two', { sample: () => ({ tangent: heading.clone().negate() }) }],
    ])]]) }
  const model = stationDetail(station, [line])
  const expected = Math.atan2(-heading.z, heading.x)
  assert.ok(Math.abs(model.rotation.y - expected) < 1e-9)
})

test('Waterloo style multilevel stations connect every platform to the shared passenger passage', () => {
  const station = {
    id: 'waterloo', name: 'Waterloo', anchors: {
      0: new T.Vector3(0, -10, 12), 1: new T.Vector3(15, -20, 0),
    }, levels: { 0: [12, -10, false], 1: [22, -20, false] },
    facilities: { ticketHalls: [{ name: 'Main Hall' }, { name: 'Waterloo Road' }, { name: 'York Road' }] },
  }
  const line = (index, name, tangent) => ({ index, name, color: '#ffffff', visible: true,
    graph: new Map([['waterloo', new Map([['next', { sample: () => ({ tangent }) }]])]]) })
  const model = stationDetail(station, [line(0, 'Bakerloo', new T.Vector3(1, 0, 0)), line(1, 'Jubilee', new T.Vector3(1, 0, 0))])
  const routes = model.userData.walkwayRoutes
  assert.equal(routes.length, 2)
  assert.deepEqual(routes.map((route) => route.line), ['Bakerloo', 'Jubilee'])
  assert.ok(routes[0].platform.distanceTo(routes[1].platform) > 10, 'walkways start from their own mapped line anchors')
  for (const route of routes) {
    assert.ok(route.platform.distanceTo(route.passage) > 0)
    assert.equal(route.estimated, true)
    assert.ok(route.passage.distanceTo(route.access) < 1e-8)
    assert.ok(Math.abs(route.access.x - (model.userData.accessPath.end.x - 9)) < 1e-9)
    assert.ok(Math.abs(route.access.z - (model.userData.accessPath.start.z - 7)) < 1e-9)
  }
  const walkways = model.children.find((child) => child.userData.kind === 'passengerWalkways')
  assert.equal(walkways.children.length, routes.length)
  for (const passage of walkways.children) {
    const floor = passage.children[0]
    const direction = new T.Vector3(1, 0, 0).applyQuaternion(floor.quaternion)
    const routeDirection = floor.userData.route.passage.clone().sub(floor.userData.route.platform).normalize()
    assert.ok(direction.dot(routeDirection) > 0.999)
    assert.equal(floor.geometry.parameters.depth, 2.6)
  }
})

test('Waterloo passages reach the surveyed ticket hall level and station fixtures rest on that floor', () => {
  const station = {
    id: 'waterloo', name: 'Waterloo', anchors: { 0: new T.Vector3(0, -20, 0) },
    levels: { 0: [30, -20, false] },
    escalatorProfile: { ticketHallDepthsM: [7.28] },
    facilities: {
      ticketHalls: [{ name: 'Main underground ticket hall' }],
      barriers: [{ name: 'Main ticket gates' }],
      entrances: [{ name: 'Main concourse entrance' }],
    },
  }
  const line = {
    index: 0, name: 'Jubilee', color: '#a50068', visible: true,
    graph: new Map([['waterloo', new Map([['next', { sample: () => ({ tangent: new T.Vector3(1, 0, 0) }) }]])]]),
  }
  const model = stationDetail(station, [line])
  const expectedHallFloor = model.userData.accessPath.end.y - 7.28
  assert.equal(model.userData.walkwayRoutes[0].passage.y, expectedHallFloor)
  const barrier = model.userData.facilityObjects.find((object) => object.userData.kind === 'barrierLine')
  const entrance = model.userData.facilityObjects.find((object) => object.userData.kind === 'entrance')
  assert.ok(Math.abs(barrier.children[0].position.y - (expectedHallFloor + 0.55)) < 1e-9)
  assert.ok(Math.abs(entrance.children[0].position.y - (expectedHallFloor + 1.4)) < 1e-9)
})

test('mapped station interior renders sourced room, passage, stairs, lift, gate and entrance geometry', () => {
  const station = {
    name: 'Example',
    pos: [100, 200],
    levels: { 0: [20, 0, false] },
    geometry: {
      features: [
        { kind: 'room', name: 'Ticket Hall', level: '-1', points: [[-4, -3], [4, -3], [4, 3], [-4, 3], [-4, -3]] },
        { kind: 'corridor', level: '-1', points: [[-4, 0], [0, 0], [4, 0]] },
        { kind: 'stairs', level: '-1;0', steps: '12', points: [[0, 0], [0, 8]] },
        { kind: 'lift', level: '-1', points: [[2, 2]] },
        { kind: 'gates', level: '-1', points: [[-2, 0], [2, 0]] },
        { kind: 'entrance', level: '0', points: [[0, 8]] },
      ],
    },
  }
  const model = mappedStationInterior(station)
  assert.deepEqual(model.userData.featureCounts, { room: 1, corridor: 1, stairs: 1, lift: 1, gates: 1, entrance: 1 })
  assert.deepEqual(model.userData.sourceFeatureCounts, { room: 1, corridor: 1, stairs: 1, lift: 1, gates: 1, entrance: 1 })
  assert.ok(model.children.length >= 8)
})

test('cutaway includes mapped corridors even when no room outline is mapped', () => {
  const station = {
    id: 'passage-only', name: 'Passage Only', pos: [0, 0],
    anchors: { 0: new T.Vector3() }, levels: { 0: [12, 0, false] },
    geometry: { features: [{ kind: 'corridor', level: '-1', points: [[-4, 0], [4, 0]] }] },
  }
  const edge = { sample: () => ({ tangent: new T.Vector3(1, 0, 0), center: new T.Vector3() }) }
  const line = { index: 0, name: 'Victoria', color: '#159bdb', visible: true,
    graph: new Map([['passage-only', new Map([['next', edge]])]]) }
  const model = cutaway(station, [line])
  assert.ok(model.children.some((child) => child.userData.mapped))
  assert.equal(model.children.find((child) => child.userData.mapped).userData.featureCounts.corridor, 1)
})

test('Canary Wharf models one island platform between the Jubilee tracks', () => {
  const layout = platformLayout(10, 0.65, 6, 2.7, true)
  assert.deepEqual(layout.trackCenters, [-5, 5])
  assert.deepEqual(layout.platformCenters, [0])
  assert.equal(layout.island, true)
  for (const side of [-1, 1]) {
    const trackCenter = side * 5
    const trackInnerEdge = trackCenter - side * (layout.trackWidth / 2)
    const platformEdge = side * (layout.platformWidth / 2)
    assert.ok(Math.abs(Math.abs(trackInnerEdge - platformEdge) - layout.clearance) < 1e-9)
  }
  const station = { id: 'canary', name: 'Canary Wharf', anchors: { 5: new T.Vector3() }, levels: { 5: [18.6, -10, false] },
    platforms: [{ lineId: 'jubilee', direction: 'Eastbound', number: '1' }] }
  const line = { id: 'jubilee', index: 5, name: 'Jubilee', color: '#a50068', visible: true,
    graph: new Map([['canary', new Map([
      ['west', { sample: () => ({ tangent: new T.Vector3(-1, 0, 0) }) }],
      ['east', { sample: () => ({ tangent: new T.Vector3(1, 0, 0) }) }],
    ])]]) }
  const model = cutaway(station, [line])
  assert.equal(model.userData.platformGroups[0].layout.island, true)
  assert.ok(model.userData.target?.toArray().every(Number.isFinite))
  assert.ok(model.userData.cameraBounds?.every((value) => value > 0))
})

test('cutaway represents every surveyed hall, gate line, stairway, escalator, lift and entrance', () => {
  const station = {
    id: 'hub',
    name: 'Hub',
    anchors: { 0: new T.Vector3() },
    levels: { 0: [24, 0, false] },
    facilities: {
      ticketHalls: [{ name: 'North Hall' }, { name: 'South Hall' }],
      barriers: [{ name: 'Main gate line' }],
      stairs: [{ name: 'Stairs A', steps: 18 }, { name: 'Stairs B', steps: 24 }],
      escalators: [{ name: 'Escalator A' }, { name: 'Escalator B' }, { name: 'Escalator C' }],
      lifts: [{ name: 'Lift 1', internalWidthM: 1.4, depthM: 2.1 }],
      entrances: [{ name: 'North entrance' }, { name: 'South entrance' }],
    },
  }
  const lines = [{
    index: 0,
    name: 'Victoria',
    color: '#159bdb',
    visible: true,
    graph: new Map([['hub', new Map([['next', { sample: () => ({ tangent: new T.Vector3(1, 0, 0) }) }]])]]),
  }]
  const model = stationDetail(station, lines)
  assert.deepEqual(model.userData.facilityCounts, {
    ticketHalls: 2, barriers: 1, stairs: 2, escalators: 3, lifts: 1, entrances: 2,
  })
  assert.equal(model.userData.facilityObjects.length, 11)
})

test('Angel escalators span the surveyed route from platform to ticket hall in the recorded direction', () => {
  const station = {
    id: 'angel',
    name: 'Angel',
    anchors: { 7: new T.Vector3(0, -6, 0) },
    levels: { 7: [35.6, -6, false] },
    facilities: facilityData.stations.Angel,
    escalatorProfile: { escalatorLengthM: 60, escalatorVerticalRiseM: 27.5 },
  }
  const line = {
    index: 7,
    name: 'Northern',
    color: '#111111',
    visible: true,
    graph: new Map([['angel', new Map([['next', { sample: () => ({ tangent: new T.Vector3(1, 0, 0) }) }]])]]),
  }
  const model = stationDetail(station, [line])
  const escalators = model.userData.facilityObjects.filter((object) => object.userData.kind === 'escalator')

  assert.equal(escalators.length, 2)
  for (const escalator of escalators) {
    const { route } = escalator.userData
    assert.equal(route.lengthM, 60)
    assert.equal(route.verticalRiseM, 27.5)
    assert.equal(route.travelFrom, 'ticketHall')
    assert.equal(route.travelTo, 'platform')
    assert.ok(route.platform.y < route.ticketHall.y)
    assert.ok(Math.abs(route.platform.distanceTo(route.ticketHall) - 60) < 0.01)
    assert.ok(Math.abs(route.ticketHall.x - model.userData.accessPath.end.x) < 0.01)
    assert.ok(Math.abs(route.ticketHall.y - model.userData.accessPath.end.y) < 0.01)
    assert.ok(Math.abs(route.ticketHall.z - model.userData.accessPath.end.z) <= 1.1)
  }
})

test('every surveyed escalator spans its station access route and follows its recorded direction', async () => {
  const { network } = await loadAppData(async (url) => ({ ok: true, json: async () => publicData[url.slice(1, -5)] }))
  let escalatorTotal = 0
  for (const [id, station] of Object.entries(network.stations)) {
    station.id = id
    const records = (station.facilities?.escalators ?? []).filter((record) => record.name && record.name !== 'None')
    if (!records.length) continue
    if (station.escalatorProfile?.escalatorBanks?.length) continue
    const index = Number(Object.keys(station.levels).sort((a, b) => station.levels[b][0] - station.levels[a][0])[0])
    station.anchors = { [index]: new T.Vector3(0, station.levels[index][1], 0) }
    const line = {
      index,
      name: 'Test line',
      color: '#ffffff',
      visible: true,
      graph: new Map([[id, new Map([['next', { sample: () => ({ tangent: new T.Vector3(1, 0, 0) }) }]])]]),
    }
    const model = stationDetail(station, [line])
    const objects = model.userData.facilityObjects.filter((object) => object.userData.kind === 'escalator')
    const access = stationAccess(station.levels[index][0], station.escalatorProfile)
    assert.equal(objects.length, records.length, station.name)
    for (const escalator of objects) {
      const { route } = escalator.userData
      const record = records.find((item) => item.name === escalator.userData.name)
      assert.ok(route, station.name + ' route')
      assert.equal(route.estimated, !station.escalatorProfile, station.name + ' dimension confidence')
      assert.ok(Math.abs(route.lengthM - route.platform.distanceTo(route.ticketHall)) < 0.01, station.name + ' length')
      assert.ok(Math.abs(route.ticketHall.x - access.end.x) < 0.01, station.name + ' ticket hall x')
      assert.ok(Math.abs(route.ticketHall.y - access.end.y) < 0.01, station.name + ' ticket hall y')
      const deck = escalator.children.find((child) => child.userData.part === 'deck')
      assert.ok(deck, station.name + ' deck')
      assert.ok(Math.abs(deck.geometry.parameters.width - route.lengthM) < 0.01, station.name + ' deck length')
      assert.ok(Math.abs(deck.rotation.z - Math.atan2(route.verticalRiseM, route.ticketHall.x - route.platform.x)) < 0.001, station.name + ' slope')
      assert.equal(route.travelFrom, record.direction === 'Down' ? 'ticketHall' : 'platform', station.name + ' direction')
      assert.equal(route.travelTo, record.direction === 'Down' ? 'platform' : 'ticketHall', station.name + ' direction')
      escalatorTotal++
    }
  }
  assert.ok(escalatorTotal > 200)
})

test('Waterloo escalator banks connect their named intermediate and line levels', async () => {
  const { network } = await loadAppData(async (url) => ({ ok: true, json: async () => publicData[url.slice(1, -5)] }))
  const [id, station] = Object.entries(network.stations).find(([, item]) => item.name === 'Waterloo')
  station.id = id
  station.anchors = { 5: new T.Vector3(0, station.levels[5][1], 0) }
  const line = {
    index: 5,
    name: 'Jubilee',
    color: '#a50068',
    visible: true,
    graph: new Map([[id, new Map([['next', { sample: () => ({ tangent: new T.Vector3(1, 0, 0) }) }]])]]),
  }
  const model = stationDetail(station, [line])
  const banks = model.userData.facilityObjects.filter((object) => object.userData.kind === 'escalatorBank')

  assert.equal(banks.length, 8)
  assert.equal(banks.reduce((sum, bank) => sum + bank.userData.count, 0), 24)
  assert.equal(model.userData.modelledEscalatorCount, 24)
  for (const bank of banks) {
    const profile = station.escalatorProfile.escalatorBanks.find((item) => item.name === bank.userData.name)
    assert.ok(profile, bank.userData.name + ' engineering profile')
    assert.equal(bank.userData.count, profile.count, bank.userData.name + ' count')
    assert.equal(bank.userData.route.from, profile.from, bank.userData.name + ' upper landing')
    assert.equal(bank.userData.route.to, profile.to, bank.userData.name + ' lower landing')
    assert.equal(bank.userData.route.verticalRiseM, profile.verticalRiseM, bank.userData.name + ' rise')
    assert.ok(Math.abs(bank.userData.route.top.y - bank.userData.route.bottom.y - profile.verticalRiseM) < 0.01)
    assert.ok(Math.abs(bank.userData.route.top.distanceTo(bank.userData.route.bottom) - bank.userData.route.lengthM) < 0.01)
    assert.equal(bank.children.filter((child) => child.userData.part === 'deck').length, profile.count)
  }
  const jubileeWest = banks.find((bank) => bank.userData.name === 'E19–21')
  assert.ok(jubileeWest)
  assert.equal(jubileeWest.userData.route.from, 'East intermediate level')
  assert.equal(jubileeWest.userData.route.to, 'Jubilee Line west end')
  assert.equal(jubileeWest.userData.route.verticalRiseM, 10.83)
  assert.equal(jubileeWest.userData.route.lengthM, 21.66)
  assert.equal(jubileeWest.userData.route.estimatedLength, true)
  assert.ok(jubileeWest.userData.route.top.y > jubileeWest.userData.route.bottom.y)
  assert.ok(Math.abs(jubileeWest.userData.route.top.distanceTo(jubileeWest.userData.route.bottom) - 21.66) < 0.01)
  assert.equal(jubileeWest.children.filter((child) => child.userData.part === 'deck').length, 3)
})
