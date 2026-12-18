export function stationCameraDistance(aspect, bounds, verticalFovDeg = 37) {
  const width = Math.hypot(Number(bounds?.[0]) || 0, Number(bounds?.[2]) || 0)
  const height = Math.max(1, Number(bounds?.[1]) || 1)
  const ratio = Math.max(0.35, Number(aspect) || 1)
  const halfVerticalFov = (verticalFovDeg * Math.PI) / 360
  const halfHorizontalFov = Math.atan(Math.tan(halfVerticalFov) * ratio)
  const fitWidth = width / (2 * Math.tan(halfHorizontalFov))
  const fitHeight = height / (2 * Math.tan(halfVerticalFov))
  return Math.max(145, Math.max(fitWidth, fitHeight) * 1.12)
}
