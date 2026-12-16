export function trainFeedStatus(live, liveLines, lineCount) {
  if (!live) return 'timetable replay'
  return liveLines
    ? 'timetable positions · TfL arrivals ' + liveLines + '/' + lineCount + ' lines'
    : 'timetable positions · no fresh TfL arrivals'
}
