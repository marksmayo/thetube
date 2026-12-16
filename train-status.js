export function trainFeedStatus(live, liveLines, lineCount, scheduleAvailable = true) {
  if (!scheduleAvailable)
    return liveLines ? 'TfL arrivals ' + liveLines + '/' + lineCount + ' lines · no timetable' : 'train data unavailable'
  if (!live) return 'timetable replay'
  return liveLines
    ? 'timetable positions · TfL arrivals ' + liveLines + '/' + lineCount + ' lines'
    : 'timetable positions · no fresh TfL arrivals'
}
