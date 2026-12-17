/** Glass shards, dust and blast flashes. Purely visual; nothing here affects the physics. */
import * as THREE from 'three'
import type { Effect } from '../sim/simulation'

const MAX = 7000

export class Particles {
  readonly points: THREE.Points
  private readonly pos = new Float32Array(MAX * 3)
  private readonly vel = new Float32Array(MAX * 3)
  private readonly look = new Float32Array(MAX * 4)
  private readonly size = new Float32Array(MAX)
  private readonly life = new Float32Array(MAX)
  private readonly span = new Float32Array(MAX)
  private readonly grow = new Float32Array(MAX)
  private readonly drag = new Float32Array(MAX)
  private next = 0

  constructor() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    g.setAttribute('look', new THREE.BufferAttribute(this.look, 4))
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1))
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { scale: { value: 1 } },
      vertexShader: `
        attribute vec4 look; attribute float size; uniform float scale; varying vec4 v;
        void main() {
          v = look;
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * scale / max(0.1, -p.z);
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        varying vec4 v;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = v.a * smoothstep(1.0, 0.15, d);
          if (a < 0.004) discard;
          gl_FragColor = vec4(v.rgb, a);
          #include <colorspace_fragment>
        }`,
    })
    this.points = new THREE.Points(g, m)
    this.points.frustumCulled = false
    this.points.renderOrder = 5
  }

  clear(): void {
    this.life.fill(0)
    this.size.fill(0)
    this.update(0)
  }

  resize(height: number, fov: number): void {
    ;(this.points.material as THREE.ShaderMaterial).uniforms.scale.value = height / (2 * Math.tan((fov * Math.PI) / 360))
  }

  private add(p: number[], spread: number, v: number[], speed: number, rgb: number[], alpha: number, size: number, life: number, grow: number, drag: number): void {
    const i = this.next
    this.next = (i + 1) % MAX
    for (let c = 0; c < 3; c++) {
      this.pos[3 * i + c] = p[c] + (Math.random() - 0.5) * spread
      this.vel[3 * i + c] = v[c] + (Math.random() - 0.5) * speed
      this.look[4 * i + c] = rgb[c]
    }
    this.look[4 * i + 3] = alpha
    this.size[i] = size
    this.life[i] = this.span[i] = life * (0.6 + Math.random() * 0.8)
    this.grow[i] = grow
    this.drag[i] = drag
  }

  emit(effects: Effect[]): void {
    // Thin out when a lot happens at once.
    const keep = Math.min(1, 160 / Math.max(1, effects.length))
    for (const e of effects) {
      if (e.type === 'blast') {
        const s = e.size
        this.add(e.pos, 0, [0, 0, 0], 0, [1, 0.85, 0.5], 1, s * 5, 0.14, 10, 0)
        for (let k = 0; k < 26; k++) this.add(e.pos, s * 0.3, [0, 2, 0], s * 9, [1, 0.45, 0.12], 0.9, s * 0.5, 0.35, 2, 3)
        for (let k = 0; k < 16; k++) this.add(e.pos, s * 0.5, [0, 2, 0], s * 5, [0.05, 0.048, 0.045], 0.5, s * 1.2, 3, 1.4, 2)
        continue
      }
      if (e.type === 'flame') {
        for (let k = 0; k < 3; k++) this.add(e.pos, e.size, [0, 0, 0], 4, [1, 0.5, 0.14], 0.8, e.size * 2.2, 0.4, -1.5, 1)
        this.add(e.pos, e.size, [0, 1, 0], 3, [0.16, 0.14, 0.13], 0.4, e.size * 2, 2.5, 1.5, 1)
        continue
      }
      if (e.type === 'smoke') {
        this.add(e.pos, e.size, [1.5, 6, 0.6], 2.5, [0.05, 0.048, 0.045], 0.5, e.size * 1.4, 6, 1.6, 0.25)
        this.add(e.pos, e.size * 1.5, [0, 3, 0], 2, [1, 0.45, 0.12], 0.7, e.size * 0.8, 0.6, -0.5, 1)
        continue
      }
      if (Math.random() > keep) continue
      if (e.type === 'glass') for (let k = 0; k < 9; k++) this.add(e.pos, 4, [0, 0, 0], 4, [0.72, 0.87, 0.9], 0.95, 0.28, 2.6, 0, 0.1)
      else for (let k = 0; k < 4; k++) this.add(e.pos, 4, [0, 0.8, 0], 8 + e.size * 6, [0.27, 0.245, 0.215], 0.5, 2.4 * e.size + 2, 7, 1.5, 0.9)
    }
  }

  /** dt is simulated time, so particles slow down and pause with everything else. */
  update(dt: number): void {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue
      this.life[i] -= dt
      if (this.life[i] <= 0) {
        this.size[i] = 0
        continue
      }
      const shard = this.grow[i] === 0
      const k = Math.exp(-this.drag[i] * dt)
      for (let c = 0; c < 3; c++) {
        this.vel[3 * i + c] *= k
        this.pos[3 * i + c] += this.vel[3 * i + c] * dt
      }
      if (shard) this.vel[3 * i + 1] -= 9.81 * dt
      if (this.pos[3 * i + 1] < 0.1) this.pos[3 * i + 1] = 0.1
      this.size[i] = Math.max(0, this.size[i] + this.grow[i] * dt)
      const fade = this.life[i] / this.span[i]
      if (!shard && fade < 0.8) this.look[4 * i + 3] *= Math.exp((-1.4 * dt) / this.span[i] / Math.max(0.15, fade))
    }
    for (const a of ['position', 'look', 'size']) (this.points.geometry.attributes[a] as THREE.BufferAttribute).needsUpdate = true
  }
}
