# Nuclear pulse engine (Project Orion) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Project Orion, an engine that works in separate nuclear pulses against a pusher plate, with its own physics, picture, controls, readings and failures.

**Architecture:** Follows the beam thrusters. A predicate `isPulse` beside `isBeam`; `simulate` hands a pulse engine to `simulatePulse` in a new `src/physics/pulse.ts`; the stage draws it with a new `src/render/pulseView.ts` on the 2D canvas over the sky; the gas simulation is not offered. `SimResult` gains an optional `pulse` block.

**Tech Stack:** TypeScript, Vite, Vitest (node, no DOM), 2D canvas.

**Spec:** `docs/superpowers/specs/2026-12-03-orion-pulse-design.md`

## Global Constraints

- Test first for every piece; watch it fail. Finish with `npm test`, `npx tsc --noEmit -p .`, `npm run build`, all clean.
- UI logic is pure functions (tests have no DOM).
- Plain English with units in every label, tooltip, notice and log line. No eyebrow labels, red only for fire and the redline, flat panels, 3px radius at most (DESIGN.md).
- Never read or grep `src/physics/chem/thermo.json`.
- Every fitted or assumed constant says so in a comment, with its source or "assumption".
- `docs/future-work.md` gets a dated entry: what was built, the rulings below, what was not checked.
- Commit trailer `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`; verified work is pushed to `main` and the deploy watched.

## Sourced figures

General Atomic, "Nuclear Pulse Space Vehicle Study", GA-5009 Vol. III (September 1964), read from the scan at NTRS 19770085619:

| | 10 m module | 20 m module |
|---|---|---|
| Effective Isp | 1,850 s | 3,150 s |
| Effective thrust | 3.5 MN | 16 MN |
| Pulse unit mass | 141 kg | 450 kg |
| Yield | about 1 kt | not found |
| Period | about 0.86 s (control range 0.80 to 1.5 s) | about 0.87 s |
| Standoff | 76 ft, 23.2 m (10 m implied) | not found |
| Module dry mass | 90,946 kg | 358,000 kg |
| At the plate | about 100,000 psi at the centre, about 100,000 K for about 100 microseconds, about 50,000 g | |

Not in that source, and so assumptions here: plate mass and thickness, shock absorber travel in metres, the propellant's share of the unit, the speed of the debris, the 20 m unit's yield and standoff. From a secondary page about a different 10 m design (Atomic Rockets, "USAF 10 m Orion"): plate 47,800 kg, 0.07 degC plate temperature rise per pulse. These two are used as stand-ins and labelled.

## Rulings made while planning (each differs from the spec; all go to Owen)

1. **Isp is counted on the charge alone.** 141 kg x 1,850 s x 9.81 / 0.86 s is 2.98 MN, not the stated 3.5 MN: the study's 1,850 s also charges about 25 kg a pulse of oil and ejection gas. The 20 m figures close with no such extra. So thrust is pinned for both, the 10 m reads about 2,180 s, and its blurb and tooltip say why. Cost if wrong: one figure on one example reads 18% above the study's.
2. **The 20 m is not an independent check.** Its yield is not in the source, so its yield is solved to give its published thrust, as every chemical example's throat is. The spec's "within 15% with nothing refitted" test cannot be run; the future-work entry says so.
3. **The examples are space engines and are not held to running at sea level.** The 1964 modules were to be lifted by Saturn V and started in orbit. In air the blast adds a large kick, which is why the ground-launch designs used charges of a seventh of a kiloton. Picking an Orion example takes the altitude to the top, as a beam thruster does, and logs it. At sea level the stock engine bottoms its absorbers; turning the yield down lets it fly. A test holds the 10 m to running at sea level at 0.15 kt.
4. **Slow pulses, not fast ones, bottom the absorbers.** With an absorber that pushes back steadily, the plate's swing is kick x period / 8: the longer between charges, the further it travels. That matches the study's control range (no slower than 1.5 s). The rate slider's top is the study's fastest, 0.8 s.

## The model (src/physics/pulse.ts)

Constants, each commented with its source:

```ts
export const KT_J = 4.184e12;
export const G0 = 9.80665;                       // or import the project's
/** The 10 m module of GA-5009: what the one fitted number is set by. */
export const PULSE_REF = { yieldKt: 1, massKg: 141, standoffM: 23.2, plateDiaM: 10, periodS: 0.86, impulseNs: 3.5e6 * 0.86 };
/** Half-angle of the cone the charge throws its debris in: the angle the 10 m plate fills at its standoff (the study defines it so). */
export const CONE_HALF = Math.atan(PULSE_REF.plateDiaM / 2 / PULSE_REF.standoffM);
/** Speed of the debris from the 10 m unit, m/s. Assumption: the 2e7 cm/s the study's ablation figures are referenced to. */
export const DEBRIS_SPEED_REF = 2e5;
/** In air: the share of the yield that drives the blast wave (a textbook half), and the estimate's one coefficient (assumption, good to a factor of two or three). */
export const BLAST_SHARE = 0.5;
export const AIR_KICK = 2;
export const STEEL_DENSITY = 7850;
/** Face pressure a 7.5 cm plate stands, Pa: set so the 10 m module runs at 60% of it. Grows with thickness. Assumption. */
export const PLATE_STRENGTH_PA = 1.1e9;
export const PLATE_REF_THICKNESS = 0.075;
/** Heat a square metre of plate soaks up per pulse on the 10 m module, J/m2: 0.07 degC through 7.5 cm of steel (secondary source). */
export const HEAT_REF_J_M2 = 2.0e4;
/** What a square metre sheds from both faces at 900 K, W/m2, emissivity 0.8. */
export const PLATE_SHED_W_M2 = 2 * 0.8 * 5.670374e-8 * 900 ** 4;
```

Functions (all exported, pure):

- `caught(standoffM, plateDiaM): { share: number; meanCos: number }` with `thetaP = atan(R / L)`, `share = min(1, (1 - cos thetaP) / (1 - cos CONE_HALF))`, `meanCos = (1 + cos(min(thetaP, CONE_HALF))) / 2`.
- `ETA`: the fitted number, `(PULSE_REF.impulseNs / meanCosRef) ** 2 / (2 * KT_J * 141)`, about 0.0078.
- `SIGMA`: debris share of the unit's mass, `(PULSE_REF.impulseNs / meanCosRef) / (141 * DEBRIS_SPEED_REF)`, about 0.108. `KAPPA = SIGMA * 141 * DEBRIS_SPEED_REF ** 2 / (2 * KT_J)`, about 0.073.
- `debrisSpeed(yieldKt, massKg) = DEBRIS_SPEED_REF * sqrt((yieldKt / massKg) / (1 / 141))`.
- `debrisImpulse = share * meanCos * sqrt(2 * ETA * E * massKg)` with `E = yieldKt * KT_J`.
- `airImpulse(E, standoffM, plateDiaM, rho) = AIR_KICK * ((1 - cos thetaP) / 2) * sqrt(BLAST_SHARE * E * (4/3) * PI * L^3 * rho)`; 0 where `rho` is 0.
- Plate mass `STEEL_DENSITY * (PI/4) * D^2 * thickness`; kick `impulse / plateMass`.
- Face pressure: `tauDebris = (L / v) * (1 + rho * A * L / 3 / (SIGMA * massKg))`; `tauAir = L / (0.4 * sqrt(BLAST_SHARE * E / rho) * L^-1.5)`; `pressure = 2 * debrisImpulse / (A * tauDebris) + airImpulse / (A * tauAir)` (air term 0 in vacuum).
- Limits: `structural = pressure / (PLATE_STRENGTH_PA * thickness / PLATE_REF_THICKNESS)`; `heating = (HEAT_REF_J_M2 * share * (E / KT_J) * (A_ref / A)) * rate / PLATE_SHED_W_M2`; `instability = (kick / (8 * rate)) / absorberTravelM`, where `rate = pulseRate * throttle`.
- `simulatePulse(cfg, flight): SimResult`: thrust `impulse * rate`, isp `impulse / (massKg * G0)`, massFlow `massKg * rate`, `ispSeaLevel` and `ispVacuum` from the same formula at the surface and at the top, failure in the order plateShattered, absorberBottomed, plateBurnt, `settled: true`, `state: 'ideal'`, `exhaust: []`, and

```ts
pulse: { impulse: number; debrisImpulse: number; airImpulse: number; kick: number; caught: number;
         debrisSpeed: number; plateMass: number; facePressure: number; travelNeeded: number; periodS: number; inAir: boolean }
```

`inAir` is true where the air's share of the impulse is over 1%. Air density comes from the world's atmosphere at the altitude (find the existing function in `atmosphere.ts` / `worlds.ts`; if only pressure and temperature are given, density is `p * M / (R * T)`).

Expected stock figures (10 m, vacuum, full throttle): thrust 3.50 MN, Isp 2,176 s, kick 65 m/s, plate 46.2 t, face pressure 0.66 GPa, gauges 60% / 39% / 54%.

## Review Focus

- A share link made before this change (v8 and older) opens exactly as before.
- Every non-pulse engine's `simulate` result and every snapshot is unchanged.
- Zero and extreme inputs: yield at its smallest, standoff at both ends, altitude 0 on Venus, throttle 0.4: no NaN, no negative figure, a failure rather than nonsense.
- Switching energy source to and from Nuclear pulse keeps the other source's settings and leaves no hidden control showing.
- Reduced motion: no strobing flash.

---

### Task 1: The parts, the config and share links

**Files:** `src/physics/types.ts`, `parts.ts`, `propellants.ts`, `engine.ts` (RANGES, `rangesFor`, `sanitize`), `reshape.ts` (both config literals, `withEnergy` or its equivalent), `presets.ts` (the literal in `shape`), `src/state/share.ts`, `src/state/store.ts`; tests `src/physics/pulse.config.test.ts`, existing literals in `engine.test.ts` and `state.test.ts`.

**Produces:**
- `EnergyId` gains `'pulse'`; `PropellantId` gains `'pulse-tungsten'` (name "Tungsten", filed under `pulse`).
- `ENERGY_SOURCES.pulse`: name "Nuclear pulse", `throttleable: true`, `mixKind: 'none'`, `kind: 'pulse'` (the `kind` union gains it). `isPulse(energy)`. `isElectric` stays true only for thermal and beam: change it to test for those two.
- `EngineConfig` gains `pulseYieldKt`, `pulseMassKg`, `pulseStandoffM`, `pulseRate`, `absorberTravelM`. Every engine keeps them and ignores them, as with power and voltage.
- `RANGES`: `pulseYieldKt {0.01, 20, 1}`, `pulseMassKg {20, 2000, 141}`, `pulseStandoffM {5, 150, 23.2}`, `pulseRate {0.2, 1.25, 1.163}`, `absorberTravelM {1, 40, 13}`. `rangesFor('pulse')`: `exitDia {4, 40, 10}`, `wall {0.02, 0.5, 0.075}`.
- `sanitize` for a pulse engine: exhaust `'none'`, chambers 1, propellant `'pulse-tungsten'`, the dimensions it does not have set as a beam's are.
- Share links: `v9` appends the five numbers after `regenCooled`; `LENGTHS.v9 = 32`; older versions get the fallbacks; `NAMES_WORLD` gains `v9`.

- [ ] Tests first: `isPulse`; energy menu group (`energyGroup('pulse') === 'Nuclear'`, in `src/ui/controls.ts`); sanitize clamps each new field and forces exhaust and chambers; a v8 link decodes to the same config plus fallbacks; a pulse config survives encode and decode; switching Merlin to pulse and back keeps its chamber pressure.
- [ ] Run, see them fail. Implement. Run the whole suite; fix the literals the new fields break. Commit.

### Task 2: The pulse physics

**Files:** create `src/physics/pulse.ts`, `src/physics/pulse.test.ts`; modify `engine.ts` (`if (isPulse(cfg.energy)) return simulatePulse(cfg, flight);` beside the beam branch), `types.ts` (`Failure` gains `'plateShattered' | 'plateBurnt' | 'absorberBottomed'`; `SimResult.pulse?`).

**Consumes:** Task 1's fields and `isPulse`. **Produces:** everything under "The model".

- [ ] Tests first, on a config `ref` with the 10 m settings at the top altitude, full throttle:
  - `caught(23.2, 10)` is `{ share: 1, meanCos: (1 + cos(CONE_HALF)) / 2 }`; `caught(46.4, 10).share` is under 0.3; `caught(10, 10).share` is 1.
  - thrust within 0.1% of 3.5e6; `pulse.impulse` within 0.1% of 3.01e6; isp within 1 of 2,176; massFlow `141 / 0.86` within 0.1%.
  - limits within 0.01 of 0.60, 0.39, 0.54; `failure` null.
  - impulse goes as the square root of yield (x4 yield, x2 impulse) and of mass.
  - half the standoff: pressure doubles, `plateShattered`. Throttle 0.4: `absorberBottomed`. Four times the yield at 20 m standoff or whatever first gives it: find a setting that gives `plateBurnt` alone and pin it.
  - Earth sea level, stock: `pulse.airImpulse > pulse.debrisImpulse`, `absorberBottomed`; at 0.15 kt: failure null and thrust above zero. Venus surface, stock: a failure, every figure finite.
  - vacuum: `pulse.airImpulse` is 0 and `inAir` false.
  - every non-pulse preset's result is unchanged (existing snapshots).
- [ ] Run, fail, implement, pass, whole suite, commit.

### Task 3: The two examples

**Files:** `src/physics/presets.ts`, `presets.test.ts`, `src/ui/picker.ts` (card figure and family), `src/state/store.ts` and `src/sim/stageRules.ts` (altitude to the top on picking), `src/main.ts` (the log line).

- Spec gains `pulse?: { yieldKt?: number; massKg: number; standoffM: number; periodS: number; plateDiaM: number; thicknessM: number; travelM: number }`. With `yieldKt` left out, `build` finds by halving the yield that gives the published thrust.
- `orion-10m`, "Orion 10 m": `{ yieldKt: 1, massKg: 141, standoffM: 23.2, periodS: 0.86, plateDiaM: 10, thicknessM: 0.075, travelM: 13 }`, published `{ thrustKN: 3500, atVacuum: true, ispVac: 1850 }`.
- `orion-20m`, "Orion 20 m": `{ massKg: 450, standoffM: 46.4, periodS: 0.87, plateDiaM: 20, thicknessM: 0.075, travelM: 15 }`, published `{ thrustKN: 16000, atVacuum: true, ispVac: 3150 }`.
- Blurbs: what it is, the 1964 study, that it was to be lifted by Saturn V and started in orbit; the 10 m's says its efficiency here counts the charge alone, where the study's 1,850 s also counts oil and gas.

- [ ] Tests first: both thrusts within 1% of published; the 20 m's Isp within 2% of 3,150 and its solved yield between 3 and 12 kt (recorded in a comment once known); both run with no failure in vacuum with all three gauges under 0.9; the 10 m's Isp is exempted from the published-Isp check by name, with the reason; card figures have no four digits run together; picking one from a low altitude gives the top altitude and the line "Altitude set to N km: this engine was built to be started in space."
- [ ] Run, fail, implement, pass, whole suite (update the example count wherever a test states it), commit.

### Task 4: Controls, readings, words

**Files:** `src/ui/controls.ts`, `copy.ts`, `readouts.ts`, `partEffect.ts`, `runState.ts`, `putBack.ts`, `index.html` if a row is needed; tests in a new `src/ui/pulse.test.ts`.

- Sliders shown for a pulse engine, in this order, all others hidden by a `PULSE_HIDES` set beside `BEAM_HIDES`: Charge yield (log, "1.00 kt"), Charge mass ("141 kg"), Standoff ("23.2 m"), Pulses a second ("1.16 a second, one every 0.86 s"), Plate diameter (`exitDia`, "10.0 m"), Plate thickness (`wall`, "7.5 cm, 46 t"), Shock absorber travel ("13.0 m"). Section title "Charge and plate" via `tuneTitle`. Exhaust, Fuel, Oxidiser, Cooling, Engine scale hidden; Propellant shows Tungsten alone.
- Throttle tip for a pulse engine: it spaces the charges further apart.
- Gauge names by energy: "Plate stress", "Plate heating", "Absorber travel", each with a tooltip in plain English.
- Readings: Thrust (average), Efficiency, and rows "Each pulse" (`3.01 MN·s, plate kicked 65 m/s`), "Debris" (`200 km/s, 100% strikes the plate`), "Charges" (`164 kg a second`). In air the Each pulse tooltip says the air's part is an estimate. Rows that mean nothing (chamber, nozzle, flame temperature, exhaust in this air) are hidden, not zero.
- `failureCopy` for the three failures: title, what happened, what to change. `standWords` unchanged ("Fire").
- `partEffect` lines for the energy and propellant pickers.

- [ ] Tests first for each pure function (formatters, hidden sets, titles, failure copy, gauge names). Fail, implement, pass, suite, commit.

### Task 5: The picture

**Files:** create `src/render/pulseView.ts`, `src/render/pulseView.test.ts`; modify `geometry.ts` (`pulseProfile` beside `beamProfile`, so the view frames the plate, the absorbers and the standoff), `src/sim/stageRules.ts` (`skyOnly` and `simulationOffered` cover a pulse engine; the note reads "A blast is not a steady flow the simulation can follow."), `src/sim/runtime.ts` (draw branch, trace samples, rumble), `src/ui/trace.ts` only if the ripple needs it.

Pure functions, tested:
- `BLAST_SLOWDOWN`: the blast is drawn slowed so that the debris takes 0.25 s on screen to reach the plate: `slowdown(result) = 0.25 / (standoff / debrisSpeed)`, shown rounded to two figures ("blast slowed 2,200 times").
- `pulsePhase(tSinceCharge, periodS)`: `{ charge: 0..1 travelling out, flash: 0..1, shell: 0..1 }` on that clock.
- `shellRadius(tBlast, result, rho)`: `debrisSpeed * t` in vacuum; in air the lesser of that and `1.03 * (BLAST_SHARE * E * t^2 / rho) ** 0.2`.
- `plateOffset(tSinceKick, kick, periodS)`: the plate's place under a steady push back, a parabola from `+kick/2` to `-kick/2` over one period, peak `kick * period / 8`; zero when not firing.
- `feltThrust(tSinceKick, result)`: the steady push with a small ripple, for the trace.

Drawing: ship end, two absorber stages that shorten with `plateOffset`, the plate with its hole, in the project's line and fill tokens; the charge as a small body; the flash as a white disc that fades; the debris as a cone-weighted shell coloured from white toward the propellant's glow; in air a fireball disc that grows by `shellRadius` and cools; the plate's face lit where struck. Caption under the picture states the slowdown. With `prefers-reduced-motion`, the flash is a steady glow, not a pop.

- [ ] Tests first for the pure functions (exact values at t = 0, mid, end; vacuum against air; zero when unlit). Fail, implement, pass.
- [ ] Wire the stage. Check in the app at 1440x900, 1280x720 and 375x812: both examples, vacuum and sea level, each failure's notice, light and dark as the app has them, no sideways overflow, no console errors. Commit.

### Task 6: Records and release

- [ ] `docs/future-work.md`: dated entry with the sourced table, every assumption, the four rulings, what was not checked. `PRODUCT.md`: the example count and the new engine. `DESIGN.md` only if a new visual rule was made.
- [ ] `npm test`, `npx tsc --noEmit -p .`, `npm run build`. Push. Watch the deploy to success.
