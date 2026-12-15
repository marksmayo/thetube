import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { rideCamera } from './ride.js'

test('cab view looks along the leading carriage and switches back to chase mode', () => {
  const camera = new PerspectiveCamera()
  const ride = rideCamera(camera, {target: new Vector3()})
  const tangent = new Vector3(0, 0, -1)
  const trains = [{id:'A', center:new Vector3(), tangent, front:new Vector3(0, 0, -60)}]
  ride.start('A')
  ride.toggleCab()
  ride.update(trains)
  assert.equal(camera.position.z, -60)
  assert.ok(camera.getWorldDirection(new Vector3()).dot(tangent) > .99)
  ride.toggleCab()
  ride.update(trains)
  assert.ok(camera.position.z > 0)
})

test('following a train tracks movement across feed refreshes and restores the previous view on exit', () => {
  const camera = new PerspectiveCamera()
  camera.position.set(10, 500, 1000)
  const controls = { target: new Vector3(), enabled: true }
  const ride = rideCamera(camera, controls)
  ride.start('victoria-123')
  const tangent = new Vector3(1, 0, 0)
  ride.update([{ id: 'victoria-123', center: new Vector3(40, 4, 0), tangent }])
  const previous = camera.position.clone()
  ride.update([{ id: 'victoria-124', center: new Vector3(), tangent },
    { id: 'victoria-123', center: new Vector3(60, 4, 0), tangent }])
  assert.equal(camera.position.x - previous.x, 20)
  assert.equal(controls.target.x, 60)
  ride.stop()
  assert.deepEqual(camera.position.toArray(), [10, 500, 1000])
  assert.equal(controls.target.length(), 0)
})
