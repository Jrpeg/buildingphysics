# Building Physics: plan

Live at https://buildingphysicspri.vercel.app: 17 buildings, 9 materials for frames and floors, 13 hazards, 8 scenarios, scenery.
See README.md for how the code fits together. When something ships, move it from "Later" to "Done".

## Done

### Buildings
- First nine: office tower, Monadnock, Hōryū-ji, Mjøstårnet, Empire State, Flatiron, Eiffel, Ingalls, Pisa.
- Eight more: Great Pyramid, Colosseum, Taj Mahal, World Trade Center, Sagrada Família, Petronas, Willis, Burj Khalifa. Each has its own shape.
- The camera pulls back to fit spires and wide buildings.

### Physics
- Frame solver, progressive collapse, falling debris, and 13 hazards from a single cut to a meteor.
- Floors in all nine materials, each with its own weight, stiffness and punch-through strength.
- Floors feel fire: they weaken by material and fall. Timber keeps burning once lit. Windows crack.
- The Great Pyramid behaves as a solid pile rather than a frame.

### Interface
- Building and readings on the left, hazards and scenarios on the right.
- Eight collapsible sections with a soft yellow outline. They remember whether they are open.
- Section bars stay on screen, stacked at the top or bottom. Clicking a pinned bar jumps to its section.
- Building settings are a grid of tiles: minus, number, plus, or type a value.
- Below 1000 px, Hazards, Building and Failures are tabs. The phone bar fits without swiping.

## To decide

- **World Trade Center and aircraft.** Together they let people recreate 9/11. Before this goes beyond alpha, either turn off aircraft for that building or leave it out.
- **Emojis on the section bars.** Keep them, or go plainer.

## Later

- Replay: scrub back through a collapse from any angle.
- Share link: building and hazards in the URL.
- Results table: compare the last few runs.
- Hazard settings as tiles, to match building settings.
- Fire that spreads between storeys, and burning floors that heat the frame.
- A smoother dome for the Taj Mahal.
- Speed: a big World Trade Center collapse runs at roughly a quarter of real time.
