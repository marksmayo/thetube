import {
  createElement,
  Info,
  Maximize,
  Layers,
  House,
  Scan,
  Pause,
  Play,
  Search,
  ChevronDown,
  Plus,
  Minus,
  X,
  Eye,
  EyeOff,
} from 'lucide'
import { gsap } from 'gsap'
import { createScene } from './scene.js'
import { localTime, displayTime, service } from './services.js'
import { auditNetworkData } from './network-data.js'
import { trainFeedStatus } from './train-status.js'
import { loadAppData } from './app-data.js'

const el = Object.fromEntries([...document.querySelectorAll('[id]')].map((e) => [e.id, e]))
const search = document.querySelector('input[type=search]')
const dialog = document.querySelector('dialog')
const icons = {
  info: Info,
  full: Maximize,
  layers: Layers,
  home: House,
  fit: Scan,
  pause: Pause,
  search: Search,
  down: ChevronDown,
  plus: Plus,
  minus: Minus,
  close: X,
}
function icon(node, size = 19) {
  return createElement(node, { width: size, height: size, 'stroke-width': 1.8 })
}
document.querySelectorAll('[data-icon]').forEach((e) => {
  e.append(icon(icons[e.dataset.icon], e.dataset.icon === 'down' ? 15 : 19))
  if (e.title) e.setAttribute('aria-label', e.title)
})
el.help.onclick = el.credit.onclick = () => dialog.showModal()
el.dismiss.onclick = () => dialog.close()
el.full.onclick = () =>
  document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
el.layers.onclick = () => (el.settings.hidden = !el.settings.hidden)
el.closeLayers.onclick = () => (el.settings.hidden = true)
function collapse(hidden) {
  el.lines.hidden = hidden
  el.collapse.setAttribute('aria-expanded', !hidden)
}
el.collapse.onclick = () => collapse(!el.lines.hidden)
collapse(innerWidth < 721)
const swatch = (line) => '<span class="swatch" style="--line:' + line.color + '"></span>'
const normalize = (s) =>
  s
    .toLowerCase()
    .replaceAll('&', 'and')
    .replace(/[^a-z0-9]/g, '')

async function start() {
  const {
    network,
    city,
    terrain,
    junctions,
    timetable: schedule,
    cityUnavailable,
    timetableUnavailable,
    droppedStations,
    droppedSegments,
  } = await loadAppData()
  const quality = auditNetworkData(network)
  const mapped = quality.segmentCount - quality.estimatedSegments
  el.dataQuality.textContent = (cityUnavailable ? 'Street map data is unavailable; showing the rail network on a plain background. ' : '') +
    (timetableUnavailable ? 'Timetable data is unavailable; train movement will use fresh TfL predictions where available. ' : '') +
    (droppedStations || droppedSegments ? 'Skipped ' + droppedStations + ' invalid stations and ' + droppedSegments + ' incomplete links. ' : '') +
    mapped + ' of ' + quality.segmentCount + ' station links use mapped track geometry. ' +
    quality.estimatedSegments + ' links use approximate geometry where the source track does not join station coordinates. ' +
    quality.estimatedDepths + ' platform depths are marked approximate with ≈.'
  const { lines, stations } = network
  const scene = createScene(network, city, el, terrain, junctions)
  el.confidence.onchange = () => (el.confidenceLegend.hidden = !el.confidence.checked)
  const timetable = service(schedule, lines, stations)
  const time = { ...localTime(), live: true }
  let selected = null,
    inspect = false,
    playing = true,
    speed = 1
  function renderLines() {
    const visible = lines.filter((l) => l.visible)
    el.showAll.textContent = visible.length === lines.length ? 'Hide all' : 'Show all'
    el.lines.replaceChildren()
    for (const line of lines) {
      const row = document.createElement('div')
      row.className = 'line' + (line.visible ? '' : ' off')
      const isolate = document.createElement('button')
      isolate.innerHTML = swatch(line) + line.name
      const total = line.segments.reduce((sum, [a, b]) => sum + line.route(a, b).distance, 0)
      isolate.title = 'Isolate ' + line.name + ' · ' + (total / 1000).toFixed(1) + ' km of mapped links'
      isolate.onclick = () => {
        const reset = visible.length === 1 && line.visible
        lines.forEach((l) => (l.visible = reset || l === line))
        renderLines()
      }
      const toggle = document.createElement('button')
      toggle.title = (line.visible ? 'Hide ' : 'Show ') + line.name
      toggle.setAttribute('aria-label', toggle.title)
      toggle.append(icon(line.visible ? Eye : EyeOff, 17))
      toggle.onclick = () => {
        line.visible = !line.visible
        renderLines()
      }
      row.append(isolate, toggle)
      el.lines.append(row)
    }
  }
  el.showAll.onclick = () => {
    const all = lines.every((l) => l.visible)
    lines.forEach((l) => (l.visible = !all))
    renderLines()
  }
  renderLines()
  function scaleLabel() {
    el.factor.textContent = 'Depth ' + (inspect ? '1' : el.depth.value) + '×'
    el.depth.disabled = inspect
  }
  el.depth.onchange = () => {
    scene.clear()
    if (selected) scene.select(selected)
    scaleLabel()
  }
  function closeStation(reset = true) {
    selected = null
    inspect = false
    scene.clear()
    el.detail.hidden = true
    el.linePanel.hidden = false
    scaleLabel()
    if (reset) scene.view('home')
  }
  function stationBoard() {
    if (!selected) return
    const board = timetable.arrivals(selected.id, time)
    el.detail.querySelector('.board').innerHTML =
      board
        .map(
          (a) =>
            '<div class="row arrival"><span>' +
            swatch(lines[a.line]) +
            ' &nbsp;' +
            a.destination +
            '</span><strong>' +
            Math.ceil(a.wait / 60) +
            'm</strong></div>',
        )
        .join('') || '<small>No upcoming trains</small>'
  }
  function showStation(st, detail = false) {
    if (!Object.keys(st.levels).some((i) => lines[i].visible)) {
      lines.forEach((line) => (line.visible = true))
      renderLines()
    }
    selected = st
    inspect = detail
    search.value = ''
    search.blur()
    el.results.hidden = true
    el.linePanel.hidden = true
    el.detail.hidden = false
    el.detail.innerHTML =
      '<div class="row"><h2>' +
      st.name +
      '</h2><button title="Close station"></button></div><small>Zone ' +
      st.zone +
      ' · ' +
      (inspect ? (st.geometry?.features?.some((feature) => ['room', 'corridor', 'stairs', 'lift', 'gates', 'entrance'].includes(feature.kind)) ? 'Mapped station features' : 'Facility cutaway') : 'Platform depths') +
      '</small>'
    const close = el.detail.querySelector('button')
    close.append(icon(X))
    close.onclick = () => closeStation()
    for (const [id, [depth, height, estimated]] of Object.entries(st.levels)) {
      const line = lines[id]
      if (!line.visible) continue
      const distances = [...line.graph.get(st.id)].map(
        ([to, edge]) =>
          (edge.estimated ? '≈ ' : '') + Math.round(edge.distance) + ' m to ' + stations[to].name,
      )
      const p = document.createElement('div')
      p.className = 'platform'
      p.innerHTML =
        '<b>' +
        swatch(line) +
        line.name +
        '</b><p>' +
        (estimated ? '≈ ' : '') +
        Math.abs(depth) +
        ' m ' +
        (depth < 0 ? 'above' : 'below') +
        ' street · ' +
        height +
        ' m ASL<br>' +
        distances.join('<br>') +
        '</p>'
      el.detail.append(p)
    }
    if (st.facilities) {
      const inventory = document.createElement('section')
      inventory.className = 'station-inventory'
      const heading = document.createElement('h3')
      heading.textContent = 'Station facilities'
      inventory.append(heading)
      const types = [
        ['ticketHalls', 'Ticket halls'],
        ['entrances', 'Entrances'],
        ['barriers', 'Barrier lines'],
        ['stairs', 'Stairways'],
        ['escalators', 'Escalators'],
        ['lifts', 'Lifts'],
        ['rooms', 'Rooms and amenities'],
        ['amenities', 'Passenger amenities and room notes'],
      ]
      for (const [key, label] of types) {
        const records = (st.facilities[key] ?? []).filter((record) => record.name !== 'None')
        if (!records.length) continue
        const details = document.createElement('details')
        const summary = document.createElement('summary')
        summary.textContent = label + ' · ' + records.length
        details.append(summary)
        const list = document.createElement('ul')
        for (const record of records) {
          const item = document.createElement('li')
          const qualifiers = [record.type, record.direction, record.steps ? record.steps + ' steps' : '', record.widthM ? record.widthM + ' m wide' : '']
            .filter(Boolean)
          item.textContent = [record.name || record.location, record.type, ...qualifiers].filter(Boolean).join(' · ')
          list.append(item)
        }
        details.append(list)
        inventory.append(details)
      }
      const note = document.createElement('small')
      note.textContent = 'TfL facility survey records do not include coordinates or room dimensions; placement is illustrative. Passenger passages are schematic unless mapped indoor paths are available. Escalator endpoints use engineering records where available; ramp lengths are estimated unless measured.'
      inventory.append(note)
      if (Number.isFinite(st.escalatorProfile?.escalatorLengthM)) {
        const measured = document.createElement('small')
        measured.append('Measured escalator profile: ' + st.escalatorProfile.escalatorLengthM + ' m length and ' + st.escalatorProfile.escalatorVerticalRiseM + ' m vertical rise. ')
        const source = document.createElement('a')
        source.href = st.escalatorProfile.source
        source.target = '_blank'
        source.rel = 'noreferrer'
        source.textContent = 'View source'
        measured.append(source)
        inventory.append(measured)
      } else if (st.escalatorProfile?.escalatorBanks?.length) {
        const profile = document.createElement('small')
        const count = st.escalatorProfile.escalatorBanks.reduce((sum, bank) => sum + bank.count, 0)
        profile.append('Engineering layout: ' + st.escalatorProfile.escalatorBanks.length + ' banks / ' + count + ' escalators. Vertical rises are sourced; ramp lengths are inferred at 30°. ')
        const source = document.createElement('a')
        source.href = st.escalatorProfile.source
        source.target = '_blank'
        source.rel = 'noreferrer'
        source.textContent = 'View source'
        profile.append(source)
        inventory.append(profile)
      }
      if (st.geometry?.features?.length) {
        const mappedFeatures = document.createElement('details')
        const mappedSummary = document.createElement('summary')
        mappedSummary.textContent = 'Mapped indoor features · ' + st.geometry.features.length
        mappedFeatures.append(mappedSummary)
        const counts = new Map()
        for (const feature of st.geometry.features) counts.set(feature.kind, (counts.get(feature.kind) ?? 0) + 1)
        const featureList = document.createElement('ul')
        for (const [kind, count] of counts) {
          const item = document.createElement('li')
          item.textContent = kind[0].toUpperCase() + kind.slice(1) + ' · ' + count
          featureList.append(item)
        }
        mappedFeatures.append(featureList)
        inventory.append(mappedFeatures)
        const mapped = document.createElement('small')
        mapped.append('OpenStreetMap provides the mapped features. Room outlines follow mapped geometry; facility positions use schematic layouts because the TfL inventory has no coordinates. Floor heights are estimated. ')
        const source = document.createElement('a')
        source.href = st.geometry.source
        source.target = '_blank'
        source.rel = 'noreferrer'
        source.textContent = 'View mapped source'
        mapped.append(source)
        inventory.append(mapped)
      }
      el.detail.append(inventory)
    } else if (st.facilitySurveyAvailable === false) {
      const inventory = document.createElement('section')
      inventory.className = 'station-inventory'
      const note = document.createElement('small')
      note.textContent = 'No TfL facility survey record is available for this station. The basic cutaway is illustrative.'
      inventory.append(note)
      el.detail.append(inventory)
    }
    const inspectButton = document.createElement('button')
    inspectButton.id = 'inspect'
    inspectButton.textContent = detail ? 'Back to station' : 'View station in 3D'
    inspectButton.onclick = () => showStation(st, !inspect)
    el.detail.append(inspectButton)
    el.detail.insertAdjacentHTML('beforeend', '<h3>Next trains</h3><div class="board"></div>')
    stationBoard()
    scaleLabel()
    scene.select(st, detail)
    gsap.fromTo(el.detail, { x: -10, opacity: 0 }, { x: 0, opacity: 1, duration: 0.3 })
  }
  el.onStation = (st) => showStation(st)
  function results() {
    el.results.hidden = false
    el.results.replaceChildren()
    const term = normalize(search.value)
    const matches = Object.values(stations)
      .filter((st) => normalize(st.name).includes(term))
      .sort(
        (a, b) => normalize(a.name).indexOf(term) - normalize(b.name).indexOf(term) || a.rank - b.rank,
      )
    if (!matches.length) el.results.innerHTML = '<p>No matching stations</p>'
    for (const st of matches.slice(0, 12)) {
      const button = document.createElement('button')
      button.textContent = st.name
      button.onclick = () => showStation(st)
      el.results.append(button)
    }
  }
  search.oninput = search.onfocus = results
  search.onkeydown = (e) => {
    if (e.key === 'Enter') el.results.querySelector('button')?.click()
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      el.results.querySelector('button')?.focus()
    }
  }
  document.addEventListener('pointerdown', (e) => {
    if (!el.find.contains(e.target)) el.results.hidden = true
    if (!el.tools.contains(e.target)) el.settings.hidden = true
  })
  for (const id of ['north', 'plus', 'minus', 'fit', 'flat', 'orbit', 'home']) {
    el[id].onclick = () => {
      if (['home', 'fit'].includes(id) && selected) closeStation(false)
      scene.view(id)
    }
  }
  function transport() {
    el.play.replaceChildren(icon(playing ? Pause : Play, 18))
    el.play.title = playing ? 'Pause' : 'Play'
    el.play.setAttribute('aria-label', el.play.title)
    el.speed.textContent = speed + '×'
    el.now.classList.toggle('active', time.live)
    el.now.setAttribute('aria-pressed', time.live)
  }
  el.play.onclick = () => {
    time.live = false
    playing = !playing
    transport()
  }
  el.speed.onclick = () => {
    speed = { 1: 5, 5: 15, 15: 60, 60: 1 }[speed]
    time.live = false
    playing = true
    transport()
  }
  el.scrub.oninput = () => {
    time.live = false
    time.seconds = Number(el.scrub.value)
    transport()
  }
  el.now.onclick = () => {
    Object.assign(time, localTime(), { live: true })
    playing = true
    speed = 1
    transport()
  }
  document.addEventListener('keydown', (e) => {
    if (dialog.open) return
    if (e.key === 'Escape') {
      if (!el.results.hidden) {
        search.blur()
        el.results.hidden = true
      } else if (!el.settings.hidden) el.settings.hidden = true
      else if (selected) closeStation()
    }
    if (e.target === search) return
    if (e.key === '/') {
      e.preventDefault()
      search.focus()
    }
    if (e.code === 'Space' && e.target === document.body) {
      e.preventDefault()
      el.play.click()
    }
  })
  transport()
  el.loading.remove()
  let previous = performance.now(),
    lastUpdate = -1000
  function frame(ms) {
    const actual = localTime()
    if (time.live) Object.assign(time, actual)
    else if (playing) {
      time.seconds += ((ms - previous) * speed) / 1000
      if (time.seconds >= 86400) {
        time.day += 86400000 * Math.floor(time.seconds / 86400)
        time.seconds %= 86400
      }
    }
    previous = ms
    const count = scene.draw(timetable.update(time), time.seconds)
    if (ms - lastUpdate > 250) {
      lastUpdate = ms
      el.clock.textContent = displayTime(actual.seconds, true)
      el.simClock.textContent = displayTime(time.seconds)
      el.scrub.value = Math.floor(time.seconds)
      el.scrub.style.setProperty('--pct', time.seconds / 864 + '%')
      el.count.textContent =
        count + ' trains · ' + trainFeedStatus(time.live, timetable.live.size, lines.length, !timetableUnavailable)
      el.count.title =
        'Train positions are interpolated between stations. TfL arrival predictions are available on ' +
        (time.live ? timetable.live.size : 0) +
        ' of ' + lines.length + ' lines.'
      el.feed.textContent =
        'Published schedule ' +
        schedule.info.feed_version.split('_')[0] +
        '. Fresh TfL predictions on ' +
        timetable.live.size +
        ' of 11 lines. Lines without fresh predictions use the published timetable.'
      stationBoard()
    }
    requestAnimationFrame(frame)
  }
  frame(previous)
}

start().catch((error) => {
  console.error(error)
  if (el.loading.isConnected) {
    const retry = document.createElement('button')
    retry.textContent = 'Retry'
    retry.onclick = () => {
      el.loading.textContent = 'Mapping the Underground…'
      start().catch((nextError) => {
        console.error(nextError)
        el.loading.firstChild.textContent = 'Could not load the map data. ' + nextError.message + ' '
      })
    }
    el.loading.replaceChildren(document.createTextNode('Could not load the map data. ' + error.message + ' '), retry)
  }
})
