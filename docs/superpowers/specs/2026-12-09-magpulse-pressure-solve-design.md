# Magnetic pulse engines: the pressure solve (stage 3 of steady stepping)

Design, 9 December 2026. Not yet approved. Nothing here is built.

This is stage 3 of `2026-12-09-magpulse-steady-stepping-design.md`. Owen asked for it after gate 2 failed, against my advice to leave the engines drawn. That design said this stage would get its own design, with what stages 1 and 2 taught. This is it.

## What stages 1 and 2 taught

Once the field holds the plasma, the step is set by the sound speed of the thinnest gas inside the held region: cells at the lowest density the solver allows (0.000001).

One sum explains the size of it. Anything the field holds in sits at about the field's pressure. Sound speed is the square root of (5/3 times pressure over density). For the ball, the field's pressure is 0.37, so gas at the lowest density has a sound speed of about 785. Stage 1 measured 300 to 680 there. So the wisps are not being heated by a fault. They are at the pressure the physics says they must be at, and they are very thin, and that alone makes them fast. This sum was done while writing this design; the agreement with the measurement is the only check on it.

It follows that no change to how the field pushes can fix the step. Either the solver must stop caring about sound speed (the pressure solve), or thin gas must be made to respond more slowly on purpose (a cap).

## Goal

Unchanged: on the fallback solver, the hot ball check passes and a whole engine pulse finishes, on the checks of `2026-12-08-magpulse-field-push-design.md`.

## What would make this a failure even if it runs

- A constant tuned until a check passes.
- Carrying on past a failed gate.
- A result that only holds when the grid is read every frame. Stage 1 found the experimental setting breaks down when the solver's reading of its fastest signal comes back late, as it would in the app.

## Approaches

**A. The pressure solve.** What Owen asked for. Each step is split in two. First the gas is carried along at its own flow speed, with no pressure in it. Then the pressure at the end of the step is found by sweeping the grid over and over until it settles, and that pressure pushes the gas. Sound speed no longer limits the step; only flow speed does. This is a known method (Kwatra and others, 2009, "A method for avoiding the acoustic time step restriction in compressible flow").

What it costs and risks:
- It replaces the heart of the solver's step: the fluxes have to be split into a carrying part and a pressure part. Days of work.
- The sweeps have to settle across densities that differ by a million times or more between the plasma and the wisps. That is the hard case for sweeping, and how many sweeps it needs is not known.
- Flow speed still limits the step. Stage 1 found flow speeds in the hundreds in the wisps. Whether they stay that high once pressure is solved this way is not known.
- Cost: the fallback already measures 21.4 ms per 16 steps on this graphics card against a budget of 6. A sweep measured about 0.07 ms, so 40 sweeps a step would roughly triple the cost of a step.

**B. A cap on sound speed.** Not asked for; found while writing this. The solver already caps the field's speed at 4 by making gas in a field act heavier. The same can be done for the gas's own pressure: gas acts heavier by an amount that grows with its pressure over its density, so its sound speed can never pass the cap. Dense plasma is untouched; only thin hot gas is slowed. About a day. It is an approximation and would need saying on screen: thin gas responds more slowly than it really would.

How it differs from what has been tried: every weight so far came from the field, and the wisps have no field in them, so none of it reached them. This weight comes from the gas itself. It also has to go into the solver's fluxes and its step reckoning, which the earlier variants did not do.

I have been wrong about cheap variants several times in this work, and this could be one more.

**My pick:** B first, as a one-day stage with a gate, then A only if B fails. If B works, the days on A are not needed. If Owen wants A alone, the stages below run without stage 3a.

## The work, in stages with gates

**Stage 3a: the cap on sound speed (about a day).**
- The rule as a plain function with tests written first: the extra weight, the capped sound speed, and that dense gas is left alone.
- The solver: the weight in the change of the gas's speed, in the wave speeds its fluxes use, and in the fastest signal it steps by. Behind a setting, off unless asked for.
- Measured with and without a read of the grid every frame.

Gate 3a:
- Hot ball stops within 10% of the textbook 0.6 and bounces.
- Mini-Mag Orion's pulse finishes with no bad cells in no more than about twice today's steps (about 20,600).
- Both hold without the grid being read every frame.
- Pass: measure all six engines and the sliders' ends as on 8 December, report, and Owen decides about the picture. Fail: report, then stage 3b.

**Stage 3b: prove the pressure solve can settle, before building it (about a day).** Off the graphics card, in plain code with tests: take a held state saved from a run, set up the pressure equation for the step the fallback takes today, and count the sweeps it needs to settle to within 1%.

Gate 3b:
- 40 sweeps or fewer: go on.
- More: stop. The solve would cost more than the steps it saves. The engines stay drawn.

**Stage 3c: build the pressure solve into the solver (several days).** The split step, the sweeps, the push from the solved pressure, behind a setting. It gets a written plan first.

Gate 3c: the same checks as gate 3a, and the cost of a whole pulse measured and reported against today's.

## Constraints

- Tests first for every rule that can be tested off the graphics card.
- Everything new behind a setting that is off unless asked for, so recorded figures still come out the same.
- Every result, pass or fail, in `docs/future-work.md` in plain English, saying what was measured and what was assumed.
- Measurements on the Intel UHD Graphics 730 in the preview pane unless said otherwise.

## Left to the builder

The exact form of the cap's weight, the sweep method and its settings, names. Each to be stated in the record when chosen.

## Not done for this design

No separate reviewer read this before it went to Owen, to save usage.
