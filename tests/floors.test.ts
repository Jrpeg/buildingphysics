import { beforeAll, describe, expect, it } from 'vitest'
import { projectile } from '../src/hazards/projectile'
import { FLOORS, type FloorId } from '../src/sim/materials'
import { initPhysics, Simulation } from '../src/sim/simulation'
import { TEMPLATES } from '../src/templates'

beforeAll(() => initPhysics())

const office = TEMPLATES[0].spec
// Its walls have a set thickness, so they do not grow to suit a heavier floor.
const monadnock = TEMPLATES[1].spec

/** Floor pieces lost to a cannonball dropped onto the roof slab. */
function punched(floors: FloorId, speed: number): number {
  const sim = new Simulation({ ...office, floors })
  const part = sim.b.parts.map((p) => p.kind).lastIndexOf('slab')
  const [x, y, z] = sim.b.parts[part].pos
  sim.addHazard({ type: 'projectile', params: { ...Object.fromEntries(projectile.params.map((p) => [p.key, p.value])), speed, mass: 5 }, target: { part, point: [x, y, z], from: [x, y + 60, z] } })
  for (let i = 0; i < 3 * 60; i++) sim.step()
  const lost = sim.b.parts.filter((p, i) => p.kind === 'slab' && sim.state[i]).length
  sim.dispose()
  return lost
}

describe('floors', () => {
  for (const floors of Object.keys(FLOORS) as FloorId[])
    it(`${FLOORS[floors].name} can be carried by masonry walls`, () => {
      const sim = new Simulation({ ...monadnock, floors })
      for (let i = 0; i < 60; i++) sim.step()
      const s = sim.stats()
      sim.dispose()
      expect(s.standing).toBe(s.members)
      expect(s.maxUtil).toBeLessThan(0.8)
    }, 60000)

  it('steel floors resist punching best and brittle ones worst', () => {
    const bars = punched('concrete', 20)
    expect(punched('steel', 20)).toBeLessThan(bars)
    for (const f of ['plain', 'cement', 'brick', 'stone'] as const) expect(punched(f, 20)).toBeGreaterThan(bars)
  }, 60000)

  it('in a 600 °C fire timber and steel floors fall while reinforced concrete and stone hold', () => {
    const fallen = (floors: FloorId, peak: number) => {
      const sim = new Simulation({ ...office, storeys: 8, floors })
      sim.addHazard({ type: 'fire', params: { storey: 5, floors: 1, peak, time: 5 } })
      for (let i = 0; i < 20 * 60; i++) sim.step()
      const lost = sim.b.parts.filter((p, i) => p.kind === 'slab' && sim.state[i]).length
      sim.dispose()
      return lost
    }
    for (const f of ['timber', 'steel'] as const) expect(fallen(f, 600)).toBeGreaterThan(10)
    for (const f of ['concrete', 'stone'] as const) expect(fallen(f, 600)).toBe(0)
    // Only timber carries on burning after a cooler fire.
    expect(fallen('timber', 400)).toBeGreaterThan(10)
    expect(fallen('steel', 400)).toBe(0)
  }, 120000)
})
