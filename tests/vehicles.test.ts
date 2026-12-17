import { beforeAll, describe, expect, it } from 'vitest'
import { HAZARDS, hazardByType, type Vec3 } from '../src/hazards'
import { initPhysics, Simulation } from '../src/sim/simulation'
import { TEMPLATES } from '../src/templates'

beforeAll(() => initPhysics())

const office = TEMPLATES[0].spec
/** Aim at a column on the front face and run for a while. */
function crash(type: string, storey: number, params: Record<string, number> = {}, seconds = 8, spec = office, ix = 1) {
  const sim = new Simulation(spec)
  const def = hazardByType.get(type)!
  // Set-back towers have no column on the outermost row higher up.
  let iz = spec.nz - 1
  while (sim.b.columnAt(storey, ix, iz) < 0) iz--
  const part = sim.b.memberPart[sim.b.columnAt(storey, ix, iz)]
  const point = [...sim.b.parts[part].pos] as Vec3
  sim.addHazard({ type, params: { ...Object.fromEntries(def.params.map((p) => [p.key, p.value])), ...params }, target: { part, point, from: [point[0], point[1] + 5, sim.b.depth / 2 + 80] } })
  const hits = new Set<number>()
  for (let i = 0; i < seconds * 60; i++) {
    sim.step()
    sim.props().forEach((p, k) => p.hit && hits.add(k))
  }
  const s = sim.stats()
  const out = { hits: hits.size, failed: s.failed, left: s.standing / s.members, finite: sim.props().every((p) => p.pos.every(Number.isFinite)), props: sim.props(), glass: sim.b.parts.filter((p, i) => p.kind === 'glass' && sim.state[i]).length }
  sim.dispose()
  return out
}

describe('things sent into the building', () => {
  for (const h of HAZARDS.filter((h) => h.outside && h.type !== 'ball' && h.type !== 'projectile'))
    it(`${h.label} reaches its target`, () => {
      const r = crash(h.type, ['truck', 'bike'].includes(h.type) ? 1 : 8)
      expect(r.finite).toBe(true)
      expect(r.hits).toBeGreaterThan(0)
    }, 60000)

  it('a steel tower survives a helicopter', () => {
    const r = crash('helicopter', 8, {}, 12)
    console.log('HELI', r.failed, r.left)
    expect(r.left).toBeGreaterThan(0.9)
  }, 120000)

  it('the Empire State Building survives a bomber, as it did in 1945', () => {
    const r = crash('plane', 33, {}, 12, TEMPLATES[4].spec, 3)
    console.log('B25', r.failed, r.left)
    expect(r.left).toBeGreaterThan(0.9)
  }, 120000)

  it('a truck does more harm than a motorbike', () => {
    const bike = crash('bike', 1)
    const truck = crash('truck', 1, { speed: 40, mass: 40 })
    expect(bike.left).toBe(1)
    expect(truck.failed).toBeGreaterThan(0)
  }, 400000)
})
