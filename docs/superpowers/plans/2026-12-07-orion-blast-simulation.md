# Orion blast simulation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each charge of a Nuclear pulse (Project Orion) engine sets off a blast in the gas solver, drawn in place of the formula-drawn shell and fireball, with the push it gives the pusher plate shown beside the formula's thrust and efficiency.

**Architecture:** The numerical core of `src/render/fluidSim.ts` is lifted into shared GLSL text without changing a byte of what the existing programs compile. A new blast program (`src/render/blastSim.ts`) uses that core with its own boundaries, one solid (the plate), a time step that follows the gas, and a running total of pressure for measuring the push. Pure modules build the starting state (`src/physics/blast.ts`, `src/render/blastInputs.ts`) and run the per-charge cycle (`src/sim/blastCycle.ts`); `plume.ts` draws the grid with a small shader of its own over the sky.

**Tech Stack:** TypeScript, Vite, Vitest (node, no DOM), WebGL2 with `EXT_color_buffer_float`.

**Spec:** `docs/superpowers/specs/2026-12-07-orion-blast-simulation-design.md`. Read it first; this plan argues from it. Background: `docs/superpowers/specs/2026-12-03-orion-pulse-design.md` and the "A nuclear pulse engine" section of `docs/future-work.md`.

## Global Constraints

- Branch `orion-blast-sim`, cut from `origin/main`. More engines are landing on main the same day in `src/sim/runtime.ts`: `git fetch` and rebase before Task 6 and before the final review.
- Tests first, each watched failing. `npx vitest run`, `npx tsc --noEmit -p .` and `npm run build` green before each commit.
- Commit messages are one plain-English sentence saying what changed, as in `git log`.
- Every existing engine's simulated gas is unchanged to the last digit: `fingerprints()` and `engineFingerprint('f-1')` in `src/dev/accuracy.ts` give the same strings before and after.
- `src/physics/pulse.ts` is not edited. Readings, gauges, failures, thrust trace, sound level and share links do not change. No new `EngineConfig` field.
- The simulation is never tuned to match the published thrust. No constant is chosen by what it does to the gap.
- Every assumption about the charge is a named constant with a comment saying it is one and where it comes from, and is listed in `docs/future-work.md`.
- Existing pulse tests (`src/physics/pulse*.test.ts`, `src/render/pulseView.test.ts`, `src/ui/pulse.test.ts`, `src/ui/magPulse.test.ts`) pass unchanged except where a test pins wording or an offer the spec changes; say which in the commit.
- User-facing words in plain English, figures with units. No red except fire and the redline (DESIGN.md).
- The shader cannot be tested in node. It is checked in the browser through `src/dev/accuracy.ts` (start the `rocket-sim` dev server from `.claude/launch.json`, then in the page: `const acc = await import('/src/dev/accuracy.ts')`), and every measurement is recorded in `docs/future-work.md`.

## Review Focus

Conditions the spec implies that are most likely to bite, each pinned by a test in the task named:

1. **A slider dragged or the altitude swept while a blast runs.** The blast finishes on the settings it went off with; the row's gap is against the formula for those settings; nothing flashes or goes to NaN. (Task 5)
2. **The window resized or zoomed while a blast runs.** The gas is carried over and the plate and charge stay inside the grid; that blast gives no figure, since its running total was blurred. (Tasks 2 and 5)
3. **The tab hidden and shown again, or a frame that takes seconds.** One fresh blast starts; the solver is never asked for more than a frame's cap of steps. (Task 5)
4. **Slider ends on every world** (20 kt on 20 kg, 0.01 kt on 2,000 kg, 150 m standoff behind a 4 m plate, Venus's surface). Every number in the starting state is finite; a blast that cannot be afforded falls back to Drawn with a note; the page does not stall. (Tasks 1, 2, 4, 5)
5. **No float textures, a lost WebGL context, reduced motion, or a failure mid-blast.** The Drawn picture, with the menu saying why where it applies; a failure clears the grid. (Tasks 6 and 7)

---

### Task 0: Record the design

- [ ] **Step 1:** `git add docs/superpowers/specs/2026-12-07-orion-blast-simulation-design.md docs/superpowers/plans/2026-12-07-orion-blast-simulation.md` and commit: "Write the design and the build plan for simulating the Orion blast".

---

### Task 1: What a charge leaves behind

The starting state of one blast in SI units, from the figures the readings use. No grid here.

**Files:**
- Create: `src/physics/blast.ts`
- Test: `src/physics/blast.test.ts`

**Interfaces:**
- Consumes: `KT_J`, `SIGMA`, `CONE_HALF`, `BLAST_SHARE`, `debrisSpeed`, `PulseFigures` from `src/physics/pulse.ts`; `EngineConfig`.
- Produces:

```ts
/** Share of the yield that is the motion of the charge's own mass in a vacuum. An assumption: see the spec. */
export const KINETIC_SHARE = 0.25;
/** Heat that brings a kilogram of air to about 300,000 K, J/kg. An estimate. */
export const FIREBALL_HEAT_J_KG: number;
export interface BlastStart {
  /** The slug thrown at the plate: kg, and the sum of its parts' momenta along their own directions, N s */
  debrisMassKg: number;
  debrisMomentumNs: number;
  /** The rest of the charge, flying apart evenly: kg, and its energy, J */
  restMassKg: number;
  restEnergyJ: number;
  /** Motion of the whole charge, J: the slug's and the rest's together */
  kineticJ: number;
  /** X-ray heat left in the air, J, and the radius of the ball of air it heats, m (Infinity in a vacuum) */
  xrayHeatJ: number;
  fireballRadiusM: number;
  /** The air round the engine: kg/m3 and Pa (both 0 in a vacuum) */
  airDensity: number;
  airPressure: number;
  /** Ratio of specific heats for this blast */
  gamma: number;
  standoffM: number;
  plateRadiusM: number;
  debrisSpeed: number;
  chargeMassKg: number;
}
export function blastStart(cfg: EngineConfig, pulse: PulseFigures, airPressurePa: number): BlastStart;
```

**Rules the function follows (from the spec):**
- `debrisMassKg = SIGMA * cfg.pulseMassKg`; `debrisMomentumNs = debrisMassKg * pulse.debrisSpeed`.
- `kineticJ = KINETIC_SHARE * yield`; `restEnergyJ = kineticJ - 0.5 * debrisMassKg * debrisSpeed²`. (The slug's share is the same 7.3% of the yield at every setting, so this is always positive. The grid's slug has a spread of speeds and so a little more energy than this; Task 2 takes the difference out of the rest.)
- `xrayHeatJ = (BLAST_SHARE - KINETIC_SHARE) * yield` where there is air, 0 where `airDensity` is 0. `fireballRadiusM = cbrt(3 * xrayHeatJ / (4π * airDensity * FIREBALL_HEAT_J_KG))`.
- `gamma = 5/3 - (5/3 - 1.4) * airMass / (airMass + cfg.pulseMassKg)` with `airMass = (4/3)π * standoff³ * airDensity`, the same ball `pulse.ts` uses.

- [ ] **Step 1: Write the failing tests** in `src/physics/blast.test.ts`. Build `ten` from `getPreset('orion-10m')!.config`, `inSpace = simulate(ten, { altitudeKm: 1000, throttle: 1 })`, `onGround` at 0 km.

```ts
it('throws the slug the formulas throw', () => {
  const s = blastStart(ten, inSpace.pulse!, 0);
  expect(s.debrisMassKg).toBeCloseTo(SIGMA * 141, 9);
  expect(s.debrisMomentumNs).toBeCloseTo(SIGMA * 141 * 2e5, 3);
  expect(s.restMassKg).toBeCloseTo((1 - SIGMA) * 141, 9);
});
it('puts a quarter of the yield into motion in a vacuum and nothing into air', () => {
  const s = blastStart(ten, inSpace.pulse!, 0);
  expect(s.kineticJ).toBeCloseTo(0.25 * KT_J, -3);
  expect(s.restEnergyJ).toBeGreaterThan(0);
  expect(s.xrayHeatJ).toBe(0);
  expect(s.fireballRadiusM).toBe(Infinity);
  expect(s.gamma).toBeCloseTo(5 / 3, 9);
});
it('adds up to the formulas\' half of the yield in thick air, in a fireball metres across', () => {
  const s = blastStart(ten, onGround.pulse!, onGround.pa);
  expect((s.kineticJ + s.xrayHeatJ) / KT_J).toBeCloseTo(BLAST_SHARE, 9);
  expect(s.fireballRadiusM).toBeGreaterThan(2);
  expect(s.fireballRadiusM).toBeLessThan(15);
  expect(s.gamma).toBeCloseTo(1.4, 2);
});
it('moves smoothly from plasma to air as the air thickens', () => { /* gamma strictly falls from 100 km to 0 km in 5 km steps; fireballRadiusM strictly falls */ });
it('is finite and positive at both ends of every pulse slider on every world', () => { /* pulseYieldKt, pulseMassKg, pulseStandoffM, exitDia at RANGES min and max via rangesFor('pulse'), altitudes 0 and top, earth venus mars titan: every field finite or Infinity only for fireballRadiusM, masses and energies > 0 */ });
```

- [ ] **Step 2:** `npx vitest run src/physics/blast.test.ts`: fails, module missing.
- [ ] **Step 3: Implement `blastStart`.** Pick `FIREBALL_HEAT_J_KG` from a source (the energy of air at about 300,000 K; Glasstone and Dolan, or Zel'dovich and Raizer) and cite it in its comment; if no source gives it, use 1e9, say it is an estimate, and note it for Task 8's record. Confirm `KINETIC_SHARE` against a source the same way.
- [ ] **Step 4:** Tests pass; `npx tsc --noEmit -p .` clean.
- [ ] **Step 5: Commit** "Work out what a pulse charge leaves behind for the gas solver: its slug, the rest of its mass and the heat its X-rays leave in the air".

---

### Task 2: The blast on the grid

Units, the grid's extent, the starting cells, and the push from a reading. All pure.

**Files:**
- Create: `src/render/blastInputs.ts`
- Test: `src/render/blastInputs.test.ts`

**Interfaces:**
- Consumes: `BlastStart` (Task 1); `SIM_NX`, `SIM_NY` from `fluidSim.ts`; `CONE_HALF`.
- Produces:

```ts
/** What one solver unit is worth. Length is the plate's radius, speed the debris speed, mass the charge's. */
export interface BlastUnits { lengthM: number; speed: number; massKg: number; density: number; pressure: number; timeS: number; impulseNs: number }
export function blastUnits(start: BlastStart): BlastUnits;
/** The grid's extent in plate radii. x = 0 is the plate's face; the charge is at x = standoff; `upstream` radii lie behind the face. */
export interface BlastGrid { span: number; upstream: number; cell: number; plateCells: number; plateThickness: number; standoff: number }
/** `across` and `up`: how far the view reaches from the plate's face to the right edge, and from the centreline to the top, in plate radii. */
export function blastGrid(across: number, up: number, standoff: number): BlastGrid;
export interface BlastCells { state: Float32Array; scalar: Float32Array; ambient: { density: number; pressure: number }; maxSpeed: number }
export function blastCells(start: BlastStart, units: BlastUnits, grid: BlastGrid): BlastCells;
/** The push on the plate, N s, from the running totals of pressure in the rows beside its face and its back. */
export function platePush(face: Float32Array, back: Float32Array, grid: BlastGrid, units: BlastUnits): number;
/** Fewest cells across the plate's radius for a push to be worth showing. */
export const MIN_PLATE_CELLS = 12;
```

**Rules:**
- `density = massKg / lengthM³`, `pressure = density * speed²`, `timeS = lengthM / speed`, `impulseNs = massKg * speed`.
- `blastGrid`: `cell = span / SIM_NX`, sized in the 9% steps `gridLength` uses so a smooth zoom regrids now and then, not every frame. Whatever the view, it holds the plate out to at least 1.5 radii from the centreline, at least 1 radius behind the face, and the charge with at least `max(1, 0.25 * standoff)` radii beyond it. `plateThickness` is `max(3 * cell, 0.05)` (the solver's rule for walls gas must not leak through). `plateCells = floor(1 / cell)`.
- `blastCells`, in solver units, cell `(i, j)` centred at `x = (i + 0.5) * cell - upstream`, `r = (j + 0.5) * cell`, a ring of volume `2π r cell²`:
  - Vacuum stand-in where `airDensity` is 0: density `0.01 * debris mass / cone volume from charge to plate`, never below `1e-5`; pressure such that its speed of sound is 0.03.
  - Air otherwise, at `airDensity / units.density` and `airPressure / units.pressure`, plus the X-ray heat as internal energy `airDensity * FIREBALL_HEAT_J_KG` per volume in every cell within `fireballRadiusM` of the charge that the plate does not shadow from it.
  - The slug: mass and momentum per Task 1, inside the cone of `CONE_HALF` about the direction from the charge to the plate (toward -x), every part moving straight away from the charge, no part faster than 1.5 units. Radius of the slug's region: the larger of 6 cells and `0.08 * standoff`.
  - The rest: evenly round the charge in the same radius, carrying `restEnergyJ` less whatever extra the slug's spread of speeds holds.
  - `scalar` is density times the share that is the charge's own material. Cells inside the plate hold the ambient.
  - `maxSpeed` is the largest `|u| + c` over all cells.
- `platePush`: sum over rows `j < plateCells` of `(face[j] - back[j]) * 2π r_j cell²`, scaled by `1 / (plateCells * cell)²` so a plate that is not a whole number of cells across is not short-changed, times `units.impulseNs`.

- [ ] **Step 1: Write the failing tests.** With `s = blastStart(ten, inSpace.pulse!, 0)`, `u = blastUnits(s)`, `g = blastGrid(8, 3, s.standoffM / s.plateRadiusM)`, `c = blastCells(s, u, g)` and helpers `total(k)` summing component `k` times ring volume:

```ts
it('measures in plate radii, debris speeds and charge masses', () => {
  expect(u.lengthM).toBe(5); expect(u.speed).toBeCloseTo(2e5, 6); expect(u.impulseNs).toBeCloseTo(141 * 2e5, 3);
  expect(u.pressure).toBeCloseTo((141 / 125) * 4e10, -3);
});
it('holds the plate, a strip behind it and the charge with room, whatever the view', () => {
  for (const [across, up, standoff] of [[8, 3, 4.64], [1, 0.5, 4.64], [40, 20, 4.64], [3, 1, 75], [200, 90, 2.5]]) {
    const g = blastGrid(across, up, standoff);
    expect(g.upstream).toBeGreaterThanOrEqual(1);
    expect(g.span - g.upstream).toBeGreaterThanOrEqual(standoff + Math.max(1, 0.25 * standoff));
    expect(SIM_NY * g.cell).toBeGreaterThanOrEqual(1.5);
  }
});
it('regrids in steps, not on every frame of a zoom', () => { /* across 6..12 in 0.01 steps gives fewer than 12 distinct spans */ });
it('starts with the charge\'s mass, the slug\'s momentum toward the plate and a quarter of the yield', () => {
  const background = c.ambient.density * gridVolume;
  const within = (got: number, want: number, share: number) => expect(Math.abs(got / want - 1)).toBeLessThan(share);
  within(total(0) - background, 1, 0.02);
  within(totalScalar(), 1, 0.02);
  within(total(1), -SIGMA * (1 + Math.cos(CONE_HALF)) / 2, 0.02);   // axial momentum, toward the plate: the rest's cancels
  within(total(3) * u.massKg * u.speed ** 2, 0.25 * KT_J, 0.03);
});
it('heats only air in sight of the charge, and adds up to half the yield at sea level', () => { /* onGround: energy above ambient within 3% of 0.5 kt; a cell behind the plate on the centreline is at ambient pressure */ });
it('is finite everywhere at both ends of every pulse slider on every world', () => { /* as Task 1's sweep: every state and scalar value finite, density > 0, maxSpeed finite and > 0 */ });
it('turns a steady pressure on the face into force times time', () => {
  const face = new Float32Array(SIM_NY).fill(1), back = new Float32Array(SIM_NY);
  expect(platePush(face, back, g, u)).toBeCloseTo(Math.PI * u.impulseNs, -3);
  expect(platePush(face, face, g, u)).toBe(0);
});
```

- [ ] **Step 2:** Run; fails, module missing.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Tests pass; types clean.
- [ ] **Step 5: Commit** "Lay a charge's blast out on the solver's grid: its units, its extent, its starting cells and the push from a reading".

---

### Task 3: The blast program

**Files:**
- Modify: `src/render/fluidSim.ts` (lift the core into exported text; nothing else)
- Create: `src/render/blastSim.ts`
- Test: `src/render/fluidSim.core.test.ts`, `src/render/blastSim.test.ts`

**Interfaces:**
- Produces from `fluidSim.ts`: `export const GLSL_STATE` (the `RHO_MIN`/`P_MIN` constants, `toPrim`, `toCons`), `export const GLSL_FLUX` (`limited1`, `limited`, `floorState`, `riemann`, `faceFlux`), `export const PLUME_FRAG`, `export const PLUME_LEAN_FRAG`, and `VERT` exported. `FRAG` is rebuilt from the pieces.
- Produces from `blastSim.ts`:

```ts
export const BLAST_CFL = 0.45;
export interface BlastSetup { gamma: number; span: number; upstream: number; plateThickness: number; plateCells: number; maxSpeed: number }
/** Running totals of pressure over time, solver units, a value for each row of the grid. */
export interface PlateReading { face: Float32Array; back: Float32Array; stamp: number }
export interface BlastSim {
  readonly texture: WebGLTexture;        // density, momentum (x, r), energy
  readonly scalarTexture: WebGLTexture;  // R: the charge's material; G: running total of pressure x time
  /** Solver-units time since `start`, and steps taken by the last `advance`. */
  readonly time: number;
  readonly lastSteps: number;
  start(cells: BlastCells, setup: BlastSetup): void;
  /** Step until `time` reaches `until` or `maxSteps` have been taken, whichever is first. */
  advance(until: number, maxSteps: number): void;
  /** Carry the gas over to a grid of another extent. The running totals do not survive it. */
  regrid(span: number, upstream: number, plateThickness: number, plateCells: number): void;
  /** As `EngineSim.readColumns`: asks without waiting, returns the latest reading that has come back. */
  readPlate(stamp: number, ask: boolean): PlateReading | null;
  /** Still ambient gas, time zero. */
  clear(ambient: { density: number; pressure: number }, gamma: number): void;
}
/** Expects a full-screen triangle at vertex attribute 0, as `createFluidSim` does. Null without float render targets. */
export function createBlastSim(gl: WebGL2RenderingContext): BlastSim | null;
/** The time step for a grid cell and the fastest gas last seen. */
export function blastStep(cell: number, maxSpeed: number): number;
/** The blast program's fragment shader, for the test that it is built on the shared core. */
export const BLAST_FRAG: string;
```

- [ ] **Step 1: Record the baseline before touching `fluidSim.ts`.** Start the `rocket-sim` dev server, and in the page run `acc.fingerprints()` and `acc.engineFingerprint('f-1')`. Save the output to `docs/superpowers/plans/orion-blast-baseline.txt` (committed with this task). In node, print the SHA-256 of `FRAG` and of `LEAN_FRAG` as they stand (temporarily export them, or evaluate the file with a one-off script).
- [ ] **Step 2: Write the failing test** `src/render/fluidSim.core.test.ts`:

```ts
it('compiles the plume programs from the same text as before the core was shared', () => {
  expect(sha256(PLUME_FRAG)).toBe('<hash recorded in step 1>');
  expect(sha256(PLUME_LEAN_FRAG)).toBe('<hash recorded in step 1>');
});
it('shares one core', () => {
  for (const piece of [GLSL_STATE, GLSL_FLUX]) { expect(PLUME_FRAG).toContain(piece); expect(BLAST_FRAG).toContain(piece); }
});
```

- [ ] **Step 3:** Run; fails on the missing exports.
- [ ] **Step 4: Lift the core.** Cut the two blocks out of `FRAG` into `GLSL_STATE` and `GLSL_FLUX` and splice them back by interpolation so the string is identical. Export the names above. First test passes; second still fails.
- [ ] **Step 5: Write the failing tests** `src/render/blastSim.test.ts` (pure parts only):

```ts
it('takes the largest step the fastest gas allows, with a quarter over', () => {
  expect(blastStep(0.02, 1.6)).toBeCloseTo((BLAST_CFL * 0.02) / (1.25 * 1.6), 12);
});
it('has no housekeeping for open air and no nozzle', () => {
  for (const word of ['uRelax', 'uFire', 'inNozzle', 'uInlet', 'uSpike']) expect(BLAST_FRAG).not.toContain(word);
});
```

- [ ] **Step 6: Write `blastSim.ts`.** What its shader does, cell by cell:
  - State layout, ring geometry, two-stage step and NaN guard exactly as `fluidSim.ts`'s `main` (lines 558 to 582 and 624 to 629 there), from the shared core.
  - Neighbours: mirror image across the centreline; beyond every other edge, the edge cell itself (gas leaves freely). The plate is solid where `-plateThickness <= x < 0` and row `< plateCells`; a solid neighbour is replaced by mirror images as `fluidSim.ts` does, with the normal along x at the face and the back and along r at the rim. Solid cells hold the ambient.
  - No topping up of air, no clearing of wisps, no settling with the engine off.
  - Scalar target is `RG32F`. R is advected as today. G adds `dt * pressure` on the final stage of each step.
  - **The time step follows the gas.** A reduction pass writes the largest `|u| + c` in the grid to a small target (8 by 8 blocks, then one cell). It is read back without waiting, the way `EngineSim.readColumns` reads (`fenceSync`, a pixel-pack buffer), asked for once per `advance`. `advance` uses `blastStep(cell, fastest known)`: `setup.maxSpeed` until the first reading returns. A reading is a frame or two old; over a blast the fastest gas only slows, so an old reading errs toward a smaller step. The fastest known is never taken below 0.02.
  - `readPlate` reads G in the column whose cells touch the face (`x` just above 0) and the column just behind the plate's back.
  - `regrid` resamples as `fluidSim.ts`'s `RESAMPLE` does and zeroes G.
- [ ] **Step 7:** All tests pass; `npx tsc --noEmit -p .` and `npm run build` clean.
- [ ] **Step 8: Check the old gas is untouched.** Reload the page, run `acc.fingerprints()` and `acc.engineFingerprint('f-1')`: identical to the baseline file, character for character. If not, stop and find out why before going on.
- [ ] **Step 9: Commit** "Share the plume solver's core as text and build a blast program on it, with a plate, a time step that follows the gas and a running total of pressure".

---

### Task 4: The proving step

The spec's three unknowns, measured before any picture exists. **This task ends at a checkpoint with Owen.**

**Files:**
- Modify: `src/dev/accuracy.ts`
- Modify: `docs/future-work.md` (a new dated section, "Simulating the Orion blast", begun here)

**Interfaces:**
- Consumes: `createBlastSim`, `blastStart`, `blastUnits`, `blastGrid`, `blastCells`, `platePush`. The tool's `context()` gains the blast solver beside the other two.
- Produces (console tools, each returning rows for `console.table`):

```ts
/** No plate, still air: the blast wave's radius against 1.03 x (energy x time² / density)^(1/5), energy BLAST_SHARE of the yield. */
export function blastSedov(yieldKt = 1, where: Where = 0): { radiusOverStandoff: number; simulatedM: number; lawM: number; offPct: number }[];
/** A stock engine in a vacuum: when the debris arrives, what is conserved, and the push against the formula's. */
export function blastVacuum(preset = 'orion-10m'): { arrivalS: number; formulaS: number; arrivalOffPct: number; massDriftPct: number; energyDriftPct: number; pushNs: number; formulaNs: number; pushOffPct: number; badCells: number };
/** Steps for a blast to arrive and to run its course (three times its arrival), and the push at each. */
export function blastBudget(spec: EngineSpec, where: Where = 1000): { stepsToArrive: number; stepsToFinish: number; pushAtArrivalNs: number; pushAtTwiceNs: number; pushAtFinishNs: number; badCells: number };
/** Every pulse slider at both ends on every world, at the surface and the top: steps to arrive, and anything not a number. */
export function blastEnds(): { case: string; stepsToArrive: number; badCells: number }[];
/** Milliseconds a frame for `steps` steps of the blast program, timed over 120 frames with `gl.finish()`. */
export function blastCost(steps: number): number;
```

- [ ] **Step 1:** Write the five tools. "Arrival" is the first time the running total of pressure at the centre of the face rises above its ambient share; the blast wave's radius is the farthest cell along a line through the charge at right angles to the axis whose pressure is twice the ambient.
- [ ] **Step 2: Measure**, in the browser, and paste each table into the new section of `docs/future-work.md`:
  - `blastSedov()` at sea level. Aim: within 10% from a third of the standoff outward.
  - `blastVacuum('orion-10m')` and `('orion-20m')`. Aims: arrival within 5%; mass and energy held to 2% until the first gas leaves the grid.
  - `blastBudget` for both stock engines at 1,000 km, and for the 10 m with `pulseYieldKt: 0.15` at 0 km.
  - `blastEnds()`.
  - `blastCost(32)`, `blastCost(64)`, `blastCost(128)`, and the machine it was measured on.
  - `acc.fingerprints()` and `acc.engineFingerprint('f-1')` again.
- [ ] **Step 3: Set three numbers from the measurements** and write beside each, in the record, the measurement it came from. They are constants of Task 5's module; give them here as a short table in the record:
  - `MAX_BLAST_STEPS`: the most steps a frame that keeps a frame under 12 ms on the machine measured, not above 128.
  - `SIM_ARRIVAL_S`: the flash-to-kick time on screen for the simulated picture: 0.25 if both stock engines in a vacuum reach the plate in a quarter second at that many steps at 60 frames a second, else the smallest of 0.3, 0.35, 0.4, 0.5 that lets them.
  - `RUN_ARRIVALS`: how many arrival times a blast needs for 98% of its final push, from `blastBudget`, rounded up to a half; the spec's starting figure is 3.
- [ ] **Step 4: Commit** "Measure the blast program against the point-blast law, a vacuum arrival, what it conserves and what a frame affords, and record it".
- [ ] **Step 5: CHECKPOINT. Stop and report to Owen:** each aim, met or missed and by how much; the simulated push against the formula's for both stock engines (expect it larger: the gas bounces); which slider ends cannot be afforded; the three numbers chosen. Wait for his go-ahead before Task 5. A miss is not tuned away. If air cannot be afforded even at the stock engines, say so and ask whether to ship vacuum simulated and air drawn.

---

### Task 5: The cycle of one charge

Everything the frame loop decides about blasts, as pure functions.

**Files:**
- Create: `src/sim/blastCycle.ts`
- Modify: `src/render/pulseView.ts` (`cyclePhase` takes the arrival time), `src/sim/stageRules.ts`, `src/render/simFigures.ts`
- Test: `src/sim/blastCycle.test.ts`; additions to `src/sim/stageRules.test.ts`

**Interfaces:**
- Consumes: `BlastUnits`, `BlastGrid`, `MIN_PLATE_CELLS` (Task 2); `blastArrival` from `pulseView.ts`; the three numbers from Task 4.
- Produces:

```ts
// pulseView.ts: the default keeps every existing caller and test as it is.
export function cyclePhase(t: number, periodS: number, arrivalS = ARRIVAL_S): { charge: number; flash: number; shell: number; sinceKick: number };

// simFigures.ts: what a figure is compared with, when that is not the reading now showing.
export interface SimulatedFigures { thrust: number; massFlow: number; isp: number; against?: { thrust: number; isp: number } }

// stageRules.ts
/** True for a nuclear pulse engine: its blast can be simulated. Not a magnetic pulse engine's. */
export function blastOffered(cfg: EngineConfig): boolean;
/** Which picture a pulse engine gets. */
export function blastPicture(o: { offered: boolean; mode: PlumeMode; available: boolean; calm: boolean; failed: boolean; unaffordable: boolean }): 'sim' | 'drawn';
// NO_PULSE_SIMULATION_NOTE and noSimulationNote keep their names; Task 7 changes their words.

// blastCycle.ts
export const SIM_ARRIVAL_S: number; export const RUN_ARRIVALS: number; export const MAX_BLAST_STEPS: number;   // from Task 4
/** One charge's blast, from its flash. */
export interface BlastRun {
  flashS: number;                 // clock time of the flash
  periodS: number;
  arrivalRealS: number;           // the formula's arrival, real seconds
  units: BlastUnits;
  formula: { thrust: number; isp: number; rate: number; massKg: number };   // for the settings it went off with
  regridded: boolean;             // the view changed while it ran
  plateCells: number;
  arrivedAtS: number | null;      // clock time the solver's clock passed the formula's arrival
  early: number | null;           // the push at the first reading, N s
}
/** True when a new charge goes off between two frames. A gap of many periods is still one charge. */
export function chargeFired(prevS: number, nowS: number, periodS: number): boolean;
/** The solver-units time the gas should have reached: even slow motion, the formula's arrival landing on the kick. */
export function simTarget(nowS: number, run: BlastRun): number;
/** When to take the two readings of the push: at 0.8 of the run and at its end. */
export function readingDue(nowS: number, run: BlastRun): 'early' | 'late' | null;
/** The figures from a finished blast, or the note that says why there are none. */
export function blastOutcome(run: BlastRun, late: number | null): { figures: SimulatedFigures | null; note: string };
/** Times slower than life the blast was shown, once its gas has arrived; null before. */
export function achievedSlowdown(run: BlastRun): number | null;
export function blastCaption(slowdown: number | null, behind: boolean, inAir: boolean): string;
/** True after two blasts in a row whose gas had not arrived when the next charge went. */
export function cannotAfford(lateArrivals: number): boolean;
/** What makes a blast's settings different enough to try simulating again after falling back. */
export function affordKey(cfg: EngineConfig, flight: FlightState): string;
```

**Rules:**
- A blast has run its course when the solver's clock reaches `RUN_ARRIVALS` times the formula's arrival, or the next charge fires, whichever is first.
- `blastOutcome` notes, a few words each as the existing ones are: `'view changed'` if `regridded`; `'plate too small in this view'` if `plateCells < MIN_PLATE_CELLS`; `'blast cut short'` if there was no late reading, or the late push exceeds the early by more than 2% of itself; otherwise figures: `thrust = late * formula.rate`, `isp = late / (formula.massKg * 9.80665)`, `massFlow = formula.massKg * formula.rate`, `against` the run's own formula.
- `achievedSlowdown = (arrivedAtS - flashS) / arrivalRealS`.
- `blastCaption`: with a slowdown, the wording `pulseCaption` uses today ("Blast slowed 2,200 times", "…: a fireball in this air", "shown N times faster than life" below 1); with none and `behind`, "Blast running behind on this machine"; with none and not behind, the empty string.
- `affordKey`: yield, mass, standoff, plate diameter, world, and altitude to the nearest 5 km.
- Before the first blast of a firing has run its course the note is `'first blast running'`.

- [ ] **Step 1: Write the failing tests.** Besides one test per rule above:

```ts
it('fires one charge when a hidden tab comes back many periods later', () => {
  expect(chargeFired(10.0, 10.016, 0.86)).toBe(false);   // flashes fall on whole periods: 10.32 is the next
  expect(chargeFired(10.31, 10.33, 0.86)).toBe(true);
  expect(chargeFired(10.0, 95.0, 0.86)).toBe(true);      // and the caller starts one blast, not ninety-nine
});
it('asks for even slow motion: half the screen time is half the real time', () => {
  const run = make({ flashS: 0, arrivalRealS: 1.16e-4 });
  expect(simTarget(SIM_ARRIVAL_S / 2, run) * run.units.timeS).toBeCloseTo(0.58e-4, 9);
  expect(simTarget(SIM_ARRIVAL_S, run) * run.units.timeS).toBeCloseTo(1.16e-4, 9);
});
it('sets a blast\'s push against the formula for the settings it went off with', () => {
  const out = blastOutcome(make({ formula: { thrust: 3.5e6, isp: 2177, rate: 1.163, massKg: 141 }, early: 4.0e6 }), 4.05e6);
  expect(out.figures!.against).toEqual({ thrust: 3.5e6, isp: 2177 });
  expect(out.figures!.thrust).toBeCloseTo(4.05e6 * 1.163, 0);
});
it('gives no figure for a blast the view changed under, a plate too small, or a push still rising', () => { /* three notes */ });
it('never states a slowdown that was only aimed for', () => {
  expect(blastCaption(null, false, false)).toBe('');
  expect(blastCaption(null, true, false)).toMatch(/behind/);
  expect(blastCaption(2200, false, false)).toBe('Blast slowed 2,200 times');
});
it('draws the blast for reduced motion, a failure, no solver, Drawn chosen, or a blast it cannot afford', () => { /* blastPicture: each alone gives 'drawn'; none gives 'sim' */ });
it('offers a blast to the plate engines only', () => { /* orion-10m true; mini-mag-orion, merlin-1d, an ion thruster false; simulationOffered unchanged for all four */ });
```

- [ ] **Step 2:** Run; fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** All tests pass, the existing pulse tests among them, untouched.
- [ ] **Step 5: Commit** "Work out when each charge's blast starts, how far it should have got, and what its push says, apart from the frame loop".

---

### Task 6: The picture

**Files:**
- Create: `src/render/blast.frag.ts`
- Modify: `src/render/plume.ts`, `src/render/pulseView.ts`, `src/render/engineView.ts` (pass two fields through), `src/sim/runtime.ts`
- Test: `src/render/blastView.test.ts`; additions to `src/render/pulseView.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 2, 3 and 5.
- Produces:

```ts
// blast.frag.ts
export const BLAST_FRAGMENT_SHADER: string;
/** Where on the grid (plate radii from the face) a pixel `px` right of the charge's place looks, with the plate swung `swingPx` toward the ship. */
export function stretchedX(px: number, standoffPx: number, swingPx: number, radiusPx: number): number;

// plume.ts
/** Where the blast's grid sits on the canvas, in device pixels, origin bottom-left. */
export interface BlastView { faceX: number; centreY: number; radiusPx: number; swingPx: number; inAir: boolean; fade: number }
export interface BlastLayer {
  /** Fill the grid for a new charge, sized for this view. Returns the grid used. */
  start(start: BlastStart, units: BlastUnits, view: BlastView): BlastGrid;
  /** Regrid if the view has outgrown the grid, then step toward `until`, at most `maxSteps`. Returns true if it regridded. */
  step(until: number, maxSteps: number, view: BlastView): boolean;
  /** Draw the gas over whatever `draw` left on the canvas. */
  draw(view: BlastView): void;
  plate(stamp: number, ask: boolean): PlateReading | null;
  clear(): void;
  readonly time: number;
}
// PlumeRenderer gains:  readonly blast: BlastLayer | null;   (null where the blast solver cannot be built)

// runtime.ts: Runtime gains
//   readonly hasBlast: boolean        false when this browser cannot run the blast solver
//   readonly blastFallback: boolean   true while a blast that cannot be afforded is being drawn instead

// pulseView.ts: drawPulseEngine's `anim` gains two optional fields, passed through engineView's EngineAnim:
//   blastSimulated?: boolean   the grid is drawing the gas: leave out the shell, the fireball and the glow on the plate's face
//   arrivalS?: number          the flash-to-kick time in use
export function prefersCalm(): boolean;   // the existing `calm`, exported
```

**Rules:**
- `stretchedX`: the gas between the charge's place and the plate's face is stretched so the face's gas stays on the swung plate; gas behind the face moves rigidly with the plate; gas beyond the charge is where it is. Continuous at both joins.
- `BLAST_FRAGMENT_SHADER` is drawn as a second pass with blending over the sky the plume shader has drawn. It samples the grid mirrored about the centreline, through `stretchedX`. Colour by one rule: brightness rises with temperature and with density; the hottest gas is white; the charge's material (scalar R over density) cools through `PLASMA`, air through `FIREBALL` to `EMBER`; the constants are imported from `pulseView.ts` (export them). Gas near the grid's edges fades out so it never ends in a straight line. Nothing is drawn inside the plate or where the gas is the ambient. `view.fade` scales the whole (the run-down after firing stops).
- `plume.ts` builds the blast solver and the blast shader lazily, the first time `blast` is used, so engines that never need them pay nothing at start-up.
- `runtime.ts`, for a pulse engine with `blastPicture(...) === 'sim'`:
  - The plume layer draws the sky as it does today (`skyOnly`), then `blast.draw`.
  - On `chargeFired` while firing and not failed: build `blastStart(cfg, result.pulse, result.pa)`, `blastUnits`, a `BlastRun`, and `blast.start`.
  - Each frame: `blast.step(simTarget(timeS, run), MAX_BLAST_STEPS, view)`; mark the run `regridded` if it returns true; note `arrivedAtS` when `blast.time` first passes the formula's arrival; ask for readings when `readingDue` says; when the run has run its course, `blastOutcome` sets `simulated` and `simulatedNote`.
  - Count blasts whose gas had not arrived when the next charge fired; when `cannotAfford`, use Drawn until `affordKey` changes.
  - `cyclePhase` (the plate's kick, the thump) is given `SIM_ARRIVAL_S`; with the Drawn picture it is given nothing and stays at a quarter second.
  - `swingPx` comes from `plateOffset`, exactly as `drawPulseEngine` computes the plate's swing.
  - A failure, a different engine, or Drawn chosen: `blast.clear()` and no run. Firing stopped: no new run; the last one plays out and fades.
  - With the Drawn picture, `simulatedNote` is `'blast is drawn'` (or `'fire the engine'` unlit); everything else is as today.
- No code path for any other engine changes. `simulationOffered` is still false for a pulse engine, so none of the nozzle code sees one.

- [ ] **Step 1: Write the failing tests.**

```ts
// blastView.test.ts
it('keeps the gas on the plate as it swings, and the charge where it is', () => {
  expect(stretchedX(0, 400, 60, 100)).toBeCloseTo(4, 9);            // at the charge: the standoff, 4 radii
  expect(stretchedX(-400 - 60, 400, 60, 100)).toBeCloseTo(0, 9);    // at the swung face: the face
  expect(stretchedX(-400 - 60 - 50, 400, 60, 100)).toBeCloseTo(-0.5, 9);  // behind it: rigid
  expect(stretchedX(150, 400, 60, 100)).toBeCloseTo(5.5, 9);        // beyond the charge: untouched
});
it('changes nothing with the plate at rest', () => { /* swing 0: stretchedX(px) === (px + standoffPx) / radiusPx for a spread of px */ });
it('uses the drawn picture\'s colours', () => { /* BLAST_FRAGMENT_SHADER holds no colour literal with red above green and blue; PLASMA, FIREBALL, EMBER are exported from pulseView */ });
// pulseView.test.ts, added
it('moves the kick with the arrival time it is given, and stays at a quarter second without', () => {
  expect(cyclePhase(0.4, 0.86, 0.4).shell).toBeCloseTo(1, 9);
  expect(cyclePhase(0.5, 0.86, 0.4).sinceKick).toBeCloseTo(0.1, 9);
  expect(cyclePhase(ARRIVAL_S, 0.86).shell).toBeCloseTo(1, 9);
});
```

- [ ] **Step 2:** Run; fail.
- [ ] **Step 3: Implement** the shader, the layer, the two fields in `pulseView.ts`, and the wiring in `runtime.ts`. `git fetch` and rebase onto `origin/main` first.
- [ ] **Step 4:** Tests, types and build clean.
- [ ] **Step 5: Look at it.** In the browser: Orion 10 m at the top of the altitude range, firing. The cone crosses, stops on the plate in a bright layer, springs back and spills past the rim; the plate jumps as the gas arrives; the caption states a slowdown. Then 0.15 kt at sea level: a fireball, a blast wave striking and wrapping the plate. Then a climb from the ground to the top. Screenshot each. Fix what is wrong before committing.
- [ ] **Step 6: Commit** "Draw each Orion charge's blast from the gas solver, against the plate as it swings, in place of the drawn shell and fireball".

---

### Task 7: The menu, the row and the words

**Files:**
- Modify: `index.html`, `src/main.ts`, `src/sim/stageRules.ts`, `src/ui/copy.ts`, `src/ui/readouts.ts`
- Test: additions to `src/ui/pulse.test.ts`, `src/ui/magPulse.test.ts`; update the two tests that pin the old offer's words if they fail

**Interfaces:**
- Consumes: `blastOffered`, `SimulatedFigures.against`, `Runtime.hasBlast`, `Runtime.blastFallback`.
- Produces:

```ts
// stageRules.ts
/** The label of the Display menu's first choice: "Blast" for a nuclear pulse engine, "Plume" otherwise. */
export function plumeMenuLabel(cfg: EngineConfig): string;
/** Tooltip of that choice for a nuclear pulse engine. */
export const BLAST_MENU_TIP: string;
// copy.ts
/** Tooltip for the simulated row on a nuclear pulse engine. */
export const SIMULATED_BLAST_TIP: string;
// readouts.ts (pure, so they can be tested without a page)
/** The formula's figures a simulated figure's gap is taken against: its own blast's where it carries them, else the reading showing. */
export function simulatedAgainst(sim: SimulatedFigures, r: Pick<SimResult, 'thrust' | 'isp'>): { thrust: number; isp: number };
/** False for a pulse engine, whose flow is its charges and is not simulated. */
export function simulatedFlowShown(energy: EnergyId): boolean;
```

**Rules:**
- `main.ts`: the first Display choice is enabled when `simulationOffered` and `hasSim`, or `blastOffered` and `hasBlast`; its label and tooltip follow `plumeMenuLabel`. "Gas inside the engine" and "Show inside" stand idle for a pulse engine, as now. Choosing Simulated for a blast does not change the zoom (the wider view is for shock diamonds).
- Words. `NO_PULSE_SIMULATION_NOTE` (why "Gas inside the engine" is idle on a plate engine): "A pulse engine has no inside: its blast is simulated under Blast." For a magnetic pulse engine, `noSimulationNote` gives: "A magnetic nozzle shapes its blast with magnetic forces, which the gas simulation does not have." (`magPulse.test.ts` asks only that it mention a blast.) `BLAST_MENU_TIP`: "Simulated: the gas solver works out each blast, from the charge to the plate and round it. Drawn: the blast is shaped by formulas, which is lighter on your graphics card." When a blast cannot be afforded the tooltip adds: "This blast needs more steps than there is time for between charges, so it is drawn."
- `readouts.ts`: where `sim.against` is present the gap is against it, not the reading showing. On a pulse engine the Flow line is empty and the row's tooltip is `SIMULATED_BLAST_TIP`: "The push the simulated blast gave the plate, as thrust and efficiency, and how far each is from the figure above, which comes from a formula fitted to General Atomic's published thrust. The formula has the debris stop dead on the plate; simulated gas bounces off it, so the simulated push is larger. Real tungsten plasma does something in between. It is measured once a blast, for the settings that blast went off with. There is none with Blast set to Drawn, when the next charge comes before the push is over, when the view changes during a blast, or when the plate is too small in this view to measure."
- Before writing "Real tungsten plasma does something in between", check it is supportable from the General Atomic study or a text on the propellant striking the plate; if not, drop that sentence.

- [ ] **Step 1: Write the failing tests.**

```ts
it('calls the first Display choice Blast on a plate engine and Plume elsewhere', () => {
  expect(plumeMenuLabel(ten)).toBe('Blast'); expect(plumeMenuLabel(starterEngine())).toBe('Plume'); expect(plumeMenuLabel(mini)).toBe('Plume');
});
it('no longer says a blast cannot be simulated', () => {
  expect(NO_PULSE_SIMULATION_NOTE).not.toMatch(/not a steady flow/);
  expect(noSimulationNote('magpulse')).toMatch(/magnetic/);
});
it('sets a simulated figure against the formula it was measured beside', () => {
  const sim = { thrust: 4.2e6, isp: 2600, massFlow: 164, against: { thrust: 3.5e6, isp: 2177 } };
  expect(simulatedAgainst(sim, { thrust: 3.0e6, isp: 1900 })).toEqual({ thrust: 3.5e6, isp: 2177 });
  expect(simulatedAgainst({ thrust: 1, isp: 1, massFlow: 1 }, { thrust: 3.0e6, isp: 1900 })).toEqual({ thrust: 3.0e6, isp: 1900 });
});
it('shows no flow line for a pulse engine', () => {
  expect(simulatedFlowShown('pulse')).toBe(false); expect(simulatedFlowShown('combustion')).toBe(true);
});
```

- [ ] **Step 2:** Run; fail. **Step 3:** Implement. **Step 4:** Everything green.
- [ ] **Step 5: Commit** "Offer Blast: Simulated or Drawn on a nuclear pulse engine, and show the simulated push beside the formula's with words for why they differ".

---

### Task 8: App check, review and records

**Files:**
- Modify: `docs/future-work.md`, `PRODUCT.md`
- Delete: `docs/superpowers/plans/orion-blast-baseline.txt` once its strings are in the record

- [ ] **Step 1: Check the Review Focus in the app**, one line at a time, and write what happened under each: drag yield, mass and standoff mid-blast; sweep the altitude both ways on Earth and Venus; resize the window and zoom mid-blast; hide the tab for ten seconds; set every pulse slider to each end; force a failure mid-blast (thin the plate); turn on reduced motion in the browser's rendering settings; pick Mini-Mag Orion and a Merlin and confirm their menus and pictures are as before; a phone-width window.
- [ ] **Step 2: Run the old engines' checks once more**: `acc.fingerprints()`, `acc.engineFingerprint('f-1')` identical to the baseline; `npx vitest run`, `npx tsc --noEmit -p .`, `npm run build`.
- [ ] **Step 3: Finish the record** in `docs/future-work.md`: what was built; every assumption (`KINETIC_SHARE`, `FIREBALL_HEAT_J_KG`, the gas's ratio of specific heats and its rule, the vacuum stand-in, what is left out: radiation through the gas, ionisation, the plate's surface, the oil, the hole, the ship); the proving step's tables; the simulated push against the formula's for both stock engines and why; which settings fall back to Drawn; what was not checked. Update PRODUCT.md's Positioning and Operating Context to say the Orion blast is simulated and the magnetic and fragment engines are not.
- [ ] **Step 4: Commit** "Record the Orion blast simulation: what it assumes, what was measured, and what is left".
- [ ] **Step 5: Ask for an independent review** of the whole branch (superpowers:requesting-code-review), fix what it finds with a test for each, record it as earlier pieces did, and commit.
