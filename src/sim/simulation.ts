/**
 * Ties the two kinds of physics together. Whatever is still connected to the ground
 * lives in the frame solver; whatever has come loose lives in Rapier. Rapier sees the
 * standing structure as fixed, and the contact forces it reports are fed back to the
 * frame as loads.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { hazardByType, type HazardInstance, type Vec3 } from '../hazards'
import { buildBuilding, DIAPHRAGM_AREA, G0, SLAB_T, type Building, type BuildingSpec } from './building'
import { breakEnergy, breakForce, checkMember, type Check } from './capacity'
import { FrameSolver, type MemberForces } from './frame'
import { FLOORS, lookup, type Floor } from './materials'
import { GONE, MOVING, STANDING } from './simulation-state'

export const DT = 1 / 60
const SUBSTEPS = 2
/** Rayleigh damping, about 3% across the tower's main sway modes. */
const ALPHA = 0.14
const ETA = 0.002
/** Detached chunks with more parts than this fall through loose rubble rather than balancing on it. */
const BIG = 40
const MAX_LOOSE = 1200
/** Floors this hot are alight, °C. */
const IGNITE = 300

export interface LogEntry { t: number; label: string; cause: string }
export interface Effect { type: 'glass' | 'dust' | 'blast' | 'flame' | 'smoke'; pos: Vec3; size: number }

export type PropKind = 'ball' | 'stone' | 'meteor' | 'truck' | 'bike' | 'plane' | 'helicopter' | 'trebuchet'
/** Something to draw that is not part of the building. */
export interface PropView {
  kind: PropKind
  pos: Vec3
  quat: [number, number, number, number]
  scale: number
  /** Where its cable hangs from, if it has one. */
  pivot: Vec3 | null
  hit: boolean
  /** How far through its throw a trebuchet is, 0 to 1. */
  swing: number
}

export interface CraftSpec {
  kind: PropKind
  pos: Vec3
  vel: Vec3
  mass: number
  scale: number
  /** Radius, if it is a ball. */
  ball?: number
  /** Otherwise the boxes it is made of, facing +z. */
  boxes?: { half: Vec3; at: Vec3; share: number }[]
  pivot?: Vec3 | null
  /** Share of its impact energy that reaches the building; the rest goes into crumpling. */
  bite?: number
  /** Holds its course for this many metres, or until it hits something. Without it, gravity acts at once. */
  range?: number
}

/** Something sent into the building. */
export interface Craft {
  readonly kind: PropKind
  readonly scale: number
  /** Where it first struck, once it has. */
  hit: Vec3 | null
}
interface Launched extends Craft {
  body: Body
  pivot: Vec3 | null
  /** Points along it, each reaching `r`, that can smash glass. */
  probes: Vec3[]
  r: number
  nose: number
  bite: number
  /** When it stops holding its course. */
  until: number
  gone: boolean
}

export interface Stats {
  time: number
  failed: number
  members: number
  standing: number
  sway: number
  maxUtil: number
  solveMs: number
}

interface Body {
  rb: RAPIER.RigidBody
  parts: number[]
  /** Building-frame point that sits at the rigid body's origin. */
  origin: Vec3
  big: boolean
  born: number
  /** Last steady load on the standing structure, kept while the body sleeps. */
  rest: { part: number; f: Vec3 } | null
}

type Xyz = { x: number; y: number; z: number }

const GROUND = 1, STAND = 2, LOOSE = 4, CHUNK = 8, BALL = 16
const groups = (member: number, filter: number) => ((member << 16) | filter) >>> 0
const G_GROUND = groups(GROUND, 0xffff)
const G_STAND = groups(STAND, LOOSE | CHUNK | BALL)
const G_LOOSE = groups(LOOSE, GROUND | STAND | LOOSE | BALL)
const G_CHUNK = groups(CHUNK, GROUND | STAND | CHUNK | BALL)
const G_BALL = groups(BALL, 0xffff)

const arr = (v: Xyz): Vec3 => [v.x, v.y, v.z]
const xyz = (v: Vec3): Xyz => ({ x: v[0], y: v[1], z: v[2] })

function rotate(q: Xyz & { w: number }, v: Vec3): Vec3 {
  const tx = 2 * (q.y * v[2] - q.z * v[1])
  const ty = 2 * (q.z * v[0] - q.x * v[2])
  const tz = 2 * (q.x * v[1] - q.y * v[0])
  return [
    v[0] + q.w * tx + q.y * tz - q.z * ty,
    v[1] + q.w * ty + q.z * tx - q.x * tz,
    v[2] + q.w * tz + q.x * ty - q.y * tx,
  ]
}

/** Seeded, so a scenario plays out the same way each time. */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Call `await initPhysics()` once before creating a Simulation. */
export const initPhysics = () => RAPIER.init()

export class Simulation {
  readonly b: Building
  readonly frame: FrameSolver
  readonly state: Uint8Array
  /** Load over capacity for members. For floors, heat from 0 (cold) to 1 (1000 °C). */
  readonly util: Float32Array
  readonly log: LogEntry[] = []
  effects: Effect[] = []
  time = 0
  solveMs = 0
  maxUtil = 0

  private readonly world: RAPIER.World
  private readonly events: RAPIER.EventQueue
  private readonly partBody: (Body | null)[]
  private readonly partCollider: (RAPIER.Collider | null)[]
  private readonly colliderPart = new Map<number, number>()
  private readonly colliderBody = new Map<number, Body>()
  private readonly bodies = new Set<Body>()
  private readonly crafts: Launched[] = []
  /** Things to draw that take no part in the physics. */
  readonly scenery: PropView[] = []
  private readonly glass: number[] = []
  private readonly damage: Float32Array
  private readonly temp: Float32Array
  /** Temperature of each floor piece in °C, by part, and when the heated ones caught fire. */
  private readonly floorTemp: Float32Array
  private readonly lit = new Map<number, number>()
  private readonly Le: Float64Array
  private readonly axial: Float64Array
  private readonly modes: string[] = []
  private readonly panelElems: number[][] = []
  /** Constant nodal loads: self weight and floors whose beams are gone. */
  private readonly dead: Float64Array
  /** Loads that last for one step: wind, impacts, resting debris. */
  private readonly live: Float64Array
  private readonly F: Float64Array
  private readonly nodeAlive: Uint8Array
  private readonly beamsAtNode: [number[], number[]][] = []
  private readonly columnAbove: Int32Array
  private readonly ag: [number, number] = [0, 0]
  private readonly rand = random(7)
  private readonly active: { h: HazardInstance; t: number; live: boolean }[] = []
  private readonly k: number
  private readonly floor: Floor
  private topologyDirty = false
  private readonly mf: MemberForces = { N: 0, My: 0, Mz: 0, V: 0 }
  private readonly check: Check = { util: 0, mode: 'Crushed' }

  constructor(spec: BuildingSpec) {
    const b = (this.b = buildBuilding(spec))
    const P = b.parts.length
    const N = b.nodeFixed.length
    const M = b.members.length
    this.k = spec.strength
    this.floor = FLOORS[spec.floors]
    this.state = new Uint8Array(P)
    this.util = new Float32Array(P)
    this.damage = new Float32Array(P)
    this.temp = new Float32Array(M).fill(20)
    this.floorTemp = new Float32Array(P).fill(20)
    this.Le = new Float64Array(M)
    this.axial = new Float64Array(M)
    this.partBody = new Array(P).fill(null)
    this.partCollider = new Array(P).fill(null)
    this.dead = new Float64Array(6 * N)
    this.live = new Float64Array(6 * N)
    this.F = new Float64Array(6 * N)
    this.nodeAlive = new Uint8Array(N).fill(1)
    this.columnAbove = new Int32Array(N).fill(-1)

    const frame = (this.frame = new FrameSolver(b.nodePos, b.nodeFixed))
    for (let i = 0; i < N; i++) this.beamsAtNode.push([[], []])
    b.members.forEach((m, i) => {
      frame.addElement(m.a, m.b, m.mat.E, m.mat.G, m, m.kind === 'brace' || m.simple, m.ref, m.simple)
      if (m.kind === 'column') this.columnAbove[m.a] = i
      if (m.kind === 'beam') {
        this.beamsAtNode[m.a][m.axis].push(i)
        this.beamsAtNode[m.b][m.axis].push(i)
      }
    })
    const strut = { A: DIAPHRAGM_AREA, Iy: 0, Iz: 0, J: 0 }
    for (const p of b.panels)
      this.panelElems.push([
        frame.addElement(p.nodes[0], p.nodes[3], this.floor.E, 0, strut, true),
        frame.addElement(p.nodes[1], p.nodes[2], this.floor.E, 0, strut, true),
      ])
    frame.finalize()
    this.refreshLoads()
    this.refreshLengths()
    this.buildLoad()
    frame.solveStatic(this.F)

    this.world = new RAPIER.World({ x: 0, y: -G0, z: 0 })
    this.world.timestep = DT
    this.events = new RAPIER.EventQueue(true)
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(400, 5, 400).setTranslation(0, -5, 0).setFriction(0.8).setCollisionGroups(G_GROUND))
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(b.width / 2 + 1.5, SLAB_T / 2, b.depth / 2 + 1.5).setTranslation(0, SLAB_T / 2, 0).setFriction(0.8).setCollisionGroups(G_GROUND),
    )
    b.parts.forEach((p, i) => {
      if (p.kind === 'glass') {
        this.glass.push(i)
        return
      }
      const desc = this.box(i, [0, 0, 0])
        .setCollisionGroups(G_STAND)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(5e3)
      const c = this.world.createCollider(desc)
      this.partCollider[i] = c
      this.colliderPart.set(c.handle, i)
    })
    this.recover()
  }

  dispose(): void {
    this.events.free()
    this.world.free()
  }

  // ---- Called by hazards -------------------------------------------------

  addHazard(h: HazardInstance): void {
    this.active.push({ h, t: this.time - (h.at ?? 0), live: false })
  }

  cutPart(i: number, cause: string): void {
    if (!this.b.parts[i] || this.state[i] === GONE) return
    const body = this.partBody[i]
    if (body) this.shed(body, [i])
    else this.breakStanding(i, cause)
  }

  shakeGround(ax: number, az: number): void {
    this.ag[0] += ax
    this.ag[1] += az
  }

  /** Wind pressure on the faces square to the wind, following a power-law height profile. */
  applyWind(speed: number, dx: number, dz: number): void {
    const { nodePos, windArea } = this.b
    for (let n = 0; n < this.nodeAlive.length; n++) {
      if (!this.nodeAlive[n]) continue
      const v = speed * (Math.max(nodePos[3 * n + 1], 5) / 10) ** 0.14
      // Pressure in front and suction behind add up to a drag coefficient of 1.3.
      const q = 0.5 * 1.2 * v * v * 0.65
      this.live[6 * n] += q * windArea[2 * n] * dx * Math.abs(dx)
      this.live[6 * n + 2] += q * windArea[2 * n + 1] * dz * Math.abs(dz)
    }
  }

  heatStorey(storey: number, T: number): void {
    this.b.members.forEach((m, i) => m.storey === storey && this.heat(i, T))
    // The floor that takes the heat is the one overhead.
    this.b.parts.forEach((p, i) => p.kind === 'slab' && p.storey === storey && this.heatFloor(i, T))
    // Windows crack one after another as the room heats up.
    for (const i of this.glass) if (this.b.parts[i].storey === storey && this.state[i] === STANDING && T > IGNITE + ((i * 37) % 200)) this.shatter(i)
  }

  /** Heat every member and floor piece whose middle is within r of a point. */
  heatNear(at: Vec3, r: number, T: number): void {
    this.b.memberPart.forEach((part, i) => {
      const p = this.b.parts[part].pos
      if (Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) < r) this.heat(i, T)
    })
    this.b.parts.forEach(({ kind, pos: p }, i) => {
      if (kind === 'slab' && Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) < r) this.heatFloor(i, T)
    })
  }

  private heatFloor(i: number, T: number): void {
    if (this.state[i] !== STANDING || this.floorTemp[i] >= T) return
    this.floorTemp[i] = T
    if (T >= IGNITE && !this.lit.has(i)) this.lit.set(i, this.time)
  }

  /** Share of its cold strength a floor piece has left. */
  private floorStrength(i: number): number {
    return lookup(this.floor.hot, this.floorTemp[i])
  }

  /** Burning floors get hotter, weaken, and fall once they cannot carry their everyday load. */
  private burnFloors(): void {
    const flaming: number[] = []
    for (const [i, since] of this.lit) {
      if (this.state[i] === GONE) {
        this.lit.delete(i)
        continue
      }
      if (this.floor.burns) this.floorTemp[i] = Math.max(this.floorTemp[i], Math.min(900, this.floorTemp[i] + 25 * DT))
      this.util[i] = this.floorTemp[i] / 1000
      // Anything else only burns until the contents of the room are used up.
      if (this.time - since < (this.floor.burns ? 90 : 30)) flaming.push(i)
      // No two pieces are quite alike, so they do not all go at once.
      const uneven = 1 + 0.15 * Math.sin(i * 12.9898)
      if (this.state[i] === STANDING && this.floorStrength(i) * this.k * (1 - this.damage[i]) < this.floor.use * uneven) {
        const p = this.b.parts[i]
        if (this.b.panelParts[p.owner].every((q) => this.state[q] === STANDING))
          this.record(p.label, this.floor.burns ? 'Burned through' : this.floor.crumbles ? 'Cracked by heat' : 'Sagged in the heat')
        this.breakStanding(i, '')
      }
    }
    // A few flames a step, wherever they land, looks like a steady blaze.
    for (let k = Math.min(3, flaming.length / 8); k > 0; k--) {
      if (this.rand() > k) break
      const i = flaming[Math.floor(this.rand() * flaming.length)]
      const pos = this.worldPos(i)
      if (this.state[i] === STANDING) pos[1] -= 0.35 * this.b.spec.storeyH
      this.effects.push({ type: 'flame', pos, size: 1.6 })
    }
  }

  private heat(i: number, T: number): void {
    if (!this.frame.elements[i].alive || this.temp[i] >= T) return
    this.temp[i] = T
    const s = lookup(this.b.members[i].mat.hotStiffness, T)
    // Re-solving the matrix is costly, so follow stiffness in steps.
    if (Math.abs(s - this.frame.elements[i].scale) > 0.05) this.frame.setScale(i, s)
  }

  ballRadius(mass: number): number {
    return Math.cbrt((3 * mass) / (4 * Math.PI * 5000))
  }

  spawnBall(pos: Vec3, mass: number, vel: Vec3, pivot: Vec3 | null = null): void {
    const r = this.ballRadius(mass)
    this.launch({ kind: 'ball', pos, vel, mass, scale: r, ball: r, pivot })
  }

  launch(c: CraftSpec): Craft {
    const speed = Math.hypot(...c.vel)
    const desc = RAPIER.RigidBodyDesc.dynamic().setTranslation(...c.pos).setLinvel(...c.vel).setCcdEnabled(true).setCanSleep(false)
    if (c.boxes && speed > 0) {
      const yaw = Math.atan2(c.vel[0], c.vel[2]) / 2
      const pitch = -Math.asin(c.vel[1] / speed) / 2
      desc.setRotation({ x: Math.cos(yaw) * Math.sin(pitch), y: Math.sin(yaw) * Math.cos(pitch), z: -Math.sin(yaw) * Math.sin(pitch), w: Math.cos(yaw) * Math.cos(pitch) })
    }
    if (c.range) desc.setGravityScale(0)
    const rb = this.world.createRigidBody(desc)
    const body: Body = { rb, parts: [], origin: [0, 0, 0], big: false, born: this.time, rest: null }
    const solid = (shape: RAPIER.ColliderDesc, mass: number) => {
      const col = this.world.createCollider(shape.setMass(mass).setFriction(0.5).setRestitution(0.1).setCollisionGroups(G_BALL), rb)
      this.colliderBody.set(col.handle, body)
    }
    const probes: Vec3[] = []
    let r = c.ball ?? 0
    let nose = r
    if (c.ball) {
      solid(RAPIER.ColliderDesc.ball(c.ball), c.mass)
      probes.push([0, 0, 0])
    }
    for (const { half, at, share } of c.boxes ?? []) {
      solid(RAPIER.ColliderDesc.cuboid(...half).setTranslation(...at), c.mass * share)
      const long = half.indexOf(Math.max(...half))
      const reach = Math.max(...half.filter((_, k) => k !== long))
      r = Math.max(r, reach)
      nose = Math.max(nose, at[2] + half[2])
      const n = Math.max(1, Math.round(half[long] / reach))
      for (let k = 0; k < n; k++) probes.push(at.map((x, q) => x + (q === long ? half[long] * ((2 * k + 1) / n - 1) : 0)) as Vec3)
    }
    this.bodies.add(body)
    const craft: Launched = { kind: c.kind, scale: c.scale, hit: null, body, pivot: c.pivot ?? null, probes, r, nose, bite: c.bite ?? 1, until: c.range ? this.time + c.range / speed : 0, gone: false }
    this.crafts.push(craft)
    if (c.pivot) {
      const anchor = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(...c.pivot))
      const cable = Math.hypot(...c.pivot.map((x, k) => x - c.pos[k]))
      const centre = { x: 0, y: 0, z: 0 }
      this.world.createImpulseJoint(RAPIER.JointData.rope(cable, centre, centre), anchor, rb, true)
    }
    return craft
  }

  /** Keep vehicles on course until they crash, and forget those that leave the site. */
  private stepCrafts(): void {
    for (const c of this.crafts) {
      if (c.gone) continue
      const { rb } = c.body
      const p = arr(rb.translation())
      const speed = Math.hypot(...arr(rb.linvel()))
      if (c.kind === 'meteor') {
        if (p[1] < c.r + 0.5) {
          c.hit ??= [p[0], 0.3, p[2]]
          // Rock digs in rather than sliding away.
          rb.setLinearDamping(6)
        }
        if (speed > 25) this.effects.push({ type: 'flame', pos: p, size: c.scale })
      }
      if (rb.gravityScale() === 0 && (c.hit || this.time > c.until)) {
        rb.setGravityScale(1, true)
        // Stands in for the energy a crumpling vehicle soaks up.
        if (c.hit && c.kind !== 'meteor') {
          rb.setLinearDamping(2.5)
          rb.setAngularDamping(1.5)
        }
      }
      if (Math.hypot(p[0], p[2]) > 385 || p[1] < -20) {
        c.gone = true
        for (let k = 0; k < rb.numColliders(); k++) this.colliderBody.delete(rb.collider(k).handle)
        this.world.removeRigidBody(rb)
        this.bodies.delete(c.body)
      }
    }
  }

  /** Blast impulse falls off with distance and grows with charge^(2/3). */
  blast(at: Vec3, charge: number): void {
    const perArea = (r: number) => (300 * charge ** (2 / 3)) / Math.max(r, 0.4)
    this.effects.push({ type: 'blast', pos: at, size: Math.cbrt(charge) })
    this.b.parts.forEach((p, i) => {
      if (this.state[i] !== STANDING) return
      const d = p.pos.map((c, k) => c - at[k]) as Vec3
      const gap = Math.hypot(...d.map((c, k) => Math.max(0, Math.abs(c) - p.extent[k] / 2)))
      const imp = perArea(gap)
      if (p.kind === 'glass') {
        if (imp > 250) this.shatter(i)
        return
      }
      if (imp < 100) return
      const dist = Math.hypot(...d) || 1
      const dir = d.map((c) => c / dist) as Vec3
      const e = p.extent
      const area = e[1] * e[2] * Math.abs(dir[0]) + e[0] * e[2] * Math.abs(dir[1]) + e[0] * e[1] * Math.abs(dir[2])
      const I = imp * area
      const energy = (I * I) / (2 * p.mass)
      const limit = this.energyLimit(i)
      if (energy > limit) {
        const v = Math.min(30, I / p.mass)
        this.breakStanding(i, 'Destroyed by blast', dir.map((c) => c * v) as Vec3)
      } else {
        this.hurt(i, energy / limit)
        this.pushNodes(i, dir.map((c) => (c * I) / DT) as Vec3)
      }
    })
    for (const body of this.bodies) {
      const c = body.rb.worldCom()
      const d: Vec3 = [c.x - at[0], c.y - at[1], c.z - at[2]]
      const r = Math.hypot(...d) || 1
      const m = body.rb.mass()
      const J = Math.min(perArea(r) * Math.max(1, body.parts.length) * 2, m * 30)
      if (J / m > 0.05) body.rb.applyImpulse(xyz(d.map((x) => (x / r) * J) as Vec3), true)
    }
  }

  // ---- Main loop ---------------------------------------------------------

  step(): void {
    const t0 = performance.now()
    this.live.fill(0)
    this.ag[0] = this.ag[1] = 0
    for (const a of this.active) {
      const def = hazardByType.get(a.h.type)
      if (!a.live && a.t > -DT / 2) {
        a.live = true
        a.t = 0
        def?.start?.(this, a.h)
      }
      if (a.live) def?.step?.(this, a.h, a.t, DT)
      a.t += DT
    }
    // Work in the frame of the moving ground: shaking becomes a sideways pull on everything.
    this.world.gravity = { x: -this.ag[0], y: -G0, z: -this.ag[1] }
    this.burnFloors()
    if (this.topologyDirty) this.refreshTopology()

    this.stepBodies()
    if (this.topologyDirty) this.refreshTopology()

    for (let s = 0; s < SUBSTEPS; s++) {
      this.buildLoad()
      const { F, live } = this
      for (let i = 0; i < F.length; i++) F[i] += live[i]
      this.frame.step(F, DT / SUBSTEPS, ALPHA, ETA)
      this.recover()
      this.breakOverloaded()
      if (this.topologyDirty) this.refreshTopology()
    }
    this.time += DT
    this.solveMs += (performance.now() - t0 - this.solveMs) * 0.1
  }

  private buildLoad(): void {
    const { F, frame, b } = this
    F.set(this.dead)
    frame.addMemberLoads(F)
    for (let n = 0; n < this.nodeAlive.length; n++) {
      F[6 * n] -= frame.mass[6 * n] * this.ag[0]
      F[6 * n + 2] -= frame.mass[6 * n] * this.ag[1]
    }
    // P-delta: a leaning column under load pushes its top further over.
    const u = frame.u
    for (let i = 0; i < b.members.length; i++) {
      const m = b.members[i]
      const P = -this.axial[i]
      if (m.kind !== 'column' || P <= 0 || !frame.elements[i].alive) continue
      for (const c of [0, 2]) {
        const push = (P * (u[6 * m.b + c] - u[6 * m.a + c])) / m.L
        F[6 * m.b + c] += push
        F[6 * m.a + c] -= push
      }
    }
  }

  private recover(): void {
    const { b, frame } = this
    const u = frame.u
    this.maxUtil = 0
    for (let i = 0; i < b.members.length; i++) {
      if (!frame.elements[i].alive) continue
      const m = b.members[i]
      const part = b.memberPart[i]
      frame.forces(i, this.mf)
      this.axial[i] = this.mf.N
      checkMember(m, this.mf, this.Le[i], this.k * (1 - this.damage[part]), this.temp[i], this.check)
      let ut = this.check.util
      this.modes[i] = this.temp[i] > 400 ? `${this.check.mode} (heat)` : this.check.mode
      if (m.kind === 'column') {
        // Small-displacement theory stops making sense once a storey leans this far.
        const drift = Math.hypot(u[6 * m.b] - u[6 * m.a], u[6 * m.b + 2] - u[6 * m.a + 2]) / m.L
        if (drift > 0.1) ut = Math.max(ut, 1.01)
      }
      if (m.kind !== 'column' && Math.hypot(u[6 * m.a] - u[6 * m.b], u[6 * m.a + 1] - u[6 * m.b + 1], u[6 * m.a + 2] - u[6 * m.b + 2]) > 0.15 * m.L) {
        ut = Math.max(ut, 1.01)
        this.modes[i] = 'Lost its support'
      }
      this.util[part] = ut
      if (ut > this.maxUtil) this.maxUtil = ut
    }
  }

  private breakOverloaded(): void {
    if (this.maxUtil <= 1) return
    // Break the worst first; the rest get a chance to shed load before the next check.
    const limit = Math.max(1, 0.7 * this.maxUtil)
    for (let i = 0; i < this.b.members.length; i++) {
      const part = this.b.memberPart[i]
      if (this.frame.elements[i].alive && this.util[part] > limit) this.breakStanding(part, this.modes[i])
    }
  }

  // ---- Breaking the standing structure -----------------------------------

  private energyLimit(i: number): number {
    const p = this.b.parts[i]
    let E = 500
    if (p.kind === 'slab') E = this.floor.energy * this.floorStrength(i) * (this.b.panels[p.owner].area / 36)
    else if (p.kind === 'roof') E = 2e4
    else if (p.kind !== 'glass') E = breakEnergy(this.b.members[p.owner], this.k)
    return E * (1 - this.damage[i])
  }

  private forceLimit(i: number): number {
    const p = this.b.parts[i]
    if (p.kind === 'slab') return this.floor.force * this.floorStrength(i)
    if (p.kind === 'roof') return 2e5
    return p.kind === 'glass' ? 1e3 : breakForce(this.b.members[p.owner], this.k) * (1 - this.damage[i])
  }

  /** Dent a part: it keeps standing but loses strength. */
  private hurt(i: number, share: number): void {
    this.damage[i] = Math.min(0.95, this.damage[i] + 0.7 * share * (1 - this.damage[i]))
  }

  private record(label: string, cause: string): void {
    this.log.push({ t: this.time, label, cause })
  }

  private release(i: number): void {
    const c = this.partCollider[i]
    if (!c) return
    this.colliderPart.delete(c.handle)
    this.colliderBody.delete(c.handle)
    this.world.removeCollider(c, true)
    this.partCollider[i] = null
  }

  /** Take a part out of the frame without deciding what becomes of it. */
  private detach(i: number): void {
    const p = this.b.parts[i]
    this.release(i)
    this.util[i] = 0
    this.topologyDirty = true
    if (p.kind === 'slab') for (const e of this.panelElems[p.owner]) this.frame.removeElement(e)
    else if (p.kind !== 'glass' && p.kind !== 'roof') this.frame.removeElement(p.owner)
  }

  private breakStanding(i: number, cause: string, vel?: Vec3): void {
    if (this.state[i] !== STANDING) return
    const p = this.b.parts[i]
    if (p.kind === 'glass') return this.shatter(i)
    if (p.kind !== 'slab' && p.kind !== 'roof') this.record(p.label, cause)
    const v = vel ?? this.nodeVelocity(p.nodes)
    this.detach(i)
    this.spawn([i], v, [0, 0, 0], null)
    this.effects.push({ type: 'dust', pos: this.worldPos(i), size: p.kind === 'slab' ? 1.5 : 0.6 })
  }

  private shatter(i: number): void {
    if (this.state[i] === GONE) return
    this.effects.push({ type: 'glass', pos: this.worldPos(i), size: 1 })
    const body = this.partBody[i]
    if (body) body.parts = body.parts.filter((x) => x !== i)
    this.partBody[i] = null
    this.state[i] = GONE
  }

  private nodeVelocity(nodes: number[]): Vec3 {
    const v: Vec3 = [0, 0, 0]
    for (const n of nodes) for (let c = 0; c < 3; c++) v[c] += this.frame.v[6 * n + c] / nodes.length
    const s = Math.hypot(...v)
    return s > 12 ? (v.map((c) => (c * 12) / s) as Vec3) : v
  }

  /** Spread a force on a part to the nodes that support it. */
  private pushNodes(i: number, f: Vec3): void {
    const nodes = this.b.parts[i].nodes
    for (const n of nodes) for (let c = 0; c < 3; c++) this.live[6 * n + c] += f[c] / nodes.length
  }

  // ---- What is still connected to what -----------------------------------

  /** Group parts into connected clusters. A slab needs two of its beams; glass and roofs need theirs. */
  private clusters(parts: number[]): { found: Map<number, number[]>; loose: number[]; find: (n: number) => number } {
    const { b } = this
    const parent = new Map<number, number>()
    const find = (n: number): number => {
      let r = n
      for (let p = parent.get(r); p !== undefined && p !== r; p = parent.get(r)) r = p
      while (n !== r) {
        const next = parent.get(n)!
        parent.set(n, r)
        n = next
      }
      return r
    }
    const have = new Set<number>()
    for (const i of parts) {
      const p = b.parts[i]
      if (p.kind === 'slab' || p.kind === 'glass' || p.kind === 'roof') continue
      have.add(p.owner)
      for (const n of p.nodes) if (!parent.has(n)) parent.set(n, n)
      parent.set(find(p.nodes[0]), find(p.nodes[1]))
    }
    const found = new Map<number, number[]>()
    const loose: number[] = []
    for (const i of parts) {
      const p = b.parts[i]
      let root = -1
      if (p.kind === 'slab') {
        const roots = b.panels[p.owner].beams.filter((m) => have.has(m)).map((m) => find(b.members[m].a))
        if (roots.length >= 2 && roots.every((r) => r === roots[0])) root = roots[0]
      } else if ((p.kind !== 'glass' && p.kind !== 'roof') || have.has(p.owner)) root = find(p.nodes[0])
      const list = found.get(root)
      if (root < 0) loose.push(i)
      else if (list) list.push(i)
      else found.set(root, [i])
    }
    return { found, loose, find }
  }

  private refreshTopology(): void {
    const { b } = this
    const standing: number[] = []
    for (let i = 0; i < b.parts.length; i++) if (this.state[i] === STANDING) standing.push(i)
    const { found, loose, find } = this.clusters(standing)
    const grounded = new Set<number>()
    b.nodeFixed.forEach((fixed, n) => fixed && grounded.add(find(n)))

    for (const i of loose) {
      if (b.parts[i].kind === 'glass') this.shatter(i)
      else {
        const v = this.nodeVelocity(b.parts[i].nodes)
        this.detach(i)
        this.spawn([i], v, [0, 0, 0], null)
      }
    }
    for (const [root, parts] of found) {
      if (grounded.has(root)) continue
      const [v, w] = this.groupMotion(parts)
      for (const i of parts) this.detach(i)
      this.spawn(parts, v, w, null)
    }
    const used = new Uint8Array(this.nodeAlive.length)
    b.members.forEach((m, i) => {
      if (this.frame.elements[i].alive) used[m.a] = used[m.b] = 1
    })
    for (let n = 0; n < used.length; n++)
      if (this.nodeAlive[n] && !used[n]) {
        this.nodeAlive[n] = 0
        this.frame.killNode(n)
      }
    this.refreshLoads()
    this.refreshLengths()
    this.topologyDirty = false
  }

  /** Best rigid motion (linear, angular) for a set of parts about their centre of mass. */
  private groupMotion(parts: number[]): [Vec3, Vec3] {
    let m = 0
    const c = [0, 0, 0]
    const v: Vec3 = [0, 0, 0]
    const each = parts.map((i) => ({ p: this.b.parts[i], v: this.nodeVelocity(this.b.parts[i].nodes) }))
    for (const e of each) {
      m += e.p.mass
      for (let k = 0; k < 3; k++) {
        c[k] += e.p.mass * e.p.pos[k]
        v[k] += e.p.mass * e.v[k]
      }
    }
    for (let k = 0; k < 3; k++) {
      c[k] /= m
      v[k] /= m
    }
    const H = [0, 0, 0]
    const I = [1, 1, 1]
    for (const e of each) {
      const r = e.p.pos.map((x, k) => x - c[k])
      for (let k = 0; k < 3; k++) {
        const a = (k + 1) % 3
        const d = (k + 2) % 3
        H[k] += e.p.mass * (r[a] * e.v[d] - r[d] * e.v[a])
        I[k] += e.p.mass * (r[a] ** 2 + r[d] ** 2)
      }
    }
    return [v, H.map((h, k) => Math.max(-2, Math.min(2, h / I[k]))) as Vec3]
  }

  private refreshLoads(): void {
    const { b, dead, frame } = this
    dead.fill(0)
    // Each panel rests a quarter of its weight on each of its four edges.
    const line = new Float64Array(b.members.length)
    b.panels.forEach((p, i) => {
      const left = b.panelParts[i].filter((q) => this.state[q] === STANDING).length
      const share = (left * this.floor.load * b.spec.floorsPer * p.area) / 16
      if (left) for (const m of p.beams) line[m] += share / b.members[m].L
    })
    b.parts.forEach((p, i) => {
      if (p.kind === 'roof' && this.state[i] === STANDING) line[p.owner] += (p.mass * G0) / b.members[p.owner].L
    })
    const weight = new Float64Array(this.nodeAlive.length)
    b.members.forEach((m, i) => {
      const e = frame.elements[i]
      const own = e.alive ? m.A * m.mat.rho * G0 : 0
      const half = ((own + line[i]) * m.L) / 2
      const onBeam = m.kind === 'beam' && e.alive
      if (onBeam) e.w = own + line[i]
      for (const n of [m.a, m.b]) {
        if (!this.nodeAlive[n]) continue
        if (!onBeam) dead[6 * n + 1] -= half
        weight[n] += half
      }
    })
    for (let n = 0; n < weight.length; n++) if (this.nodeAlive[n]) frame.setMass(n, weight[n] / G0)
  }

  /** A column that has lost the beams holding it sideways buckles over a longer length. */
  private refreshLengths(): void {
    const { b, frame, columnAbove } = this
    const braced = (n: number) => b.nodeFixed[n] || this.beamsAtNode[n].every((axis) => !axis.length || axis.some((m) => frame.elements[m].alive))
    for (const start of columnAbove) {
      if (start < 0 || !frame.elements[start].alive) continue
      // Only start from the foot of an unbraced run.
      const foot = b.members[start].a
      const below = b.nodeBelow[foot]
      const under = below >= 0 ? columnAbove[below] : -1
      if (under >= 0 && frame.elements[under].alive && !braced(foot)) continue
      const run = [start]
      let L = b.members[start].L
      for (let top = b.members[start].b; !braced(top); ) {
        const next = columnAbove[top]
        if (next < 0 || !frame.elements[next].alive) break
        run.push(next)
        L += b.members[next].L
        top = b.members[next].b
      }
      for (const i of run) this.Le[i] = L
    }
    b.members.forEach((m, i) => {
      if (m.kind === 'beam') this.Le[i] = m.L / 2
      if (m.kind === 'brace') this.Le[i] = m.L
    })
  }

  // ---- Loose bodies ------------------------------------------------------

  private box(i: number, origin: Vec3): RAPIER.ColliderDesc {
    const p = this.b.parts[i]
    return RAPIER.ColliderDesc.cuboid(p.size[0] / 2, p.size[1] / 2, p.size[2] / 2)
      .setTranslation(p.pos[0] - origin[0], p.pos[1] - origin[1], p.pos[2] - origin[2])
      .setRotation({ x: p.quat[0], y: p.quat[1], z: p.quat[2], w: p.quat[3] })
      .setMass(p.mass)
      .setFriction(0.7)
      .setRestitution(0.05)
  }

  /** Make a rigid body from parts, either fresh from the frame or split off another body. */
  private spawn(parts: number[], v: Vec3, w: Vec3, from: Body | null): Body | null {
    const solid = parts.filter((i) => this.b.parts[i].kind !== 'glass')
    if (!solid.length) {
      for (const i of parts) this.shatter(i)
      return null
    }
    const origin: Vec3 = from ? from.origin : [0, 0, 0]
    const desc = RAPIER.RigidBodyDesc.dynamic()
    if (from) desc.setTranslation(...arr(from.rb.translation())).setRotation(from.rb.rotation())
    else {
      // Start from where the structure had already moved to.
      const d: Vec3 = [0, 0, 0]
      for (const i of solid) {
        const { pos, nodes } = this.b.parts[i]
        for (let c = 0; c < 3; c++) {
          origin[c] += pos[c] / solid.length
          for (const n of nodes) d[c] += this.frame.u[6 * n + c] / (solid.length * nodes.length)
        }
      }
      desc.setTranslation(...(origin.map((c, k) => c + Math.max(-1.5, Math.min(1.5, d[k]))) as Vec3))
    }
    desc.setLinearDamping(0.02).setAngularDamping(0.15)
    const rb = this.world.createRigidBody(desc)
    const big = solid.length > BIG
    const body: Body = { rb, parts: [...parts], origin, big, born: this.time, rest: null }
    for (const i of parts) {
      this.release(i)
      this.state[i] = MOVING
      this.partBody[i] = body
      this.util[i] = 0
      if (this.b.parts[i].kind === 'glass') continue
      const c = this.box(i, origin).setCollisionGroups(big ? G_CHUNK : G_LOOSE)
      if (solid.length > 1) c.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(5e4)
      const col = this.world.createCollider(c, rb)
      this.partCollider[i] = col
      this.colliderPart.set(col.handle, i)
      this.colliderBody.set(col.handle, body)
    }
    rb.recomputeMassPropertiesFromColliders()
    rb.setLinvel(xyz(v), true)
    rb.setAngvel(xyz(w), true)
    this.bodies.add(body)
    return body
  }

  private removeBody(body: Body): void {
    for (const i of body.parts) {
      this.release(i)
      this.state[i] = GONE
      this.partBody[i] = null
    }
    body.parts = []
    this.world.removeRigidBody(body.rb)
    this.bodies.delete(body)
  }

  private velocityAt(body: Body, p: Vec3, lin: Xyz = body.rb.linvel(), ang: Xyz = body.rb.angvel()): Vec3 {
    const c = body.rb.worldCom()
    const r = [p[0] - c.x, p[1] - c.y, p[2] - c.z]
    return [lin.x + ang.y * r[2] - ang.z * r[1], lin.y + ang.z * r[0] - ang.x * r[2], lin.z + ang.x * r[1] - ang.y * r[0]]
  }

  /** Knock parts off a falling chunk, then split what remains if it is no longer in one piece. */
  private shed(body: Body, parts: number[]): void {
    const going = parts.filter((i) => this.partBody[i] === body)
    if (body.parts.length <= 1 || !going.length) return
    const crush = body.big
    const com = body.rb.worldCom()
    const spin = () => (this.rand() - 0.5) * 3
    for (const i of going) {
      const p = this.b.parts[i]
      const pos = this.worldPos(i)
      const v = this.velocityAt(body, pos)
      if (p.kind === 'column' || p.kind === 'beam' || p.kind === 'brace') this.record(p.label, 'Crushed in collapse')
      this.effects.push({ type: 'dust', pos, size: p.kind === 'slab' ? 2.5 : 1 })
      if (crush) {
        // Crushed material is squeezed outwards from under the block.
        const dx = pos[0] - com.x
        const dz = pos[2] - com.z
        const r = Math.hypot(dx, dz) + 1
        const s = 2 + 9 * this.rand()
        v[0] += (dx / r) * s
        v[2] += (dz / r) * s
        v[1] *= 0.5
      }
      const made = this.spawn([i], v, [spin(), spin(), spin()], body)
      if (made && pos[1] < 0.3) {
        const t = made.rb.translation()
        made.rb.setTranslation({ x: t.x, y: t.y + 0.3 - pos[1], z: t.z }, true)
      }
      // Concrete and masonry under a falling block are often ground to dust.
      const crumbles = p.kind === 'slab' ? this.floor.crumbles : p.kind !== 'glass' && p.kind !== 'roof' && this.b.members[p.owner].mat.brittle
      if (made && crush && crumbles && this.rand() < 0.3) this.removeBody(made)
    }
    body.parts = body.parts.filter((i) => this.partBody[i] === body)
    this.split(body)
  }

  private split(body: Body): void {
    const { found, loose } = this.clusters(body.parts)
    const lists = [...found.values()].sort((a, b) => b.length - a.length)
    const keep = lists.shift()
    const w = arr(body.rb.angvel())
    const move = (parts: number[]) => {
      const made = this.spawn(parts, [0, 0, 0], w, body)
      if (made) made.rb.setLinvel(xyz(this.velocityAt(body, arr(made.rb.worldCom()))), true)
    }
    for (const i of loose) {
      if (this.b.parts[i].kind === 'glass') this.shatter(i)
      else move([i])
    }
    for (const l of lists) move(l)
    body.parts = body.parts.filter((i) => this.partBody[i] === body)
    if (!keep) {
      this.removeBody(body)
      return
    }
    body.rb.recomputeMassPropertiesFromColliders()
    const solid = body.parts.filter((i) => this.partCollider[i])
    if (body.big && solid.length <= BIG) {
      body.big = false
      for (const i of solid) this.partCollider[i]!.setCollisionGroups(G_LOOSE)
    }
  }

  private stepBodies(): void {
    this.stepCrafts()
    this.crackGlass()
    if (!this.bodies.size) return
    const before = new Map<Body, { at: Xyz; lin: Xyz; ang: Xyz }>()
    for (const body of this.bodies) {
      if (body.rest && this.state[body.rest.part] !== STANDING) body.rest = null
      if (body.rb.isSleeping()) {
        if (body.rest) this.pushNodes(body.rest.part, body.rest.f)
      } else body.rest = null
      before.set(body, { at: body.rb.translation(), lin: body.rb.linvel(), ang: body.rb.angvel() })
    }
    this.world.step(this.events)

    /** Energy each body has spent breaking things this step. */
    const spent = new Map<Body, number>()
    const broken: [number, Vec3][] = []
    const shedding = new Map<Body, Set<number>>()
    /** Energy each body has spent against things that did not give way. */
    const stopped = new Map<Body, number>()
    this.events.drainContactForceEvents((ev) => {
      const handles = [ev.collider1(), ev.collider2()]
      const part = handles.map((x) => this.colliderPart.get(x) ?? -1)
      const body = handles.map((x) => this.colliderBody.get(x) ?? null)
      let bite = 1
      for (let k = 0; k < 2; k++) {
        const c = part[1 - k] >= 0 && body[k] && !body[k]!.parts.length ? this.crafts.find((x) => x.body === body[k]) : null
        if (c) bite = c.bite
        if (!c || c.hit) continue
        const at = before.get(c.body)!.at
        const n = rotate(c.body.rb.rotation(), [0, 0, c.nose])
        c.hit = [at.x + n[0], at.y + n[1], at.z + n[2]]
      }
      const f = arr(ev.totalForce())
      const raw = Math.hypot(...f)
      if (!(raw > 0)) return
      // Closing speed along the contact, from the velocities before impact.
      let vn = 0
      let inv = 0
      for (let k = 0; k < 2; k++) {
        const bd = body[k]
        const pre = bd && before.get(bd)
        if (!bd || !pre) continue
        const vb = this.velocityAt(bd, part[k] >= 0 ? this.worldPos(part[k]) : arr(bd.rb.translation()), pre.lin, pre.ang)
        vn += ((k ? -1 : 1) * (vb[0] * f[0] + vb[1] * f[1] + vb[2] * f[2])) / raw
        inv += 1 / bd.rb.mass()
      }
      if (!inv) return
      vn = Math.abs(vn)
      const E = (0.5 * bite * vn * vn) / inv
      // Crumpling also spreads the stop over a longer time, so the peak force is lower.
      const F = vn > 1 ? raw * bite : raw
      for (let k = 0; k < 2; k++) {
        const i = part[k]
        if (i < 0) continue
        const own = body[k]
        const other = body[1 - k]
        const limit = this.energyLimit(i)
        const cap = this.forceLimit(i)
        if (!own && other) {
          const left = E - (spent.get(other) ?? 0)
          if ((vn > 1 && left > limit) || (F > cap && this.b.parts[i].kind !== 'column')) {
            broken.push([i, arr(before.get(other)!.lin)])
            spent.set(other, (spent.get(other) ?? 0) + limit)
          } else {
            if (vn > 1) this.hurt(i, Math.max(0, left) / limit)
            stopped.set(other, (stopped.get(other) ?? 0) + E)
          }
          // The reported force acts on the second collider of the pair.
          const s = ((k ? 1 : -1) * Math.min(F, cap)) / raw
          const push: Vec3 = [f[0] * s, f[1] * s, f[2] * s]
          this.pushNodes(i, push)
          if (vn < 0.5) other.rest = { part: i, f: push }
        } else if (own && own.parts.length > 1 && (F > cap || (vn > 1 && E > limit))) {
          let set = shedding.get(own)
          if (!set) shedding.set(own, (set = new Set()))
          if (!set.has(i)) {
            set.add(i)
            spent.set(own, (spent.get(own) ?? 0) + limit)
          }
        }
      }
    })

    for (const [body, set] of shedding) if (body.big) this.crushBelowGround(body, set, spent)

    // A body that smashed through carries on from where it was, less the energy spent.
    for (const [body, loss] of spent) {
      const pre = before.get(body)
      if (!pre) continue
      const KE = 0.5 * body.rb.mass() * Math.hypot(...arr(pre.lin)) ** 2
      if (!shedding.has(body) && (stopped.get(body) ?? 0) > 0.3 * KE) continue
      const s = Math.sqrt(Math.max(0, 1 - loss / Math.max(KE, 1)))
      const s0 = body.rb.gravityScale()
      const g = { x: this.world.gravity.x * s0, y: this.world.gravity.y * s0, z: this.world.gravity.z * s0 }
      body.rb.setTranslation({ x: pre.at.x + pre.lin.x * s * DT, y: pre.at.y + pre.lin.y * s * DT, z: pre.at.z + pre.lin.z * s * DT }, true)
      body.rb.setLinvel({ x: pre.lin.x * s + g.x * DT, y: pre.lin.y * s + g.y * DT, z: pre.lin.z * s + g.z * DT }, true)
      body.rb.setAngvel({ x: pre.ang.x * s, y: pre.ang.y * s, z: pre.ang.z * s }, true)
    }
    for (const [i, v] of broken) this.breakStanding(i, 'Hit by debris or impact', v.map((c) => c * 0.5) as Vec3)
    for (const [body, parts] of shedding) if (this.bodies.has(body)) this.shed(body, [...parts])
    this.tidy()
  }

  /** Everything a falling block has driven into the ground crushes at once. */
  private crushBelowGround(body: Body, set: Set<number>, spent: Map<Body, number>): void {
    for (const i of body.parts) {
      if (set.has(i) || !this.partCollider[i]) continue
      const p = this.b.parts[i]
      const q = body.rb.rotation()
      // Half-height of the rotated box.
      const reach = p.extent.reduce((h, s, k) => h + Math.abs(rotate(q, [k === 0 ? s / 2 : 0, k === 1 ? s / 2 : 0, k === 2 ? s / 2 : 0])[1]), 0)
      if (this.worldPos(i)[1] - reach > 0.05) continue
      set.add(i)
      spent.set(body, (spent.get(body) ?? 0) + this.energyLimit(i))
    }
  }

  private crackGlass(): void {
    const u = this.frame.u
    const near = this.crafts.filter((c) => !c.gone).flatMap(({ body: { rb }, probes, r }) => {
      const t = rb.translation()
      const q = rb.rotation()
      const reach = r + Math.hypot(...arr(rb.linvel())) * DT
      return probes.map((v) => {
        const o = rotate(q, v)
        return { at: [t.x + o[0], t.y + o[1], t.z + o[2]], reach }
      })
    })
    for (const i of this.glass) {
      if (this.state[i] !== STANDING) continue
      const p = this.b.parts[i]
      // Panes crack once their storey leans about 1 in 40.
      const n = p.nodes[0]
      const below = this.b.nodeBelow[n]
      let hit = Math.hypot(u[6 * n] - u[6 * below], u[6 * n + 2] - u[6 * below + 2]) > this.b.spec.storeyH / 40
      for (const c of near)
        if (Math.hypot(...c.at.map((x, k) => Math.max(0, Math.abs(x - p.pos[k]) - p.extent[k] / 2))) < c.reach) hit = true
      if (hit) this.shatter(i)
    }
  }

  /** Keep the number of loose bodies within what a browser can simulate. */
  private tidy(): void {
    const singles: Body[] = []
    for (const body of this.bodies) {
      if (!body.parts.length) continue
      const p = body.rb.translation()
      if (!isFinite(p.x) || Math.hypot(p.x, p.z) > 380 || p.y < -20) this.removeBody(body)
      else if (body.parts.length === 1) {
        singles.push(body)
        // Rubble squeezed together can squirt upwards; real rubble does not.
        const v = body.rb.linvel()
        if (v.y > 4 && this.time - body.born > 0.2) body.rb.setLinvel({ x: v.x * 0.7, y: 4, z: v.z * 0.7 }, true)
      }
    }
    const extra = singles.length - MAX_LOOSE
    if (extra <= 0) return
    singles.sort((a, b) => a.born - b.born)
    for (const body of singles.slice(0, extra)) this.removeBody(body)
  }

  // ---- Output ------------------------------------------------------------

  worldPos(i: number): Vec3 {
    const p = this.b.parts[i]
    const body = this.partBody[i]
    if (!body) return [...p.pos]
    const t = body.rb.translation()
    const r = rotate(body.rb.rotation(), p.pos.map((c, k) => c - body.origin[k]) as Vec3)
    return [t.x + r[0], t.y + r[1], t.z + r[2]]
  }

  /** Position and rotation of every part, seven floats each. */
  writePoses(out: Float32Array, exaggerate: number): void {
    const { b, frame } = this
    const u = frame.u
    for (let i = 0; i < b.parts.length; i++) {
      if (this.state[i] === GONE) continue
      const p = b.parts[i]
      const o = 7 * i
      const [x, y, z, s] = p.quat
      const body = this.partBody[i]
      let at: Vec3
      let q: Xyz & { w: number }
      if (body) {
        at = this.worldPos(i)
        q = body.rb.rotation()
      } else {
        const d = [0, 0, 0]
        const rot = [0, 0, 0]
        const k = exaggerate / p.nodes.length
        for (const n of p.nodes)
          for (let c = 0; c < 3; c++) {
            d[c] += u[6 * n + c] * k
            if (p.kind === 'slab') rot[c] += u[6 * n + 3 + c] * k
          }
        if (p.kind === 'glass') {
          const below = b.nodeBelow[p.nodes[0]]
          for (let c = 0; c < 3; c++) d[c] = (d[c] + u[6 * below + c] * exaggerate) / 2
        } else if (p.kind !== 'slab') {
          // Turn the member to follow its ends: rotation = axis × relative movement / length.
          const [a, e] = p.nodes
          const L = b.members[p.owner].L
          const ax = [0, 1, 2].map((c) => (b.nodePos[3 * e + c] - b.nodePos[3 * a + c]) / L)
          const r = [0, 1, 2].map((c) => ((u[6 * e + c] - u[6 * a + c]) * exaggerate) / L)
          rot[0] = ax[1] * r[2] - ax[2] * r[1]
          rot[1] = ax[2] * r[0] - ax[0] * r[2]
          rot[2] = ax[0] * r[1] - ax[1] * r[0]
        }
        at = [p.pos[0] + d[0], p.pos[1] + d[1], p.pos[2] + d[2]]
        const l = Math.hypot(1, rot[0] / 2, rot[1] / 2, rot[2] / 2)
        q = { x: rot[0] / 2 / l, y: rot[1] / 2 / l, z: rot[2] / 2 / l, w: 1 / l }
      }
      out[o] = at[0]
      out[o + 1] = at[1]
      out[o + 2] = at[2]
      out[o + 3] = q.w * x + q.x * s + q.y * z - q.z * y
      out[o + 4] = q.w * y - q.x * z + q.y * s + q.z * x
      out[o + 5] = q.w * z + q.x * y - q.y * x + q.z * s
      out[o + 6] = q.w * s - q.x * x - q.y * y - q.z * z
    }
  }

  props(): PropView[] {
    const moving = this.crafts.filter((c) => !c.gone).map((c): PropView => {
      const q = c.body.rb.rotation()
      return { kind: c.kind, pos: arr(c.body.rb.translation()), quat: [q.x, q.y, q.z, q.w], scale: c.scale, pivot: c.pivot, hit: !!c.hit, swing: 0 }
    })
    return [...this.scenery, ...moving]
  }

  stats(): Stats {
    const { b, frame } = this
    let standing = 0
    b.members.forEach((_, i) => (standing += frame.elements[i].alive ? 1 : 0))
    let sway = 0
    for (let n = 0; n < this.nodeAlive.length; n++)
      if (this.nodeAlive[n]) sway = Math.max(sway, Math.hypot(frame.u[6 * n], frame.u[6 * n + 2]))
    return { time: this.time, failed: this.log.length, members: b.members.length, standing, sway, maxUtil: this.maxUtil, solveMs: this.solveMs }
  }
}
