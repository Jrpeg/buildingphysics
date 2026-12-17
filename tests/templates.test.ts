import { beforeAll, describe, expect, it } from 'vitest'
import type { HazardInstance } from '../src/hazards'
import { PRESETS } from '../src/presets'
import { initPhysics, Simulation } from '../src/sim/simulation'
import { MATERIALS, type MaterialId } from '../src/sim/materials'
import { buildBuilding, type BuildingSpec } from '../src/sim/building'
import { TEMPLATES } from '../src/templates'

beforeAll(() => initPhysics())

const get = (name: string) => TEMPLATES.find((t) => t.name.startsWith(name))!.spec
const wind = (speed: number): HazardInstance[] => [{ type: 'wind', params: { speed, dir: 0 } }]
const quake = (pga: number): HazardInstance[] => [{ type: 'quake', params: { pga, freq: 1.5, time: 10 } }]
const oneColumn = (s: BuildingSpec) => PRESETS.find((p) => p.name === 'Lose a column')!.hazards(s)

/** Share of members still standing afterwards. */
function left(spec: BuildingSpec, hazards: HazardInstance[], seconds = 8): number {
  const sim = new Simulation(spec)
  for (const h of hazards) sim.addHazard(h)
  for (let i = 0; i < seconds * 60; i++) sim.step()
  const s = sim.stats()
  sim.dispose()
  return s.standing / s.members
}

describe('famous buildings', () => {
  for (const t of TEMPLATES) it(`${t.name} stands up by itself`, () => expect(left(t.spec, [], 2)).toBe(1), 60000)

  it('brick stands in a gale but not a mild earthquake; the timber pagoda survives a stronger one', () => {
    expect(left(get('Monadnock'), wind(25))).toBe(1)
    expect(left(get('Monadnock'), quake(0.1))).toBeLessThan(0.2)
    expect(left(get('Hōryū-ji'), quake(0.2))).toBe(1)
  }, 120000)

  it('the timber tower needs its bracing', () => {
    expect(left(get('Mjøstårnet'), wind(25))).toBe(1)
    expect(left({ ...get('Mjøstårnet'), bracing: false }, wind(25))).toBeLessThan(0.2)
  }, 120000)

  it('steel bars let concrete bridge a lost column', () => {
    const s = get('Ingalls')
    expect(left(s, oneColumn(s))).toBeGreaterThan(0.99)
    const plain = { ...s, columns: 'concrete' as const, beams: 'concrete' as const }
    expect(left(plain, oneColumn(plain))).toBeLessThan(0.2)
  }, 120000)

  it('Pisa stands at 5.5 degrees and falls by 7', () => {
    expect(left({ ...get('Leaning'), lean: 5.5 }, [], 3)).toBe(1)
    expect(left({ ...get('Leaning'), lean: 7 }, [], 6)).toBeLessThan(0.2)
  })

  it('the Great Pyramid ignores a siege and outlasts a meteor that flattens the Burj Khalifa', () => {
    const hit = (name: string, preset: string) => left(get(name), PRESETS.find((p) => p.name === preset)!.hazards(get(name)), 10)
    expect(hit('Great Pyramid', 'Siege')).toBe(1)
    expect(hit('Great Pyramid', 'Meteor strike')).toBeGreaterThan(0.4)
    expect(hit('Burj', 'Meteor strike')).toBeLessThan(0.2)
  }, 180000)

  it('twin towers stand apart, and only Petronas has a bridge', () => {
    const across = (name: string) => buildBuilding(get(name)).members.filter((m) => m.kind === 'beam' && /E\d/.test(m.label)).length
    expect(across('World Trade')).toBe(0)
    expect(across('Petronas')).toBeGreaterThan(0)
  })

  it('wind passes through the Eiffel Tower', () => expect(left(get('Eiffel'), wind(45))).toBe(1), 60000)
})

describe('materials', () => {
  for (const id of Object.keys(MATERIALS) as MaterialId[])
    it(`a tower sized for ${MATERIALS[id].name.toLowerCase()} carries its own weight`, () => expect(left({ ...get('Office'), columns: id, beams: id }, [], 2)).toBe(1), 60000)
})
