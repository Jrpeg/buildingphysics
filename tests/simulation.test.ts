import { beforeAll, describe, expect, it } from 'vitest'
import { PRESETS } from '../src/presets'
import { DEFAULT_SPEC, FLOOR_LOAD, G0, type BuildingSpec } from '../src/sim/building'
import { initPhysics, Simulation } from '../src/sim/simulation'

beforeAll(() => initPhysics())

const spec = (s: Partial<BuildingSpec> = {}): BuildingSpec => ({ ...DEFAULT_SPEC, storeys: 10, ...s })

function play(sim: Simulation, seconds: number) {
  for (let i = 0; i < seconds * 60; i++) sim.step()
  return sim.stats()
}

function scenario(name: string, s = spec()) {
  const sim = new Simulation(s)
  for (const h of PRESETS.find((p) => p.name === name)!.hazards(s)) sim.addHazard(h)
  return sim
}

describe('tower', () => {
  it('ground columns carry the whole weight of the building', () => {
    const sim = new Simulation(spec())
    const f = { N: 0, My: 0, Mz: 0, V: 0 }
    let total = 0
    sim.b.members.forEach((m, i) => {
      if (m.kind !== 'column' || m.storey !== 1) return
      sim.frame.forces(i, f)
      total -= f.N
    })
    const floors = FLOOR_LOAD * 18 * 18 * 10
    const steel = sim.b.members.reduce((s, m) => s + m.A * m.L * 7850 * G0, 0)
    expect(total).toBeGreaterThan(floors)
    expect(Math.abs(total / (floors + steel) - 1)).toBeLessThan(0.02)
  })

  it('stands still and intact when left alone', () => {
    const s = play(new Simulation(spec({ storeys: 20 })), 5)
    expect(s.failed).toBe(0)
    expect(s.maxUtil).toBeLessThan(0.75)
    expect(s.sway).toBeLessThan(0.01)
  })

  it('survives losing one corner column, but not when badly under-designed', () => {
    const ok = play(scenario('Lose one column'), 6)
    expect(ok.standing).toBe(ok.members - 1)
    const weak = play(scenario('Lose one column', spec({ storeys: 20, strength: 0.5 })), 6)
    expect(weak.failed).toBeGreaterThan(5)
  }, 60000)

  it('comes down when every ground column is cut', () => {
    const sim = scenario('Controlled demolition')
    const s = play(sim, 12)
    expect(s.standing).toBeLessThan(s.members * 0.1)
    for (let i = 0; i < sim.b.parts.length; i++) if (sim.state[i] === 1) expect(sim.worldPos(i)[1]).toBeGreaterThan(-2)
  }, 120000)

  it('debris lying on a floor pushes the frame down, not up', () => {
    const sim = new Simulation(spec({ storeys: 2 }))
    const before = sim.frame.u.slice()
    sim.spawnBall([3, 9, 3], 3000, [0, 0, 0])
    play(sim, 3)
    const ball = sim.ballViews()[0]
    expect(ball.pos[1]).toBeGreaterThan(7)
    const roof = [0, 1, 2, 3].map((k) => sim.b.panels.at(-5)!.nodes[k])
    const drop = roof.reduce((s, n) => s + sim.frame.u[6 * n + 1] - before[6 * n + 1], 0)
    expect(drop).toBeLessThan(0)
  })

  it('the same scenario plays out the same way twice', () => {
    const a = play(scenario('Knock out one side'), 5)
    const b = play(scenario('Knock out one side'), 5)
    expect([a.failed, a.standing]).toEqual([b.failed, b.standing])
  }, 120000)
})
