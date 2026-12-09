# Magnetic pulse engines: the field as a solid wall

Design, 9 December 2026. Not yet approved. Nothing here is built.

## Why

Every attempt to simulate the field of the six magnetic pulse engines failed its checks (see `docs/future-work.md`, 8 and 9 December 2026). Owen's idea: stop simulating the field. Stand a solid wall where the field would hold the blast, and show the explosion against it, the way the Orion engine's blast is shown against its plate. He chose for the wall to move with the coil current.

The goal is the same as before: a plume that behaves roughly like the real thing when the sliders move, with honest numbers and the approximations said out loud, for tinkerers and builders.

## What this is and is not

It is a blast of gas in a bowl. The bowl has the nozzle's shape and a size set by the field's strength.

It is not a magnetic field. A real field gives way, stores energy and leaks plasma; a wall does none of that. So:

- The push will come out higher than a real nozzle's, since nothing leaks.
- The wall is stair-stepped on the grid, not smooth.
- This must be said on screen wherever the picture is shown.

## Where the wall stands

The simulator already has one number for how hard the blast presses the field: the "structural" limit in `src/physics/magPulse.ts`, the jet's energy over what the field can hold. At 1 the app already calls the field broken.

The textbook rule for a blast in a field (the one the hot ball check used) says the distance the blast pushes out goes as the cube root of its energy over the field's strength squared. So:

- The wall is the line through the coils (`nozzleLine`, already in the code), shrunk toward the point where the pellet goes off by the cube root of the structural limit.
- At a limit of 1 the wall is at the coils. Above 1 the field is broken, as the app already says, and there is no wall to simulate.
- A very strong field would put the wall inside the pellet. The shrink is held at no less than a quarter, and the record says so when a preset or a slider's end hits that.
- The bowl is closed at the front, where the real field is strongest. The real one leaks a little there.

This is my proposal, not something measured. It uses the ball's rule for a field that is the same everywhere; the nozzle's field is not.

One thing follows that should be known before building. A blast in a vacuum against a wall looks the same at any size, so shrinking the bowl changes the picture but should hardly change the push. That agrees with the simulator's own formula, where the coil current sets whether the field holds and not how hard the engine pushes. If the measured push does change much with the current, it is the grid, and the record will say so.

## Approaches

1. **The Orion blast solver with a shaped wall** (my pick). It already runs in the app, bounces gas off solid cells, and keeps the running pressure that gives the push. It needs a wall that follows a line instead of a flat plate, and the pellet's start instead of a charge's.
2. **The plasma solver with its field switched off.** It already has the pellet's start and the tools. But it carries the field's machinery in every step and measured 21.4 ms per 16 steps against a budget of 6.
3. **No simulation: draw the bubble from the formula.** The engines are already drawn; this would only be a better drawing.

## The work

**Stage 1: prove it (about a day).** No picture in the app yet.

- The wall's rule as plain functions with tests written first: the shrink from the structural limit, the wall's radius at each column, which cells are solid, and the push from the pressure on the wall's faces.
- The blast solver given the shaped wall, behind a setting, so the Orion engine's figures do not change.
- Measured on all six stock engines and at the ends of the coil current, pellet energy and pellet mass sliders: the push as a share of the formula's, steps for a pulse, bad cells, time per 16 steps.

Gate 1:
- No bad cells in any run, and every pulse finishes.
- No push above what the pellet's energy allows (the square root of twice the energy times the mass).
- The Orion engine's own checks still pass unchanged.
- The cost per 16 steps is reported beside the Orion blast's. No slower than about one and a half times that.
- Pass: report the table, and Owen decides whether the picture gets built. Fail: report and stop.

**Stage 2: the picture in the app.** Only after gate 1 and Owen's word. It gets its own plan: the view, the on-screen note about the wall, and what the readouts say.

## Constraints

- Tests first for every rule that can be tested off the graphics card.
- No constant tuned to pass a check. The quarter floor and the cube-root rule are chosen here, before anything is measured.
- Every result, pass or fail, in `docs/future-work.md` in plain English, saying what was measured and what was assumed.
- Measurements on the Intel UHD Graphics 730 in the preview pane unless said otherwise.

## Left to the builder

How the wall's line reaches the shader, how the pellet's start is carried into the blast solver, names. Each to be stated in the record when chosen.

## Not done for this design

No separate reviewer read this before it went to Owen, to save usage.

## Stage 2: the plan for the picture (9 December 2026, after gate 1 passed and Owen said to build it)

The picture reuses what the Orion blast already has: its solver, its drawing of the gas, and its frame logic (when a blast starts, how far the solver is asked to go, when the push is read, falling back to the drawn picture on a machine that cannot keep up). What is the wall's own:

1. **The start** (`src/render/wallInputs.ts`): one function that turns an engine's settings into the pulse the solver runs: the pellet's ball, the wall's rows, the grid. The measuring tools use the same function, so what runs in the app is what was measured at gate 1.
2. **A fixed grid.** Three nozzle radii aft of the ship's end and one and a half out, as measured, whatever the zoom. The Orion blast re-makes its grid as the view changes; a wall would have to be re-made with it, and the push would be lost each time. So the gas is shown out to three radii and fades there.
3. **The reading.** The whole grid's running pressure totals, asked for without waiting (as the plate's are), twice a pulse; the push is `wallPush` on them. A pulse with any cell that had to be put back gives no figures.
4. **Timing.** A pulse runs for 5 solver time units, as measured, shown over three quarters of a second. Engines faster than one pulse a second show one pulse a second, and the caption says how many each stands for.
5. **Colour.** By the gas's heat as a share of the pellet's own starting heat, not in kelvin: in kelvin it would all be white, for good. So the gas dims as it spreads and brightens again where the wall turns it. A choice for the picture, said here.
6. **On screen.** The wall's line is drawn. The caption under the picture says the field is shown as a solid wall. The Display menu offers Simulated and Drawn for these engines, with the same said in its tooltip. The row of simulated figures shows the wall's push beside the formula's.
7. **Drawn instead** when: Drawn is chosen; the field is broken or anything else has failed; the device asks for reduced motion; the browser cannot run the solver; or the machine cannot keep up.

Checked in the running app on all six engines before it is called done.
