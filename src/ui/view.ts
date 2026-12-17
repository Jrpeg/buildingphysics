import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { HazardInstance, Vec3 } from '../hazards'
import type { FrameMessage } from '../protocol'
import { KINDS, SLAB_T, type Building, type PartKind } from '../sim/building'
import { GONE } from '../sim/simulation-state'
import { makeModel } from './models'
import { Particles } from './particles'
import { buildScenery, disposeGroup } from './scenery'
import { makeSky } from './sky'

const SKY = 0xa6cdec

/** Member load as a share of capacity, from calm to failing. */
const STOPS: [number, THREE.Color][] = [
  [0, new THREE.Color('#3d6f9e')],
  [0.35, new THREE.Color('#58b09c')],
  [0.65, new THREE.Color('#f0c419')],
  [1, new THREE.Color('#e0301e')],
]
const tint = new THREE.Color()
function loadColor(u: number): THREE.Color {
  for (let i = 1; i < STOPS.length; i++)
    if (u <= STOPS[i][0]) return tint.copy(STOPS[i - 1][1]).lerp(STOPS[i][1], (u - STOPS[i - 1][0]) / (STOPS[i][0] - STOPS[i - 1][0]))
  return tint.copy(STOPS[STOPS.length - 1][1])
}

export interface Hit { part: number; point: Vec3 }

const SOOT = new THREE.Color(0x1d1815)
const EMBER = new THREE.Color(0xff4a10)
/** A floor blackens as it heats, then glows. */
function scorch(color: number, heat: number): THREE.Color {
  return tint.setHex(color).lerp(SOOT, Math.min(0.85, heat * 1.6)).lerp(EMBER, Math.max(0, heat - 0.45))
}

export class View {
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.5, 4000)
  readonly controls: OrbitControls
  readonly particles = new Particles()
  stress = false
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly sun = new THREE.DirectionalLight(0xfff1dc, 3)
  private readonly site = new THREE.Group()
  private readonly markers = new THREE.Group()
  private readonly props = new THREE.Group()
  private readonly cable = new THREE.CylinderGeometry(0.07, 0.07, 1, 6)
  private readonly cableMat = new THREE.MeshStandardMaterial({ color: 0x22272b })
  private park: { key: string; group: THREE.Group } | null = null
  private readonly outline: THREE.LineSegments
  private meshes = new Map<PartKind, { mesh: THREE.InstancedMesh; parts: number[] }>()
  private b: Building | null = null
  private frame: FrameMessage | null = null
  private glassDim = false
  private readonly ray = new THREE.Raycaster()

  constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    host.append(this.renderer.domElement)

    this.scene.background = makeSky(SKY)
    this.scene.fog = new THREE.Fog(SKY, 220, 620)
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    this.scene.environmentIntensity = 0.45
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.15
    this.scene.add(this.sun, this.sun.target, new THREE.HemisphereLight(0xdfe9ee, 0x8a8378, 0.9))

    this.outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xff5a14, depthTest: false }))
    this.outline.visible = false
    this.outline.renderOrder = 10
    this.scene.add(this.site, this.markers, this.props, this.outline, this.particles.points)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.maxPolarAngle = Math.PI * 0.495
    this.controls.minDistance = 8
    this.controls.maxDistance = 420
    new ResizeObserver(() => this.resize()).observe(host)
    this.resize()
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host
    if (!w || !h) return
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    // On phones there are panels above and below, so centre the view in the gap.
    if (w <= 640) this.camera.setViewOffset(w, h, 0, h * 0.13, w, h)
    else this.camera.clearViewOffset()
    this.camera.updateProjectionMatrix()
    this.particles.resize(h * this.renderer.getPixelRatio(), this.camera.fov)
  }

  /** Create meshes for a new building. Moves the camera only when asked. */
  setBuilding(b: Building, frameCamera: boolean): void {
    this.b = b
    this.frame = null
    this.particles.clear()
    for (const { mesh } of this.meshes.values()) {
      this.scene.remove(mesh)
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
      mesh.dispose()
    }
    this.meshes.clear()
    for (const kind of KINDS) {
      const parts = b.parts.flatMap((p, i) => (p.kind === kind ? [i] : []))
      if (!parts.length) continue
      const glass = kind === 'glass'
      const mat = new THREE.MeshStandardMaterial({
        roughness: glass ? 0.12 : kind === 'slab' ? 0.95 : 0.75,
        metalness: glass ? 0.7 : kind === 'slab' ? 0 : 0.12,
        transparent: glass,
        depthWrite: !glass,
        envMapIntensity: glass ? 2.4 : 1,
      })
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, parts.length)
      mesh.frustumCulled = false
      mesh.castShadow = true
      mesh.receiveShadow = !glass
      // Instances move every frame, so give picking a sphere that always contains them.
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2000)
      mesh.renderOrder = glass ? 2 : 0
      parts.forEach((i, k) => mesh.setColorAt(k, tint.setHex(b.parts[i].color)))
      this.scene.add(mesh)
      this.meshes.set(kind, { mesh, parts })
    }
    this.drawSite(b)
    const key = `${b.width}/${b.depth}`
    if (this.park?.key !== key) {
      if (this.park) {
        this.scene.remove(this.park.group)
        disposeGroup(this.park.group)
      }
      this.park = { key, group: buildScenery(b) }
      this.scene.add(this.park.group)
    }
    const reach = Math.max(b.top, b.width * 1.5)
    this.sun.position.set(reach * 0.9, reach * 1.5 + 30, reach * 0.75)
    this.sun.target.position.set(0, b.height * 0.4, 0)
    const cam = this.sun.shadow.camera
    const s = reach * 0.8 + 20
    Object.assign(cam, { left: -s, right: s, top: s, bottom: -s, near: 1, far: reach * 4 + 100 })
    cam.updateProjectionMatrix()
    this.controls.maxDistance = Math.max(420, reach * 4.5)
    const fog = this.scene.fog as THREE.Fog
    fog.near = Math.max(220, reach * 2)
    fog.far = Math.max(620, reach * 5)
    if (frameCamera) {
      // Tall, narrow screens need more distance to fit the building between the panels.
      const d = Math.max(45, Math.max(b.top, b.width * 1.35) * 1.75) * Math.max(1, (this.host.clientWidth <= 640 ? 1.5 : 1.15) / this.camera.aspect)
      this.controls.target.set(0, b.top * 0.43, 0)
      this.camera.position.set(d * 0.55, Math.max(b.top * 0.5 + 10, b.width * 0.55), d * 0.83)
      this.controls.update()
    }
  }

  /** Plinth and lettered column grid, as on a structural drawing. */
  private drawSite(b: Building): void {
    for (const c of [...this.site.children]) {
      this.site.remove(c)
      if (c instanceof THREE.Sprite) c.material.map?.dispose()
      const o = c as THREE.Mesh
      o.geometry?.dispose()
      ;(o.material as THREE.Material)?.dispose()
    }
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(b.width + 3, SLAB_T, b.depth + 3), new THREE.MeshStandardMaterial({ color: 0xaaa8a0, roughness: 1 }))
    plinth.position.y = SLAB_T / 2
    plinth.receiveShadow = true
    this.site.add(plinth)
    const { nx, nz } = b.spec
    const scale = Math.max(1, b.width / 40)
    const pts: number[] = []
    const label = (text: string, x: number, z: number) => {
      const c = document.createElement('canvas')
      c.width = c.height = 96
      const g = c.getContext('2d')!
      g.lineWidth = 5
      g.strokeStyle = g.fillStyle = '#2c3439'
      g.beginPath()
      g.arc(48, 48, 42, 0, 7)
      g.stroke()
      g.font = '600 50px "Barlow Semi Condensed", sans-serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(text, 48, 51)
      const t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.SRGBColorSpace
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6 * scale, 2.6 * scale), new THREE.MeshBasicMaterial({ map: t, transparent: true }))
      m.rotation.x = -Math.PI / 2
      m.position.set(x, 0.06, z)
      this.site.add(m)
    }
    const foot = (ix: number, iz: number) => {
      const m = b.columnAt(1, ix, iz)
      return m < 0 ? null : 3 * b.members[m].a
    }
    const near = 1.5
    // Only a plain grid has straight lines to letter.
    const lettered = ['box', 'setback', 'wedge', 'pagoda', 'lattice', 'bundle'].includes(b.spec.shape)
    const far = 1.5 + 4.5 * scale
    for (let i = 0; i < nx && lettered; i++) {
      const n = foot(i, nz - 1)
      if (n === null) continue
      const x = b.nodePos[n]
      pts.push(x, 0.05, b.depth / 2 + near, x, 0.05, b.depth / 2 + far)
      // On a wedge the nose is too narrow for every letter.
      if (b.spec.shape !== 'wedge' || i === 0) label(String.fromCharCode(65 + i), x, b.depth / 2 + far + 1.3 * scale)
    }
    for (let i = 0; i < nz && lettered; i++) {
      const n = foot(nx - 1, i)
      if (n === null) continue
      const z = b.nodePos[n + 2]
      pts.push(b.width / 2 + near, 0.05, z, b.width / 2 + far, 0.05, z)
      label(String(i + 1), b.width / 2 + far + 1.3 * scale, z)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    this.site.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x2c3439 })))
  }

  setFrame(f: FrameMessage): void {
    this.frame = f
    const b = this.b
    if (!b || f.state.length !== b.parts.length) return
    const p = new THREE.Vector3()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const m = new THREE.Matrix4()
    const zero = new THREE.Matrix4().makeScale(0, 0, 0)
    for (const { mesh, parts } of this.meshes.values()) {
      parts.forEach((i, k) => {
        if (f.state[i] === GONE) return mesh.setMatrixAt(k, zero)
        const o = 7 * i
        mesh.setMatrixAt(k, m.compose(p.fromArray(f.poses, o), q.fromArray(f.poses, o + 3), s.fromArray(b.parts[i].size)))
      })
      mesh.instanceMatrix.needsUpdate = true
    }
    this.particles.emit(f.effects)
    this.drawProps(f)
    this.recolor()
  }

  private drawProps(f: FrameMessage): void {
    const { children } = this.props
    const drop = (o: THREE.Object3D) => {
      this.props.remove(o)
      o.traverse((m) => (m as THREE.Mesh).geometry?.dispose())
    }
    while (children.length > f.props.length) drop(children[children.length - 1])
    f.props.forEach((p, i) => {
      let g = children[i]
      if (g?.name !== p.kind) {
        const made = new THREE.Group()
        made.name = p.kind
        const cable = new THREE.Mesh(this.cable, this.cableMat)
        made.add(makeModel(p.kind), cable)
        if (g) drop(g)
        this.props.add(made)
        // Keep children in step with the list.
        children.splice(children.indexOf(made), 1)
        children.splice(i, 0, made)
        g = made
      }
      const [model, cable] = g.children
      model.position.set(...p.pos)
      model.quaternion.set(...p.quat)
      model.scale.setScalar(p.scale)
      if (!p.hit) {
        model.getObjectByName('rotor')?.rotation.set(0, f.stats.time * 23, 0)
        model.traverse((o) => o.name === 'prop' && o.rotation.set(0, 0, f.stats.time * 31))
      }
      model.getObjectByName('arm')?.rotation.set(-2.2 + 2.5 * p.swing, 0, 0)
      cable.visible = !!p.pivot
      if (p.pivot) {
        const a = new THREE.Vector3(...p.pos)
        const d = new THREE.Vector3(...p.pivot).sub(a)
        cable.position.copy(a).addScaledVector(d, 0.5)
        cable.scale.y = d.length()
        cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())
      }
    })
  }

  setStress(on: boolean): void {
    this.stress = on
    this.recolor()
  }

  /** Let the frame show through while choosing a member. */
  setGlassDim(on: boolean): void {
    this.glassDim = on
    this.recolor()
  }

  private recolor(): void {
    const { b, frame: f } = this
    if (!b) return
    for (const [kind, { mesh, parts }] of this.meshes) {
      const mat = mesh.material as THREE.MeshStandardMaterial
      if (kind === 'glass') {
        mesh.visible = !this.stress
        mat.opacity = this.glassDim ? 0.12 : 0.62
        mesh.castShadow = !this.glassDim
      }
      if ((kind === 'slab' || kind === 'roof') && mat.transparent !== this.stress) {
        mat.transparent = this.stress
        mat.opacity = this.stress ? 0.22 : 1
        mat.depthWrite = !this.stress
        mat.needsUpdate = true
      }
      if (kind === 'slab' && f) {
        parts.forEach((i, k) => mesh.setColorAt(k, scorch(b.parts[i].color, f.util[i])))
        mesh.instanceColor!.needsUpdate = true
      }
      if (kind === 'glass' || kind === 'slab' || kind === 'roof') continue
      parts.forEach((i, k) => mesh.setColorAt(k, this.stress && f ? (f.state[i] === 0 ? loadColor(f.util[i]) : tint.setHex(0x5b5f62)) : tint.setHex(b.parts[i].color)))
      mesh.instanceColor!.needsUpdate = true
    }
  }

  pick(x: number, y: number, withGlass: boolean): Hit | null {
    const r = this.canvas.getBoundingClientRect()
    this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), this.camera)
    let best: (Hit & { d: number }) | null = null
    for (const [kind, { mesh, parts }] of this.meshes) {
      if (kind === 'glass' && (!withGlass || this.stress)) continue
      const h = this.ray.intersectObject(mesh, false)[0]
      if (h && h.instanceId !== undefined && (!best || h.distance < best.d)) best = { part: parts[h.instanceId], point: h.point.toArray() as Vec3, d: h.distance }
    }
    return best
  }

  highlight(part: number): void {
    const f = this.frame
    this.outline.visible = part >= 0 && !!f && !!this.b && f.state[part] !== GONE
    if (!this.outline.visible) return
    this.outline.position.fromArray(f!.poses, 7 * part)
    this.outline.quaternion.fromArray(f!.poses, 7 * part + 3)
    this.outline.scale.fromArray(this.b!.parts[part].size).addScalar(0.08)
  }

  setMarkers(hazards: HazardInstance[]): void {
    for (const c of [...this.markers.children] as THREE.Mesh[]) {
      this.markers.remove(c)
      c.geometry.dispose()
      ;(c.material as THREE.Material).dispose()
    }
    for (const h of hazards) {
      if (!h.target) continue
      const color = { cut: 0xffffff, charge: 0xe0301e, ball: 0x22272b }[h.type] ?? 0xff5a14
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.9 }))
      m.position.set(...h.target.point)
      m.renderOrder = 9
      this.markers.add(m)
    }
  }

  render(): void {
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }
}
