/** Runs the simulation off the main thread and posts snapshots for drawing. */
import type { FrameMessage, ToWorker } from './protocol'
import { DT, initPhysics, Simulation } from './sim/simulation'

/** Longest stretch of stepping before a frame is shown, in ms. Past this, time runs slow. */
const BUDGET = 40

let sim: Simulation | null = null
let id = 0
let running = false
let speed = 1
let exaggerate = 1
let owed = 0
let last = 0
let rate = 0
let logged = 0

function post() {
  if (!sim) return
  const poses = new Float32Array(sim.b.parts.length * 7)
  sim.writePoses(poses, exaggerate)
  const state = sim.state.slice()
  const util = sim.util.slice()
  const msg: FrameMessage = { id, poses, state, util, balls: sim.ballViews(), stats: sim.stats(), effects: sim.effects, log: sim.log.slice(logged), rate }
  logged = sim.log.length
  sim.effects = []
  postMessage(msg, { transfer: [poses.buffer, state.buffer, util.buffer] })
}

function tick() {
  const now = performance.now()
  const elapsed = Math.min(100, now - last)
  last = now
  if (running && sim) {
    owed += (elapsed / 1000) * speed
    let steps = 0
    while (owed >= DT && performance.now() - now < BUDGET) {
      sim.step()
      owed -= DT
      steps++
    }
    if (owed > DT) owed = 0
    if (elapsed > 0) rate += ((steps * DT * 1000) / elapsed - rate) * 0.05
    if (steps) post()
  }
  setTimeout(tick, Math.max(0, 12 - (performance.now() - now)))
}

const ready = initPhysics()
onmessage = async (e: MessageEvent<ToWorker>) => {
  await ready
  const m = e.data
  if (m.type === 'build') {
    sim?.dispose()
    sim = new Simulation(m.spec)
    for (const h of m.hazards) sim.addHazard(h)
    id = m.id
    running = m.run
    rate = speed
    owed = logged = 0
    post()
  } else if (m.type === 'add') sim?.addHazard(m.hazard)
  else if (m.type === 'run') running = m.run
  else if (m.type === 'speed') speed = m.speed
  else {
    exaggerate = m.value
    post()
  }
}
ready.then(() => {
  last = performance.now()
  tick()
})
