import * as T from 'three'

export function directionalTrackOffsets(tangent, separationM = 3.4) {
  const direction = new T.Vector3(tangent?.x ?? 0, 0, tangent?.z ?? 0)
  if (direction.lengthSq() < 1e-12) return [new T.Vector3(), new T.Vector3()]
  direction.normalize()
  const forward = new T.Vector3(-direction.z, 0, direction.x).multiplyScalar(separationM / 2)
  return [forward, forward.clone().negate()]
}

export function stationTrackSeparation(stationName, lineName, distanceAlong) {
  if (stationName !== 'Canary Wharf' || lineName !== 'Jubilee') return 3.4
  const progress = Math.max(0, Math.min(1, (distanceAlong - 65) / 120))
  return 10 + (3.4 - 10) * progress
}
