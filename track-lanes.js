import * as T from 'three'

export function directionalTrackOffsets(tangent, separationM = 3.4) {
  const direction = new T.Vector3(tangent?.x ?? 0, 0, tangent?.z ?? 0)
  if (direction.lengthSq() < 1e-12) return [new T.Vector3(), new T.Vector3()]
  direction.normalize()
  const forward = new T.Vector3(-direction.z, 0, direction.x).multiplyScalar(separationM / 2)
  return [forward, forward.clone().negate()]
}
