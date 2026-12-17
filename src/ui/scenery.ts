/** A street corner and park around the building. Only for looks: nothing here can be hit. */
import * as THREE from 'three'
import type { Building } from '../sim/building'
import { GROUND } from './haze'

const ROAD = 9
const WALK = 2.6

/** Seeded, so the park looks the same every time. */
function random(seed: number): () => number {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
}

export function disposeGroup(g: THREE.Object3D): void {
  g.traverse((o) => {
    const m = o as THREE.Mesh
    m.geometry?.dispose()
    for (const x of m.material ? [m.material].flat() : []) {
      ;(x as THREE.MeshBasicMaterial).map?.dispose()
      x.dispose()
    }
    if (o instanceof THREE.InstancedMesh) o.dispose()
  })
}

type Place = { x: number; y: number; z: number; sx?: number; sy?: number; sz?: number; turn?: number; color?: number }

export function buildScenery(b: Building): THREE.Group {
  const g = new THREE.Group()
  const rand = random(11)
  const W = b.width / 2
  const D = b.depth / 2
  const plaza = 1.5 + 8.5 * Math.max(1, b.width / 40)

  // Flat layers are painted in order without depth, so they cannot flicker against each other from far away.
  let layer = -30
  const flat = (geo: THREE.BufferGeometry, color: number, x: number, z: number, roughness = 1) => {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness, depthWrite: false, envMapIntensity: roughness < 0.5 ? 1.5 : 0.3 }))
    m.rotation.x = -Math.PI / 2
    m.position.set(x, 0, z)
    m.receiveShadow = true
    m.renderOrder = layer++
    g.add(m)
    return m
  }
  const rect = (w: number, d: number) => new THREE.PlaneGeometry(w, d)

  flat(new THREE.CircleGeometry(GROUND, 64), 0x66793f, 0, 0)

  const roadZ = D + plaza + WALK + ROAD / 2
  const roadX = -(W + plaza + WALK + ROAD / 2)
  const pond = { x: W + plaza + 26, z: -(D + 10), r: 15 }

  // Park path: from the plaza round the pond.
  flat(new THREE.CircleGeometry(pond.r + 5, 48), 0xbdb08f, pond.x, pond.z)
  flat(rect(pond.x - W, 3), 0xbdb08f, (pond.x + W) / 2, -D + 2)
  flat(new THREE.CircleGeometry(pond.r + 2, 48), 0x71864a, pond.x, pond.z)
  flat(new THREE.CircleGeometry(pond.r, 48), 0x3f6f86, pond.x, pond.z, 0.12)

  const LONG = GROUND * 2
  flat(rect(LONG, ROAD + 2 * WALK), 0xa5a39b, 0, roadZ)
  flat(rect(ROAD + 2 * WALK, LONG), 0xa5a39b, roadX, 0)
  flat(rect(2 * (W + plaza), 2 * (D + plaza)), 0xa9a69c, 0, 0)
  flat(rect(LONG, ROAD), 0x45494c, 0, roadZ)
  flat(rect(ROAD, LONG), 0x45494c, roadX, 0)

  const many = (geo: THREE.BufferGeometry, places: Place[], opts: THREE.MeshStandardMaterialParameters = {}, order = 0): void => {
    if (!places.length) return
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.9, ...opts }), places.length)
    const o = new THREE.Object3D()
    const c = new THREE.Color()
    places.forEach((p, i) => {
      o.position.set(p.x, p.y, p.z)
      o.rotation.y = p.turn ?? 0
      o.scale.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1)
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
      mesh.setColorAt(i, c.setHex(p.color ?? 0xffffff))
    })
    mesh.castShadow = order === 0
    mesh.receiveShadow = true
    mesh.renderOrder = order
    g.add(mesh)
  }

  const lines: Place[] = []
  for (let k = -300; k <= 300; k += 6) {
    if (Math.abs(k - roadX) > ROAD) lines.push({ x: k, y: 0, z: roadZ, sx: 2.6, sz: 0.16 })
    if (Math.abs(k - roadZ) > ROAD) lines.push({ x: roadX, y: 0, z: k, sx: 0.16, sz: 2.6 })
  }
  for (let k = -3.6; k <= 3.6; k += 1.2) {
    lines.push({ x: roadX + ROAD / 2 + 2, y: 0, z: roadZ + k, sx: 2.8, sz: 0.55 })
    lines.push({ x: roadX + k, y: 0, z: roadZ - ROAD / 2 - 2, sx: 0.55, sz: 2.8 })
  }
  const line = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  many(line, lines, { color: 0xe9e7df, depthWrite: false }, layer++)

  // Unseen, but hides whatever is below ground now that the painted layers have no depth.
  const floor = new THREE.Mesh(new THREE.CircleGeometry(GROUND, 64), new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 }))
  floor.rotation.x = -Math.PI / 2
  floor.renderOrder = -1
  g.add(floor)

  // Leave clear runs straight out from each face for things on their way in.
  const clear = (x: number, z: number, gap: number) =>
    !(Math.abs(x) < W + plaza + gap && Math.abs(z) < D + plaza + gap) &&
    Math.abs(z - roadZ) > ROAD / 2 + WALK + gap && Math.abs(x - roadX) > ROAD / 2 + WALK + gap &&
    Math.hypot(x - pond.x, z - pond.z) > pond.r + 5 + gap &&
    !(Math.abs(z + D - 2) < 2 + gap && x > 0 && x < pond.x) &&
    !(Math.abs(x) < W + 4 && Math.abs(z) < D + 95) && !(Math.abs(z) < D + 4 && Math.abs(x) < W + 95)

  const trees: { x: number; z: number; h: number }[] = []
  const spread = Math.max(W, D) + plaza + 120
  for (let i = 0; i < 1500 && trees.length < 190; i++) {
    const x = (rand() * 2 - 1) * spread
    const z = (rand() * 2 - 1) * spread
    if (clear(x, z, 2.5) && trees.every((t) => Math.hypot(t.x - x, t.z - z) > 5)) trees.push({ x, z, h: 5 + rand() * 5 })
  }
  for (let k = -240; k <= 240; k += 13) {
    if (Math.abs(k) > W + 5 && Math.abs(k - roadX) > 13) trees.push({ x: k, z: roadZ + ROAD / 2 + 1.5, h: 6 })
    if (Math.abs(k) > D + 5 && Math.abs(k - roadZ) > 13) trees.push({ x: roadX - ROAD / 2 - 1.5, z: k, h: 6 })
  }
  const greens = [0x4d6b32, 0x5b7a38, 0x6b8440, 0x46622f]
  const round = trees.filter((_, i) => i % 4)
  const pines = trees.filter((_, i) => i % 4 === 0)
  many(new THREE.CylinderGeometry(0.14, 0.2, 1, 6), trees.map((t) => ({ x: t.x, y: t.h * 0.2, z: t.z, sx: t.h / 7, sy: t.h * 0.4, sz: t.h / 7 })), { color: 0x6b5138 })
  const leaf = new THREE.IcosahedronGeometry(1, 1)
  many(leaf, round.flatMap((t) => {
    const color = greens[Math.floor(rand() * 4)]
    const s = t.h * 0.3
    const a = rand() * 6
    return [
      { x: t.x, y: t.h * 0.62, z: t.z, sx: s, sy: s * 1.05, sz: s, turn: a, color },
      { x: t.x + Math.cos(a) * s * 0.55, y: t.h * 0.5, z: t.z + Math.sin(a) * s * 0.55, sx: s * 0.7, sy: s * 0.65, sz: s * 0.7, color },
    ]
  }), { flatShading: true })
  many(new THREE.ConeGeometry(1, 1, 8), pines.flatMap((t) => [0, 1].map((k) => ({ x: t.x, y: t.h * (0.48 + k * 0.28), z: t.z, sx: t.h * (0.24 - k * 0.07), sy: t.h * 0.5, sz: t.h * (0.24 - k * 0.07), color: 0x3c5a35 }))), { flatShading: true })

  const paints = [0xb5402c, 0x2f5f8a, 0xd9d7d0, 0x2c3135, 0xc99a2e, 0x6d7a80]
  const cars: Place[] = []
  for (let k = -110; k <= 110; k += 9) {
    if (rand() < 0.45) continue
    const color = paints[Math.floor(rand() * paints.length)]
    if (Math.abs(k) > W + 5 && Math.abs(k - roadX) > 12) cars.push({ x: k, y: 0, z: roadZ + ROAD / 2 - 1.2, turn: Math.PI / 2, color })
    if (Math.abs(k) > D + 5 && Math.abs(k - roadZ) > 12) cars.push({ x: roadX - ROAD / 2 + 1.2, y: 0, z: k, color })
  }
  many(new THREE.BoxGeometry(1.8, 0.75, 4.3), cars.map((c) => ({ ...c, y: 0.68 })), { roughness: 0.4, metalness: 0.3 })
  many(new THREE.BoxGeometry(1.55, 0.6, 2.2), cars.map((c) => ({ ...c, y: 1.32, color: 0x27323a })), { roughness: 0.25, metalness: 0.5 })
  many(new THREE.BoxGeometry(1.84, 0.4, 3.1), cars.map((c) => ({ ...c, y: 0.25, color: 0x17191b })))

  const lamps: Place[] = []
  for (let k = -180; k <= 180; k += 30) if (Math.abs(k) > W + 4 && Math.abs(k - roadX) > 10) lamps.push({ x: k, y: 0, z: roadZ - ROAD / 2 - 0.6 })
  many(new THREE.CylinderGeometry(0.07, 0.11, 7, 6), lamps.map((l) => ({ ...l, y: 3.5 })), { color: 0x2c3439 })
  many(new THREE.BoxGeometry(0.3, 0.14, 1.9), lamps.map((l) => ({ ...l, y: 7, z: l.z + 0.8 })), { color: 0x2c3439 })

  const benches: Place[] = [0.6, 1.5, 2.4, 3.4, 4.4].map((a) => ({ x: pond.x + Math.cos(a) * (pond.r + 3.5), y: 0, z: pond.z + Math.sin(a) * (pond.r + 3.5), turn: Math.PI / 2 - a }))
  many(new THREE.BoxGeometry(2, 0.1, 0.55), benches.map((p) => ({ ...p, y: 0.5 })), { color: 0x8a6239 })
  many(new THREE.BoxGeometry(1.7, 0.45, 0.4), benches.map((p) => ({ ...p, y: 0.22 })), { color: 0x2c3439 })
  return g
}
