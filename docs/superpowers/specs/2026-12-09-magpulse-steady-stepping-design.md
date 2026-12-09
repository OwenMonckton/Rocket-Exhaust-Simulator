# Magnetic pulse engines: stepping that stays steady when the field holds thin plasma

Design, 9 December 2026. Not yet approved. Nothing here is built.

## Why

The six magnetic pulse engines are drawn, not simulated. Two solvers have been tried and neither passes its checks (see `docs/future-work.md`, 8 December 2026). Two experiments on 9 December showed that the field can be made to hold thin plasma on the fallback solver, and that once it does, the time steps get so short that an engine's pulse does not finish. Owen asked for the larger build that goes after this.

The goal is unchanged: a plume for these engines that behaves like the real thing when the sliders move, with honest numbers, for tinkerers and builders.

## What was found while writing this, and what it changes

I had been calling this build "implicit stepping of the field's push". Reading how the solver picks its step length shows that is probably the wrong target.

The step is set by the fastest signal in any cell: the gas's own speed, plus its sound speed, plus the field's speed (`REDUCE` mode 0 in `src/render/plasmaSim.ts`). The speed cap limits only the field's part. But when the field holds plasma, the plasma's pressure at the held edge is about equal to the field's pressure there. Thin gas at that pressure has a sound speed about as high as the field's uncapped speed. So the cap cannot keep the step long: the gas's own sound speed takes over. This is my reading of the code and the physics. It has not been measured.

If it is right, steadying the field's push alone would not help. The gas's pressure would have to be made steady too, which is a bigger piece of work. If instead the gas's own flow speed is what sets the step, no steady-stepping scheme helps, because flow speed is a limit every scheme of this kind keeps. So the first job is to measure which it is.

## Goals

- Find out, by measurement, what sets the step when the field holds thin plasma.
- If it can be fixed, a fallback solver where the hot ball check passes and a whole engine pulse finishes in about the steps the fallback takes today (about 10,300 for Mini-Mag Orion).
- The checks of the fallback's design (`2026-12-08-magpulse-field-push-design.md`) are the bar, unchanged.

## Not goals

- Not the full solver with the field solved (pull request 13). This builds on the fallback, where the field is fixed.
- Not wiring any engine's picture into the app. That is a later project, and only if the checks pass.

## What would make this a failure even if it runs

- A constant tuned until a check passes.
- A plume that looks right while the push, the leak or the slider directions are wrong and unlabelled.
- Carrying on past a failed gate.

## Approaches

1. **Steady the field's push only.** The smallest build. By the reading above it probably does not help, because the gas's sound speed would still set the step.
2. **Steady the gas's pressure and the field's push together.** Each step, the pressure is worked out by repeated sweeps over the grid, so the sound speed no longer limits the step. The step is then limited by flow speed only. Each step costs several times more (the full solver's 8 sweeps a step measured 30.2 ms per 16 steps against a 6 ms budget), so it only pays if the steps get much longer. Days of work, and the hardest to get right.
3. **Give thin gas in the field the cap's weight in its own sound speed too.** The experiments already put the cap's weight on the gas's pressure push. This carries the same weight into how the solver's fluxes and step length see that gas. About a day. It is an approximation: thin gas in a strong field would respond more slowly than it really does. That would need saying on screen.

**My pick:** measure first, then try 3, and go to 2 only if 3 fails and the measurement says 2 could work. Owen has handed me the how, so this is my call; say if you want a different order.

## The work, in stages with gates

**Stage 1: measure what sets the step (about half a day).** On the hot ball and on Mini-Mag Orion's pulse, with `weight: 'all'`, record for the cell that sets the step: where it is, how far it is plasma, and how much of its signal is flow speed, sound speed and field speed. Do this at several times through the run. This needs a probe that reads the solver's state correctly; the one written on 9 December did not.

Gate 1:
- Sound speed in thin gas sets the step: go to stage 2.
- Flow speed sets the step: stop. Record it. The engines stay drawn.
- Something else: stop and report before going further.

**Stage 2: approach 3 (about a day).** Tests first for the rule; then the solver; then the measurements.

Gate 2, on the fallback design's checks:
- Hot ball within 10% of the textbook stop, and bounces.
- Mini-Mag Orion's pulse finishes with no bad cells, in no more than about twice today's steps.
- If both hold, measure all six engines and the sliders' ends as on 8 December, and report. Then Owen decides whether the picture gets built.
- If not, report, and ask before stage 3.

**Stage 3: approach 2, only if asked for after gate 2.** It gets its own design then, with what stages 1 and 2 taught.

## Constraints

- Tests first where a rule can be tested without the graphics card. Measurements in the browser with the tools in `src/dev/accuracy.ts`.
- Everything new stays behind a setting that is off unless asked for, so every figure already recorded still comes out the same.
- Every result, pass or fail, goes in `docs/future-work.md` in plain English, saying what was measured and what was assumed.
- Measurements are on the Intel UHD Graphics 730 in the preview pane unless said otherwise.

## Left to the builder

The exact form of the weighted sound speed, how the probe reads the state, and the names. Each is to be stated in the record when chosen.

## Not done for this design

No separate reviewer read this before it went to Owen, to save usage. It is short enough to read whole.
