# Building Physics: plan

Everything before this is built and live: 9 buildings, 9 materials, 13 hazards, 8 scenarios, scenery.
See README.md for how the code fits together. Delete each item below once it ships.

## Next: swap the side panels

Layout and styling only. No changes to physics, hazards or scenarios.

### Left panel: the building and its readings
Top to bottom:
1. Title
2. **Buildings**: icon grid in the same style as the hazard grid. Always visible, replacing the dropdown list. The chosen building is highlighted, with its facts and one-line blurb underneath.
3. **Readings**: time, speed, peak load, sway, broken, standing. The load colour key goes here too, shown only in Loads view.
4. **Failures**: scrolls inside its own area
5. **Building settings**: collapsible, as now

### Right panel: breaking it
Top to bottom:
1. **Hazards**: icon grid, as now
2. **Hazard tweaks**: sliders and hint for the chosen hazard
3. **Scenarios**: presets, then the user's saved ones
4. **This run**: what is queued, with Save and Clear

The bottom bar (run, reset, speed, view, sway) stays where it is.

### Where to change it
- `index.html`: move the sections between `#left` and `#right`. Keep the element ids, because `main.ts` finds everything by id. `#gallery` (a `<details>`) and `#current` go away.
- `src/main.ts`: `gallery()` draws the grid, copying how `refresh()` draws `#tools`. `loadTemplate()` still closes `#gallery`; remove that line.
- `src/templates.ts`: add a short label for the grid, such as "Empire State" or "Pisa". Keep `name` unchanged: saved scenarios and tests look buildings up by it.
- `src/style.css`: share the `.tools` grid style. The panel rules are tied to `#left` and `#right` (widths, scrolling, `.grow`, and the 1000 px and 640 px breakpoints), so they must swap too.

### Watch for
- **Height:** the left panel now holds a grid, readings, failures and settings. Failures must keep a usable height at 1440 × 900, including with settings open.
- **Phones:** today `#right` is the readings strip along the top and `#left` is the bottom sheet. After the swap, keep readings on top and hazards in the bottom sheet, and make sure buildings can still be reached.
- **Medium widths:** below 1000 px, failures and settings are hidden today. Hazards must not be caught by that rule once they move.

### Done when
- `npm test` and `npm run build` pass.
- Checked in a browser at 1440 × 900, about 900 px wide, and 390 × 844: pick a building, aim a hazard, adjust it, run, load a scenario, save, clear.
- Pushed to `main`, and the new version is confirmed live at https://buildingphysicspri.vercel.app (takes about 3 minutes).
