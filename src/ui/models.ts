/** Simple shapes for the things that hit the building. Forward is +z; the origin is the body's centre. */
import * as THREE from 'three'
import type { PropKind } from '../sim/simulation'

const mats = new Map<string, THREE.MeshStandardMaterial>()
function mat(color: number, metal = 0.1, glow = 0): THREE.MeshStandardMaterial {
  const key = `${color}/${metal}/${glow}`
  let m = mats.get(key)
  if (!m) mats.set(key, (m = new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: metal > 0.4 ? 0.4 : 0.75, emissive: glow, emissiveIntensity: glow ? 1.6 : 0, flatShading: true })))
  return m
}

type At = [number, number, number]
function add(g: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, at: At, turn: At = [0, 0, 0]): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, m)
  mesh.position.set(...at)
  mesh.rotation.set(...turn)
  mesh.castShadow = true
  g.add(mesh)
  return mesh
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
const rod = (r0: number, r1: number, l: number, n = 12) => new THREE.CylinderGeometry(r0, r1, l, n)
const wheel = (g: THREE.Object3D, r: number, w: number, at: At) => add(g, rod(r, r, w, 18), mat(0x1a1c1e), at, [0, 0, Math.PI / 2])
const ALONG = Math.PI / 2

const build: Record<PropKind, (g: THREE.Group) => void> = {
  ball(g) {
    add(g, new THREE.SphereGeometry(1, 32, 20), new THREE.MeshStandardMaterial({ color: 0x22272b, roughness: 0.45, metalness: 0.7 }), [0, 0, 0])
  },
  stone(g) {
    add(g, new THREE.IcosahedronGeometry(1.05, 1), mat(0x8b867b), [0, 0, 0])
  },
  meteor(g) {
    const geo = new THREE.IcosahedronGeometry(1, 2)
    const p = geo.attributes.position
    const v = new THREE.Vector3()
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
      v.multiplyScalar(0.95 + 0.1 * Math.sin(v.x * 5 + 1) * Math.cos(v.y * 4 + v.z * 3))
      p.setXYZ(i, v.x, v.y, v.z)
    }
    geo.computeVertexNormals()
    add(g, geo, mat(0x3a2b24, 0.1, 0x6e1d04), [0, 0, 0])
  },
  truck(g) {
    add(g, box(2.5, 2.7, 5.6), mat(0xe8e6df), [0, 0.15, -1.2])
    add(g, box(2.4, 2.1, 1.9), mat(0xd2451e), [0, -0.15, 2.9])
    add(g, box(2.2, 0.8, 0.1), mat(0x25323a, 0.6), [0, 0.35, 3.86])
    add(g, box(2.1, 0.35, 7.6), mat(0x2b2f32), [0, -1.35, 0])
    for (const z of [2.7, -1.6, -2.9]) for (const x of [-1.05, 1.05]) wheel(g, 0.52, 0.4, [x, -1.33, z])
  },
  bike(g) {
    for (const z of [0.72, -0.72]) wheel(g, 0.33, 0.14, [0, -0.52, z])
    add(g, box(0.28, 0.35, 0.85), mat(0x2b2f32, 0.5), [0, -0.25, 0])
    add(g, box(0.34, 0.26, 0.55), mat(0xd2451e), [0, 0.08, 0.22])
    add(g, box(0.28, 0.12, 0.7), mat(0x17191b), [0, 0.06, -0.4])
    add(g, box(0.72, 0.06, 0.06), mat(0x9aa2a6, 0.7), [0, 0.38, 0.42])
    add(g, rod(0.04, 0.04, 0.95, 6), mat(0x9aa2a6, 0.7), [0, -0.08, 0.58], [-0.35, 0, 0])
  },
  plane(g) {
    const skin = mat(0xdde2e4, 0.35)
    const trim = mat(0x2e5d86)
    add(g, rod(1, 1, 11), skin, [0, 0, 0.5], [ALONG, 0, 0])
    add(g, new THREE.SphereGeometry(1, 16, 10), skin, [0, 0, 6]).scale.z = 2
    add(g, rod(1, 0.25, 3.4), skin, [0, 0.1, -6.6], [ALONG, 0, 0])
    add(g, box(1.3, 0.45, 0.9), mat(0x25323a, 0.6), [0, 0.62, 6.1])
    add(g, box(20, 0.22, 2.6), skin, [0, -0.2, 1])
    add(g, box(7, 0.16, 1.3), skin, [0, 0.3, -7.4])
    add(g, box(0.18, 2.6, 1.7), trim, [0, 1.6, -7.4])
    for (const x of [-3.8, 3.8]) {
      add(g, rod(0.55, 0.45, 2.8), trim, [x, -0.55, 1.9], [ALONG, 0, 0])
      const prop = add(g, box(3, 0.22, 0.06), mat(0x22272b), [x, -0.55, 3.4])
      prop.name = 'prop'
    }
  },
  helicopter(g) {
    const skin = mat(0xc8321f)
    add(g, new THREE.SphereGeometry(1.25, 16, 12), skin, [0, 0, 0]).scale.set(0.95, 1, 2)
    add(g, new THREE.SphereGeometry(1.1, 16, 12), mat(0x25323a, 0.6), [0, 0.2, 1.15]).scale.set(0.95, 0.85, 1.3)
    add(g, rod(0.42, 0.16, 6), skin, [0, 0.4, -4.7], [ALONG, 0, 0])
    add(g, box(0.12, 1.7, 0.9), skin, [0, 1, -7.6])
    add(g, rod(0.1, 0.1, 0.8, 6), mat(0x22272b), [0, 1.5, 0])
    const rotor = new THREE.Group()
    rotor.name = 'rotor'
    rotor.position.y = 1.85
    add(rotor, box(11, 0.06, 0.34), mat(0x22272b), [0, 0, 0])
    add(rotor, box(0.34, 0.06, 11), mat(0x22272b), [0, 0, 0])
    g.add(rotor)
    for (const x of [-0.95, 0.95]) {
      add(g, rod(0.07, 0.07, 3.8, 6), mat(0x22272b), [x, -1.65, 0], [ALONG, 0, 0])
      for (const z of [-0.9, 0.9]) add(g, rod(0.05, 0.05, 0.8, 6), mat(0x22272b), [x * 0.85, -1.3, z])
    }
  },
  trebuchet(g) {
    const wood = mat(0x7a5634)
    const dark = mat(0x5c4027)
    for (const x of [-1.8, 1.8]) {
      add(g, box(0.5, 0.5, 12), dark, [x, 0.25, 0])
      for (const s of [-1, 1]) add(g, box(0.4, 9, 0.4), wood, [x, 4.2, s * 1.9], [-s * 0.45, 0, 0])
    }
    for (const z of [-5, 0, 5]) add(g, box(4.4, 0.4, 0.4), dark, [0, 0.45, z])
    add(g, rod(0.2, 0.2, 4.4, 8), dark, [0, 8, 0], [0, 0, ALONG])
    const arm = new THREE.Group()
    arm.name = 'arm'
    arm.position.y = 8
    add(arm, box(0.45, 12, 0.45), wood, [0, 3, 0])
    add(arm, box(2.2, 2, 2), dark, [0, -3.6, 0])
    g.add(arm)
  },
}

export function makeModel(kind: PropKind): THREE.Group {
  const g = new THREE.Group()
  build[kind](g)
  return g
}
