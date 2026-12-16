# Building Physics: plan

> **Status:** a first version of all six milestones is built. Two things differ from the plan below.
> The solver steps through time from the start, so sudden failures and earthquakes are handled directly
> rather than with a load amplification factor. Fire moved up from "later ideas".

## Goal
A 3D browser sandbox: build a skyscraper, damage it in chosen ways, run the simulation and watch how it fails under gravity. Failure should follow from the structure's loads and stresses, not from scripted animation.

It is a simulation toy and learning tool, not a tool for designing real buildings.

## Approach
Solving stresses and tumbling debris are different problems, so use two layers:

1. **Structural solver (our code).** The building is a frame of nodes joined by columns and beams, each with a material and cross-section. We compute the force and stress in every member (3D direct stiffness method). Members over capacity break, loads redistribute and we solve again. This gives progressive collapse.
2. **Rigid-body physics (Rapier).** Pieces that lose their support become falling bodies. Their impacts feed back into the solver as loads on what is still standing.

## Stack
- TypeScript and Vite, deployed by Vercel
- Three.js for 3D rendering
- Rapier (`@dimforge/rapier3d-compat`) for collisions
- Web Worker for the solver, so the view stays smooth
- Vitest for tests

## Hazards
Each hazard is a self-contained module with its own settings, so more can be added. Several can be active in one run.

| Hazard | First version |
|---|---|
| Remove member | Click a column or beam to delete it |
| Projectiles | Fire from the camera; impact force damages members |
| Wrecking ball | Heavy body on a cable |
| Explosives | Place charges, set timing, detonate |
| Wind | Sideways pressure increasing with height |
| Earthquake | Time-varying ground acceleration |
| Later ideas | Fire (steel weakens with heat), overload, foundation failure |

## Milestones
Each one ends with something you can see on the Vercel URL.

1. **Scene:** project setup, ground, camera, a generated building (storeys and column grid adjustable).
2. **Solver:** gravity loads, members coloured by stress. Tested against textbook beam and column results.
3. **Failure:** click to remove a member, loads redistribute, overloaded members break.
4. **Collapse:** detached parts fall with Rapier and load what they hit.
5. **Hazards:** projectiles, wrecking ball, explosives, then wind and earthquake.
6. **Sandbox:** hazard picker, run, pause, reset, slow motion, saved scenarios.

## Risks
- **Speed.** Start around 20 storeys with a 4 × 4 column grid, measure, then scale up.
- **Dynamics.** A static solver misses the jolt of a sudden failure. Start with a load amplification factor; earthquakes need a proper time-stepping solver.
- **Buckling.** Slender columns fail before reaching material strength, so include an Euler buckling check from milestone 2.

## Starting assumptions
- Steel frame with concrete floor slabs
- SI units
- Desktop browser first
