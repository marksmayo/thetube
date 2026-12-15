export function rideCamera(camera, controls) {
  let saved, id
  function stop() {
    if (!saved) return
    camera.position.copy(saved.position)
    controls.target.copy(saved.target)
    controls.enabled = true
    saved = id = undefined
  }
  return {
    get id() { return id },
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
      controls.target.copy(train.center)
      camera.position.copy(train.center).addScaledVector(train.tangent, -195)
      camera.position.x += train.tangent.z * 105
      camera.position.z -= train.tangent.x * 105
      camera.position.y += 115
      camera.lookAt(controls.target)
    }
  }
}
