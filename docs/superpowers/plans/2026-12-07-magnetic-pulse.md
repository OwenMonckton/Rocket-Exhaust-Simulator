# Magnetic pulse engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A new energy source, Magnetic pulse, with fission and fusion pellets, five sliders, three gauges, its own picture, and the Mini-Mag Orion and Daedalus examples.

**Architecture:** A formula module `src/physics/magPulse.ts` beside `pulse.ts`, dispatched from `simulate` by `isMagPulse`. It reuses four config fields with ranges of its own through `rangesFor('magpulse')` and adds `coilCurrentMA`. A canvas picture in `src/render/magPulseView.ts`, laid out by a `magPulse` layout on the engine profile.

**Tech Stack:** TypeScript, Vite, Vitest, 2D canvas.

**Spec:** `docs/superpowers/specs/2026-12-07-magnetic-pulse-design.md`

## Global Constraints

- Tests first, each watched failing. `npx vitest run`, `npx tsc --noEmit -p .`, `npm run build` green before each commit.
- Global `RANGES` untouched; no existing engine's result, snapshot or share link changes. Snapshots gain two entries only.
- Every assumption is a named constant with a comment saying it is one.
- User-facing words in plain English with figures. Tests run in node: picture and UI logic are pure functions.

## Review Focus

- A v9 link to a plate engine opens exactly as before; a v10 link round-trips 2.84 g and 250 a second.
- Every slider at both ends, on every world, gives finite, non-negative figures and gauges.
- Switching plate engine to magnetic pulse and back leaves each within its own ranges.
- In air: zero thrust, `noVacuum`, nothing destroyed, picture unlit.
- Reduced motion: nothing pulses.

---

### Task 1: Physics, config and links

**Files:** `src/physics/{types,parts,propellants,engine,limits,magPulse}.ts`, `src/state/share.ts`, `src/sim/rebuild.ts`; test `src/physics/magPulse.test.ts`.

**Produces:**
- `EnergyId` + `'magpulse'`; `PropellantId` + `'pellet-fission' | 'pellet-fusion'`; `EngineConfig.coilCurrentMA`; failures `fieldBroken | nozzleMelted | igniterStarved` (the last in `HARMLESS`).
- `isMagPulse(energy)`; `isBodiless` includes it; source `kind: 'magpulse'`.
- `RANGES.coilCurrentMA = {1, 500, 50}`; `rangesFor('magpulse')` overrides `pulseYieldKt {0.001, 1, 0.0669}`, `pulseMassKg {0.0001, 50, 11.2}`, `pulseRate {0.1, 500, 1}`, `exitDia {2, 200, 10}`; `sanitize` clamps the three pulse fields through `rangesFor(energy)`.
- `magPulse.ts`: `JET_SHARE = { 'pellet-fission': 0.193, 'pellet-fusion': 0.913 }`, `FIELD_HOLDS = 21.9`, `NOZZLE_SOAK = 1.65e-4`, `NOZZLE_LIMIT_K = 1600`, `PICKUP_SHARE = 0.05`, `igniterEnergy(propellant, massKg)`, `fieldEnergy(currentMA, diaM)`, `simulateMagPulse(cfg, flight): SimResult` with `magPulse: MagPulseFigures { kick, jetSpeed, jetShare, energyJ, igniterJ, igniterW, fieldEnergyJ, periodS }`.
- Share links v10: 33 entries, `coilCurrentMA` before the world; older versions get 50.

**Tests (pin):** Mini-Mag config gives 1,100 kN ±0.1%, 10,017 s ±0.1%, gauges 0.600 / 0.495 / 0.027; Daedalus 7,531 kN, 1.082e6 s, gauges 0.608 / 0.773 / 0.34 (two figures); in air thrust 0 and `noVacuum`; failure order; throttle moves heating only; ends of every range on every world finite; v9 plate link unchanged; v10 round trip; plate engine's sanitise of 11.2 kg still clamps to 20.

### Task 2: Examples and switching

**Files:** `src/physics/{presets,reshape}.ts`, `src/state/store.ts`, snapshots; test `src/physics/magPulse.presets.test.ts`.

- Spec gains `magPulse: { energyGJ, massKg, rate, nozzleDiaM, currentMA }`. Presets `mini-mag-orion` and `daedalus` after the Orions. 24 in all.
- `withEnergy` to `'magpulse'` gives `magPulseStarter()` (Mini-Mag's figures, `presetId: null`); away from it starts from the blank engine.
- Tests: preset figures within 0.2% of published; count 24; switch both ways valid; store takes altitude to the top (already by `isBodiless`).

### Task 3: Controls, readings and words

**Files:** `src/ui/{controls,readouts,copy,partEffect,putBack,picker}.ts`, `src/sim/stageRules.ts`, `src/main.ts`, `src/ui/runState.ts`; test `src/ui/magPulse.test.ts`.

- `hiddenFor`: magpulse hides what the plate engine hides plus the plate-only sliders `pulseStandoffM`, `wall`, `absorberTravelM`; `coilCurrentMA` shows only on it.
- Sliders read their range from `rangesFor(energy)`; on magpulse: "Energy per pulse" (`formatPulseEnergy(kt)` → "280 GJ"), "Mass per pulse" (`formatPelletMass(kg)` → "11.2 kg" / "2.84 g"), "Pulses a second" (log, `formatPulseRate`), "Nozzle diameter", "Coil current" ("50 MA"). All three significant figures. `tuneTitle` → "Pellet and nozzle".
- `gaugesFor('magpulse')` all three; `rowsHidden` as a beam's; `limitCopy` → Field / Nozzle heating / Igniter power; failure copy and notes for the three; `noVacuum` copy of its own; `magPulseReadout(r, cfg)` filling the pulse row ("Each pulse"), temp row ("Jet speed / share of energy in the jet"), volts row reused as "Igniter"; throttle tip; `energyGroup` Nuclear; picker group Nuclear and a silhouette; log lines; `rumbleShare` 0.

### Task 4: The picture

**Files:** `src/render/{geometry,engineView,magPulseView}.ts`; test `src/render/magPulseView.test.ts`.

- `EngineProfile.magPulse?: { shipLen, shipRadius, focusX, nozzleRadius }`; `viewTransform` fits ship and nozzle and leaves room for the jet.
- Pure: `shownPeriod(periodS)` (at least 0.5 s on screen), `pulsesSkipped(periodS)`, `magCaption(cfg, result)`, `magPhase(t, periodS)` → `{ pellet, flash, swell, jet }`, `plasmaRadius(swell, nozzleRadius)`, `fieldBulge(swell)`; none negative. `drawMagPulseEngine(...)`.

### Task 5: App check, review, records

App at 1440×900, 1280×720, 375×812; fresh reviewer; `docs/future-work.md`, `PRODUCT.md` (24 examples); push; watch the deploy.
