export function rideCamera(camera, controls) {
  let saved, id
  let cab = false
  function stop() {
    if (!saved) return
    camera.position.copy(saved.position)
    controls.target.copy(saved.target)
    controls.enabled = true
    cab = false
    saved = id = undefined
  }
  return {
    get id() { return id },
    get cab() { return cab },
    toggleCab() {
      if (saved) cab = !cab
    },
    start(trainId) {
      saved ??= {position: camera.position.clone(), target: controls.target.clone()}
      id = trainId
      controls.enabled = false
    },
    stop,
    update(trains) {
      if (!saved) return
      const train = trains.find(t => t.id === id)
      if (!train) return stop()
      if (cab) {
        const direction = train.frontTangent ?? train.tangent
        camera.position.copy(train.front)
        camera.position.y += 3
        camera.position.x -= direction.z * 2.5
        camera.position.z += direction.x * 2.5
        controls.target.copy(camera.position).addScaledVector(direction, 90)
        camera.lookAt(controls.target)
        return
      }
      controls.target.copy(train.center)
      camera.position.copy(train.center).addScaledVector(train.tangent, -195)
      camera.position.x += train.tangent.z * 105
      camera.position.z -= train.tangent.x * 105
      camera.position.y += 115
      camera.lookAt(controls.target)
    }
  }
}
