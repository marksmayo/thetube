import test from 'node:test'
import assert from 'node:assert/strict'
import { trainFeedStatus } from './train-status.js'

test('train status distinguishes timetable playback from current-time arrival feeds', () => {
  assert.equal(trainFeedStatus(false, 4, 11), 'timetable replay')
  assert.equal(trainFeedStatus(true, 4, 11), 'timetable positions · TfL arrivals 4/11 lines')
  assert.equal(trainFeedStatus(true, 0, 11), 'timetable positions · no fresh TfL arrivals')
  assert.equal(trainFeedStatus(true, 2, 11, false), 'TfL arrivals 2/11 lines · no timetable')
  assert.equal(trainFeedStatus(false, 0, 11, false), 'train data unavailable')
})
