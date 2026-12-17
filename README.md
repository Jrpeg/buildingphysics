# Building Physics

A 3D browser sandbox. Build a steel tower, choose how to damage it, and watch the loads decide how it falls.

It is a simulation toy and learning tool. Do not use it to judge real buildings.

## Run it

```
npm install
npm run dev     # local server
npm test        # solver and collapse tests
npm run build   # type-check and build to dist/
```

## How it works

- `src/sim/frame.ts`: 3D frame solver. Finds the force in every column and beam, stepping through time.
- `src/sim/capacity.ts`: how much a member can carry, including buckling and heat.
- `src/sim/building.ts`: generates the tower and sizes its members for their materials.
- `src/sim/layouts.ts`: tower shapes, such as the wedge, dome, spires and lattice.
- `src/sim/materials.ts`: strength, weight, toughness and heat behaviour of each material.
- `src/sim/simulation.ts`: joins the frame solver to Rapier, which moves anything that has broken loose. Impacts feed back as loads.
- `src/worker.ts`: runs all of that off the main thread.
- `src/ui/`, `src/main.ts`: drawing and controls.

## Add a hazard

Write a module in `src/hazards/` that exports a `HazardDef`, then list it in `src/hazards/index.ts`. Its controls are generated from `params`.

## Add a building or material

Add a building to `src/templates.ts` or a material to `src/sim/materials.ts`. Both appear in the page by themselves. Floors have their own list, `FLOORS`, in the same file.

## Deploying

Every push to `main` goes live at https://buildingphysicspri.vercel.app. Vercel runs the tests, then builds (`vercel.json`). If either fails, the live site stays as it was.

## Known simplifications

- The famous buildings copy the real ones' size, shape and main material, not their actual framing.
- The tallest towers model two or three real floors as one storey.
- The Great Pyramid is 286 giant blocks. They stay wedged after cracking, as a solid pile would.
- Material strengths are rounded typical values.
- Vehicles are rigid boxes. A set share of their impact energy reaches the building, standing in for crumpling. Aircraft are tuned so the Empire State Building survives a 10 t bomber, as it did in 1945.
- The trebuchet always has the range to reach its target.
- The park and roads are scenery. Nothing collides with them.
- In brick, stone and plain concrete, beams rest on their supports rather than being fixed to them.

- Members are elastic until they break. An allowance for plastic bending is built into their capacity.
- Joints are as strong as the members they connect.
- A large block that breaks free stays rigid and crushes from the point of contact.
- Falling blocks pass through loose rubble, and the oldest rubble is removed past 1,200 pieces.
- Blast ignores shielding by walls or floors.
- Fire stays on the storeys it starts on. Burning timber floors do not heat the frame, and nothing cools down.
