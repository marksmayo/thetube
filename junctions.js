export function junctionsForSegment(records, lineId, from, to) {
  return (records ?? [])
    .filter((record) => record.lineId === lineId && record.from === from && record.to === to)
    .sort((a, b) => a.progress - b.progress)
}
