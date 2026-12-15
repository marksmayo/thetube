export function buildTunnelSection(T, length) {
  const bore = new T.Mesh(
    new T.CylinderGeometry(5.1, 5.1, length, 24, 1, true),
    new T.MeshStandardMaterial({ color: 0x28384b, side: T.BackSide, roughness: 0.92 }),
  )
  bore.rotation.x = Math.PI / 2
  bore.position.z = -length / 2
  const group = new T.Group()
  group.add(bore)
  const lights = Math.max(2, Math.floor(length / 28))
  for (let index = 0; index <= lights; index++) {
    const light = new T.PointLight(0x94cfff, 8, 34)
    light.position.set(0, 3.6, -length * index / lights)
    group.add(light)
  }
  return group
}
