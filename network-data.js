const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

export function normalizeTrackSegment(points, start, end, tolerance = 250) {
  if (
    !Array.isArray(points) ||
    points.length < 2 ||
    !points.every((point) => Array.isArray(point) && point.length >= 2 && point.slice(0, 2).every(Number.isFinite))
  )
    return { points: [], estimated: true }
  const reversed = gap(points.at(-1), start) + gap(points[0], end) < gap(points[0], start) + gap(points.at(-1), end)
  const ordered = reversed ? [...points].reverse() : [...points]
  if (Math.max(gap(ordered[0], start), gap(ordered.at(-1), end)) > tolerance)
    return { points: [], estimated: true }
  return {
    points: [start, ...ordered.slice(1, -1), end],
    estimated: false,
  }
}

export function auditNetworkData(network, tolerance = 250) {
  let segmentCount = 0
  let estimatedSegments = 0
  let estimatedDepths = 0
  let invalidDepths = 0
  let missingStations = 0
  for (const station of Object.values(network.stations)) {
    for (const level of Object.values(station.levels ?? {})) {
      if (level[2]) estimatedDepths++
      if (!Number.isFinite(level[0]) || !Number.isFinite(level[1])) invalidDepths++
    }
  }
  for (const line of network.lines) {
    for (const [from, to, points] of line.segments) {
      segmentCount++
      const start = network.stations[from]?.pos
      const end = network.stations[to]?.pos
      if (!start || !end) {
        missingStations++
        estimatedSegments++
        continue
      }
      if (normalizeTrackSegment(points, start, end, tolerance).estimated) estimatedSegments++
    }
  }
  return { segmentCount, estimatedSegments, estimatedDepths, invalidDepths, missingStations }
}

export function networkConfidence(network, tolerance = 250) {
  const estimatedSegments = []
  const estimatedDepths = []
  for (const [stationId, station] of Object.entries(network.stations)) {
    for (const [lineIndex, level] of Object.entries(station.levels ?? {}))
      if (level[2]) estimatedDepths.push({ stationId, lineIndex: Number(lineIndex) })
  }
  for (const [lineIndex, line] of network.lines.entries()) {
    for (const [from, to, points] of line.segments) {
      const start = network.stations[from]?.pos
      const end = network.stations[to]?.pos
      if (!start || !end || normalizeTrackSegment(points, start, end, tolerance).estimated)
        estimatedSegments.push({ lineIndex, from, to })
    }
  }
  return { estimatedSegments, estimatedDepths }
}
