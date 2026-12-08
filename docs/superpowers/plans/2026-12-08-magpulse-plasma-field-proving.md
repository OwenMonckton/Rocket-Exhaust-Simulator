# Magnetic pulse plasma-and-field solver: proving step. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the solver that follows a magnetic pulse engine's plasma and its coils' field together, and prove it against known answers, with nothing wired into the app.

**Architecture:** Plain-arithmetic modules (the loops' exact field, the starting plasma, the starting cells, a processor twin of the field stencil) are written test first. A WebGL2 solver beside `src/render/blastSim.ts` reuses the blast's gas scheme and adds the flux function psi: carried by the plasma, solved afresh in empty space each step, pushing back on the plasma. Measuring tools in `src/dev/accuracy.ts` run it in the browser against known answers; the results go in `docs/future-work.md`. This plan ends at a gate: Owen sees the measurements before a second plan wires anything into the app.

**Tech Stack:** TypeScript, Vite, Vitest, WebGL2 (`EXT_color_buffer_float`), GLSL ES 3.00.

**Spec:** `docs/superpowers/specs/2026-12-08-magpulse-plasma-field-simulation-design.md`. Read it whole before Task 1. This plan covers its sections "The physics, as decided", "The solver" and "Proving it first". "The picture" and "The app round it" are the second plan's.

## Global Constraints

- Work on a branch `magpulse-plasma-sim` cut from `main`. Nothing here may change what the app shows: no file under `src/sim`, `src/ui`, `src/main.ts` or `index.html` is touched, and no existing export changes its behaviour.
- No constant is chosen by what it does to the gap between a simulated figure and the formula's. Every assumption is a named constant with a comment saying it is an assumption and what would settle it.
- The nozzle is four separate hoops (Owen's decision). No shell.
- The coil current slider (`cfg.coilCurrentMA`) is the nozzle's whole current, shared equally among the four hoops.
- Hoop conductor radius: `0.02 * cfg.exitDia` metres. Ratio of specific heats 5/3.
- Starting plasma energy: `kick^2 / (2 * pulseMassKg)` (the formula's jet energy) for every pellet except `pellet-laser`, which starts with `(1840 / 7500) * energyJ`.
- Grid `SIM_NX` by `SIM_NY` (384 by 162) from `src/render/fluidSim.ts`; x along the axis, row 0 on the centreline, as the blast.
- Never open or search `src/physics/chem/thermo.json`.
- Tests first, watched failing. Comments and any text a person reads: plain English, with figures.
- Commits end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- Verify with `npx vitest run`, `npx tsc --noEmit -p .`, `npm run build`. The test "finds a pair's mixtures quickly enough for a click" in `src/physics/chem/pair.test.ts` fails on a loaded machine and passes alone; name it in any report where it fails, and do not change it.
- The old engines must not move: `fingerprints()` and `engineFingerprint('f-1')` in `src/dev/accuracy.ts` must give the five lines recorded in `docs/future-work.md` under "The old engines, at the end", character for character.

## Review Focus

1. A pulse whose starting ball is smaller than a cell (a 200 m nozzle, a tiny pellet): the ball must still hold the exact mass and energy over a few cells, never none.
2. A hoop thinner than a cell, or one that falls on a cell edge: every hoop must own at least one cell, or its flux is not held and the field leaks unseen.
3. Sliders at their ends (energy 1e-5 kt to 1 kt, mass 1e-4 to 50 kg, nozzle 2 to 200 m, current 1 to 500 MA): no NaN, no negative density, no time step of zero or infinity.
4. Cells on the centreline: every 1/r in the stencil, the current and the force must be finite at row 0 (cell centres sit at half a cell, never at r = 0).
5. A browser without float render targets, or a lost context: `createPlasmaSim` returns null and nothing throws.

---

### Task 1: The exact field of circular loops

**Files:**
- Create: `src/physics/loopField.ts`
- Test: `src/physics/loopField.test.ts`

**Interfaces:**
- Produces:
  - `export const MU0 = 4e-7 * Math.PI`
  - `export function ellipticKE(m: number): { K: number; E: number }` (complete elliptic integrals of parameter m = k², 0 ≤ m < 1, by the arithmetic-geometric mean)
  - `export interface Loop { x: number; r: number; currentA: number }` (metres, amps)
  - `export function loopFlux(loop: Loop, x: number, r: number): number` (psi = r·A_phi in T·m², the flux through the circle of radius r at x over 2π; 0 at r = 0)
  - `export function loopsFlux(loops: Loop[], x: number, r: number): number`
  - `export function loopsField(loops: Loop[], x: number, r: number): { bx: number; br: number }` (tesla; by central differences of `loopsFlux` over a step of 1e-4 of the largest loop radius, and the closed form on the axis)
  - `export function fluxAtWire(loops: Loop[], index: number, wireRadiusM: number): number` (psi at the surface of hoop `index`: its own, taken at `r - wireRadiusM`, plus the others')

- [ ] **Step 1: Write the failing tests**

```ts
// loopField.test.ts — the assertions, with the values to use
// ellipticKE(0) -> K = E = π/2 (1e-12); ellipticKE(0.5) -> K = 1.8540746773, E = 1.3506438810 (1e-9)
// One loop a = 5 m, I = 1e7 A at x = 0:
//   on the axis at x = 0, 3, 20: loopsField(...).bx equals MU0*I*a²/(2*(a²+x²)^1.5) to 1e-6 relative
//   near the axis (r = 0.01): loopFlux ≈ bx_axis * r² / 2 to 1e-4 relative
//   far away (x = 200, r = 150): loopFlux equals the dipole's MU0*I*a²*r²/(4*(x²+r²)^1.5) to 1% 
//   loopFlux(loop, x, 0) === 0, and loopFlux is the same at +x and -x
//   fluxAtWire([loop], 0, 0.2) equals MU0*a*(ln(8a/0.2) - 2)*I/(2π) to 3%
// loopsFlux of two loops equals the sum of each loop's loopFlux
// Nothing is NaN at the loop itself (x = 0, r = 5) or for a current of 0
```

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/physics/loopField.test.ts`
Expected: FAIL, the module does not exist.

- [ ] **Step 3: Implement `loopField.ts`**

The standard result: with k² = 4ar / ((a + r)² + (x − x0)²), psi = (MU0·I/π)·√(a·r)·((1 − k²/2)·K − E)/k. Clamp k² just under 1.

- [ ] **Step 4: Run to see them pass**

Run: `npx vitest run src/physics/loopField.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/physics/loopField.ts src/physics/loopField.test.ts
git commit -m "The exact magnetic flux and field of circular current loops"
```

---

### Task 2: What a pulse starts with

**Files:**
- Create: `src/physics/pulsePlasma.ts`
- Test: `src/physics/pulsePlasma.test.ts`

**Interfaces:**
- Consumes: `Loop`, `MU0` (Task 1); `engineProfile(cfg).magPulse` (`MagPulseLayout`: `shipLen`, `shipRadius`, `focusX`, `coils: { x, r }[]`) from `src/render/geometry.ts`; `simulate` and `SimResult['magPulse']` (`kick`, `energyJ`, `pellet`).
- Produces:
  - `export const WIRE_SHARE = 0.02` (hoop conductor radius over nozzle diameter; an assumption)
  - `export const LASER_DEBRIS_SHARE = 1840 / 7500` (VISTA's charged debris)
  - `export const PLASMA_GAMMA = 5 / 3`
  - `export interface PlasmaStart { massKg: number; energyJ: number; gamma: number; nozzleRadiusM: number; focusXM: number; shipLenM: number; shipRadiusM: number; loops: Loop[]; wireRadiusM: number; formulaKickNs: number }`
  - `export function plasmaStart(cfg: EngineConfig, result: SimResult): PlasmaStart | null` (null when `result.magPulse` is missing)
  - `export function stoppingRadius(energyJ: number, fieldT: number): number` ((MU0·E/(π·B²))^(1/3), metres)

- [ ] **Step 1: Write the failing tests**

```ts
// With cfg = getPreset('mini-mag-orion')!.config, flight { altitudeKm: 1000, throttle: 1 }:
//   start.energyJ ≈ 0.193 * 280e9 (1e-6 relative); start.massKg = 11.2; start.gamma = 5/3
//   start.loops.length = 4; each currentA = 50e6 / 4; their x and r equal engineProfile(cfg).magPulse.coils
//   start.wireRadiusM = 0.02 * cfg.exitDia; nozzleRadiusM = cfg.exitDia / 2
//   focusXM, shipLenM, shipRadiusM equal the layout's; formulaKickNs = result.magPulse.kick
// With getPreset('vista'): start.energyJ ≈ (1840/7500) * result.magPulse.energyJ
// With getPreset('fusion-driven-rocket'): start.energyJ = kick²/(2m), below JET_SHARE * energyJ (the ionisation is out)
// plasmaStart of a Merlin's result is null
// stoppingRadius(1e9, 1) ≈ 7.368 m (1e-3); it falls as the field rises and is finite for tiny inputs
```

- [ ] **Step 2: Run to see them fail** (`npx vitest run src/physics/pulsePlasma.test.ts`; expected FAIL, no module)
- [ ] **Step 3: Implement `pulsePlasma.ts`** to the signatures above.
- [ ] **Step 4: Run to see them pass**
- [ ] **Step 5: Commit** (`git commit -m "What a magnetic pulse starts with: the plasma's mass and energy, and the hoops' currents"`)

---

### Task 3: The starting cells, and the field stencil on the processor

**Files:**
- Create: `src/render/plasmaInputs.ts`
- Test: `src/render/plasmaInputs.test.ts`

**Interfaces:**
- Consumes: `PlasmaStart`, `Loop`, `loopsFlux`, `fluxAtWire`, `MU0`; `SIM_NX`, `SIM_NY`.
- Produces:
  - `export interface PlasmaUnits { lengthM: number; speed: number; massKg: number; density: number; pressure: number; timeS: number; impulseNs: number; fieldT: number; fluxWb: number; currentA: number }` (length: nozzle radius; speed: √(2E/m); field: √(MU0·density)·speed; flux: field·length²; current: field·length/MU0)
  - `export function plasmaUnits(start: PlasmaStart): PlasmaUnits`
  - `export interface PlasmaGrid { span: number; upstream: number; cell: number; shipCols: number; shipRows: number; focusCol: number }` (nozzle radii; cell centre i, j at x = (i + 0.5)·cell − upstream measured from the ship's end, r = (j + 0.5)·cell)
  - `export function plasmaGrid(across: number, up: number, start: PlasmaStart): PlasmaGrid` (`across`, `up`: how far the view reaches aft of the ship's end and out from the axis, in nozzle radii; the grid always holds the ship's last 0.2 radii, every hoop with a margin of 0.5 radii, and `span` moves in the blast's 9% steps)
  - `export const BALL_MIN_CELLS = 4`, `export const BALL_NOZZLE_SHARE = 0.05` (the starting ball's radius: the larger of 4 cells and 0.05 nozzle radii)
  - `export const VACUUM_SHARE = 0.01`, `export const VACUUM_SOUND = 0.03` (as the blast's stand-in gas: a hundredth of the pulse's mass in the nozzle's volume, cold)
  - `export interface PlasmaCells { state: Float32Array; scalar: Float32Array; psi: Float32Array; hold: Uint8Array; ambient: { density: number; pressure: number }; maxFast: number }` (`state` RGBA per cell: density, x-momentum, r-momentum, energy; `scalar` RG: the pellet's partial density, 0; `psi` one float per cell, solver units; `hold` 1 where a hoop pins psi)
  - `export function plasmaCells(start: PlasmaStart, units: PlasmaUnits, grid: PlasmaGrid): PlasmaCells`
  - `export function relaxStencil(j: number): { up: number; down: number; side: number }` (weights of the neighbours at row j for the current-free equation r d/dr((1/r) dpsi/dr) + d²psi/dx² = 0, so that the cell's new value is `side·(left + right) + up·above + down·below` and `2·side + up + down = 1`. Take the radial part in flux form, each face's slope divided by that face's radius: the upper face is at j + 1 cells, the lower at j cells, the cell's centre at j + 0.5. Row 0's lower face is on the axis, where psi is 0 and psi/r² is finite: treat the mirror cell below the axis as holding the same psi as row 0)
  - `export function relaxOnce(psi: Float32Array, fixed: Uint8Array, nx: number, ny: number, out: Float32Array): number` (one Jacobi sweep with `relaxStencil`; cells with `fixed` and the outer edges keep their value; returns the largest change)
  - `export function currentAt(psi: Float32Array, nx: number, ny: number, i: number, j: number, cell: number): number` (the current density round the axis, solver units: −(1/r)·(the equation's left side))

- [ ] **Step 1: Write the failing tests**

```ts
// Units, Mini-Mag start: lengthM = 5; speed = sqrt(2*E/m); timeS = lengthM/speed; fieldT = sqrt(MU0*density)*speed
// Grid: plasmaGrid(2, 1, start) holds every hoop: for each loop, its column and row are inside [0, SIM_NX) x [0, SIM_NY)
//   with at least 0.5 radii beyond; cell = span / SIM_NX; asking for a wider view never gives a smaller span
// Cells, Mini-Mag on plasmaGrid(2, 1, start):
//   sum over cells of scalar-density * 2π r cell³ equals 1 (the pulse's mass) to 1e-6
//   sum of the ball's energy equals 0.5 (E = ½ m v² in these units, all of it heat) to 1e-6; the ball is still
//   the ball has at least π*4²/2 cells with scalar > 0 and its centre is at focusCol on row 0
//   psi at 20 sample cells equals loopsFlux(...)/units.fluxWb to 1e-6; psi rises from the axis
//   every hoop has at least one cell with hold = 1; hold cells carry fluxAtWire(...)/units.fluxWb
//   no value in state, scalar or psi is NaN; density > 0 everywhere; maxFast is finite and > 0
// Cells at the ends: a 200 m nozzle with a 1e-4 kg pellet, a 2 m nozzle at 500 MA, energy 1e-5 kt: the same holds
// Stencil: weights are finite at j = 0 and sum to 1
//   The loop field is the stencil's fixed point: fill a 96 x 48 grid with loopsFlux of one loop well inside it,
//   fix the cells within 1.5 cells of the loop and the edges; relaxOnce changes no free cell by more than 2e-3 of max psi
//   Starting the free cells at 0 instead, 4,000 sweeps bring every free cell within 2% of max psi of the loop's field
// currentAt is within 1e-3 (of max psi / cell²) of 0 in that relaxed field away from the loop, and finite on row 0
```

- [ ] **Step 2: Run to see them fail**
- [ ] **Step 3: Implement `plasmaInputs.ts`.** The ball's mass and heat are rescaled to their exact totals after the cells are filled, as `blastCells` does.
- [ ] **Step 4: Run to see them pass**
- [ ] **Step 5: Commit** (`git commit -m "The starting cells of a magnetic pulse, and the current-free field's stencil with a processor twin"`)

---

### Task 4: The solver

**Files:**
- Create: `src/render/plasmaSim.ts`
- Test: `src/render/plasmaSim.test.ts` (the plain arithmetic only)
- Read first: `src/render/blastSim.ts` whole, and `GLSL_STATE`, `GLSL_FLUX`, `VERT` in `src/render/fluidSim.ts`.

**Interfaces:**
- Consumes: `PlasmaCells`, `PlasmaGrid`, `relaxStencil` (the shader's weights must be the same expression).
- Produces:
  - `export const PLASMA_CFL = 0.45`
  - `export const ALFVEN_FLOOR = 1e-3` (the least density, solver units, used in the fast speed and in the acceleration the force may give; numerical, not physical)
  - `export const PLASMA_FROM = 0.02`, `export const PLASMA_FULL = 0.2` (the pellet material's share of a cell's density over which a cell goes from empty space to plasma)
  - `export function fastSpeed(density: number, pressure: number, b2: number, gamma: number): number` (√(γp/ρ + b2/max(ρ, ALFVEN_FLOOR)); b2 in solver units, where MU0 is 1)
  - `export function plasmaStep(cell: number, maxFast: number): number` (`PLASMA_CFL·cell/(1.25·maxFast)`, with the blast's floor on the speed)
  - `export function plasmaShare(materialShare: number): number` (smoothstep from `PLASMA_FROM` to `PLASMA_FULL`)
  - `export interface PlasmaSetup { gamma: number; span: number; upstream: number; shipCols: number; shipRows: number; maxFast: number }`
  - `export interface PushReading { hoopsNs: number; shipNs: number; gridNs: number; hoopCurrent: number; peakHoopCurrent: number; stamp: number }` (solver units: the running push on the hoops, on the ship's face, the grid's J x B cross-check, the hoops' summed current now and its peak)
  - `export interface PlasmaSim { readonly texture: WebGLTexture; readonly scalarTexture: WebGLTexture; readonly psiTexture: WebGLTexture; readonly time: number; readonly lastSteps: number; fieldSolve: { kind: 'sor' | 'multigrid'; sweeps: number }; start(cells: PlasmaCells, setup: PlasmaSetup): void; advance(until: number, maxSteps: number): void; readPush(stamp: number, ask: boolean): PushReading | null; clear(ambient: { density: number; pressure: number }, gamma: number): void }`
  - `export function createPlasmaSim(gl: WebGL2RenderingContext): PlasmaSim | null` (null without `EXT_color_buffer_float`, on a shader that will not build, or an incomplete framebuffer)

- [ ] **Step 1: Write the failing tests** for `fastSpeed` (equals the sound speed with no field; never above √(γp/ρ + b2/ALFVEN_FLOOR); finite at density 0), `plasmaStep` (halves when the cell halves; finite for maxFast 0), `plasmaShare` (0 below 0.02, 1 above 0.2, rising between).
- [ ] **Step 2: Run to see them fail**
- [ ] **Step 3: Implement the arithmetic and see those tests pass**
- [ ] **Step 4: Implement the solver.** What the design fixes, and nothing more:
  - Gas: the blast's two-stage step with `GLSL_FLUX`, wave speeds from `fastSpeed`. The ship's cells (columns below `shipCols`, rows below `shipRows`) are solid, mirrored as the blast's plate is. The axis mirrors; other edges let gas out.
  - psi: carried upwind with the limited scheme in plasma, weighted by `plasmaShare`; elsewhere replaced by the field solve's answer. Hoop cells (`hold`) and the open edges keep their starting psi.
  - Force: J from the same stencil as `currentAt`; J x B and its work added to momentum and energy, scaled by `plasmaShare`, with the acceleration limited by `ALFVEN_FLOOR`.
  - Field solve after each step, over cells that are not plasma: `fieldSolve` selects red-black over-relaxation with `sweeps` sweeps, or multigrid V-cycles (`sweeps` cycles). Build over-relaxation first; add multigrid only if Task 6's measurements show over-relaxation cannot hold the lag down at an affordable cost.
  - Readings: the push on each hoop is its current (the jump in psi's slope across its cells) times the radial field there, times 2πr; the push on the ship is pressure on its aft face; both, and the grid's axial J x B, are summed over time by a reduction each `advance` and read back as `readPlate` is, without waiting.
- [ ] **Step 5: Verify it builds and nothing else moved**

Run: `npx tsc --noEmit -p . && npx vitest run && npm run build`
Expected: all pass (bar the test named in Global Constraints, if the machine is loaded).

- [ ] **Step 6: Commit** (`git commit -m "A solver for a magnetic pulse's plasma and field together, not yet used by the app"`)

---

### Task 5: The measuring tools

**Files:**
- Modify: `src/dev/accuracy.ts` (add after the blast's tools; read `blastCase`, `blastRunner`, `blastVacuum`, `blastEnds`, `blastCost` first and follow their shape)

**Interfaces:**
- Consumes: everything above; `read(texture, width, height)`, `nextTurn`, `sig`, `pct`, `engineConfig` already in the file.
- Produces, each exported and callable from the browser console as the blast's are:
  - `plasmaField(sweeps: number): Promise<{ fromLoopsMovedPct: number; fromRoughOffPct: number; sweepsUsed: number }>` (design check 1)
  - `plasmaFlux(preset: string): Promise<{ hoopDriftPct: number; plasmaFluxDriftPct: number; badCells: number }>` (check 2)
  - `plasmaBall(fieldSolve: { kind: 'sor' | 'multigrid'; sweeps: number }): Promise<{ stoppedAt: number; textbook: number; offPct: number; bounced: boolean; lagSteps: number }>` (check 3: a ball in a field the same everywhere, psi = B·r²/2 held at the edges, no hoops; `lagSteps` is how many steps the empty-space field at a probe trails a fully solved one)
  - `plasmaEnergy(preset: string): Promise<{ driftPct: number; leftGridPct: number; heldUntilS: number }>` (check 4: gas energy plus field energy ∫B²/2 dV)
  - `plasmaEnds(): Promise<{ case: string; stepsForPulse: number; badCells: number; leakedPct: number }[]>` (check 5: each of the six presets `mini-mag-orion`, `daedalus`, `daedalus-2`, `fusion-driven-rocket`, `z-pinch`, `vista`, and on each of the first, fourth and last every slider at both ends; `leakedPct` is the pellet's mass that left other than aft through the last hoop's opening)
  - `plasmaVista(): Promise<{ shareTurnedPct: number; paperPct: 32; pushNs: number; formulaNs: number }>` (check 6: push² / (2·m·debris energy))
  - `plasmaPush(preset: string): Promise<{ hoopsNs: number; shipNs: number; gridNs: number; formulaNs: number; ofFormulaPct: number; peakCoilMA: number; sliderMA: number }>`
  - `plasmaCost(steps: number, fieldSolve: { kind: 'sor' | 'multigrid'; sweeps: number }): number` (check 7: ms a frame over 120 frames with `gl.finish()`)

- [ ] **Step 1: Write the tools.** They run on a GPU, so they are not unit tested; each must throw a plain message, not return NaN, when the solver cannot be built.
- [ ] **Step 2: Verify** (`npx tsc --noEmit -p . && npm run build`; expected pass)
- [ ] **Step 3: Commit** (`git commit -m "Tools to measure the plasma-and-field solver against known answers"`)

---

### Task 6: Measure, record, and stop at the gate

**Files:**
- Modify: `docs/future-work.md` (a new section at the end: "Simulating the magnetic pulse engines: the proving step", dated)

- [ ] **Step 1: Run every tool in the app's browser** (preview `rocket-sim`; the tools are reached as the blast's are, see how `src/dev/accuracy.ts` is loaded). If the pane hands out frames slowly, drive frames with a timer as the record of the Orion blast describes. Run each twice; both runs must agree.
- [ ] **Step 2: Choose the field solve** from `plasmaBall` and `plasmaCost` at 8, 16, 32 and 64 sweeps of over-relaxation: the fewest sweeps at which the stopping radius has stopped moving by more than 3% from the next row. If none does within 6 ms a frame at the steps a pulse needs, go back to Task 4 and add multigrid, then measure again.
- [ ] **Step 3: Check the old engines.** `fingerprints()` and `engineFingerprint('f-1')` against the five recorded lines. Expected: identical.
- [ ] **Step 4: Write the record**, in the plain English of the Orion blast's: a table for each check with what was measured; the constants and what each assumes; what the stock engines' plasma did (held, or got out between the hoops, with `leakedPct`), said plainly whichever it was; the push against the formula's for each pellet with the reminder that for four of the five the starting energy is an assumption; what was not checked.
- [ ] **Step 5: Apply the gate.** If any cell goes bad at a stock setting, or `plasmaBall`'s `offPct` is beyond a factor of two (below −50% or above +100%), or no field solve fits the cost: stop, write that in the record, and report to Owen with the measurements and the design's fallback (the field's push applied to the gas solver). Do not adjust a constant to pass.
- [ ] **Step 6: Commit and push the branch** (`git commit -m "Record the proving of the plasma-and-field solver: what was measured against what is known"`; `git push -u origin magpulse-plasma-sim`). Do not merge to `main`.
- [ ] **Step 7: Report to Owen** what was measured, in a few lines with the figures, and whether the gate passed. The second plan (the picture and the app) is written only after he has seen this.
