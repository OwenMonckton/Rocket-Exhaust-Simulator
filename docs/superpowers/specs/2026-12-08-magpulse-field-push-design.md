# Simulating the magnetic pulse engines: the field's push on the gas solver

8 December 2026. Approved by Owen the same day. This replaces the approach of
`2026-12-08-magpulse-plasma-field-simulation-design.md`, whose solver failed its gate (see
"Simulating the magnetic pulse engines: the proving step" in `docs/future-work.md`). That
design's goals, non-goals and "what would make it a failure" stand; only the physics of the
field changes.

## Why

The solver that followed the field as the plasma squeezed it cost too much on integrated
graphics and lost most of the field's push into the edges of its grid. Owen chose the fallback
that design named: the gas solver with the field's push applied by formula.

## Approaches

1. **The hoops' field fixed, strengthened by a squeeze rule** (chosen). Below.
2. **The hoops' field fixed, no squeeze.** Simplest, but a stock pulse carries about 13 times
   the energy stored in the field, so the plasma would blow through the hoops every time.
3. **Fix the full solver's edges.** Keeps the moving field, does nothing for its cost.

## The physics

- **The gas** is as the proving step built it: a hot ball at the focus holding the pulse's mass
  and energy, the ship's end a wall, vacuum a thin stand-in gas, the same grid and units.
- **The field** is the exact field of the four hoops from the loop formula, worked out once
  and never moved.
- **The push.** A plasma keeps the field out of itself, so the field presses on it as a
  pressure of B²/2 (magnetic constant 1) where the plasma ends. The force on each cell is that
  pressure times the slope of how far cells are plasma (`plasmaShare`), which points into the
  plasma; inside the plasma and in empty space it is nothing. A hot ball in an even field is
  squeezed from all sides and stops swelling where its own pressure has fallen to the field's.
  (First built as minus the slope of the pressure through the plasma's whole body. That gives
  the same total force but does the wrong work: it gave a pulse 174% of the most push its energy
  allows. The form here takes from the plasma exactly what the squeezed field stores.)
- **The squeeze rule.** At each station along the nozzle, the plasma fills some share f of the
  circle inside the nozzle's line (the hoops' radii, joined by straight lines). The flux that
  was spread over the whole circle is crowded into what is left, so the field there is taken
  as 1/(1 - f) times stronger, and the pressure as that squared. f is capped where the plasma
  would reach the hoop's conductor (radius 0.04 of the nozzle's radius, as the first design
  assumed): f at most 0.9216, the field at most 12.8 times. Forward of the first hoop and aft of
  the last there is no squeeze. This is a rule standing in for the hoops' currents rising; it is
  an assumption and is said so wherever the figures are shown.
- **The speed cap** of the proving step (`ALFVEN_CAP`, 4) is kept: thin plasma is moved as if
  heavier by the squeezed B² over the cap squared.
- **The push on the ship** is the equal and opposite of the push the plasma was given, plus the
  gas's pressure on the ship's end. Nothing is lost to edges because the field is not solved.
- **What the picture cannot show:** field lines bulging or the hoops' currents rising. The
  squeeze at its most is reported as a number.

## How it is built

A second way of running the proving step's solver (`src/render/plasmaSim.ts`), chosen at the
start of a pulse: the field is not carried, not settled and its edges do nothing; the force is
the one above; one extra small pass a step adds up each column's filled share. The rules are
plain functions on the processor with tests, and the shader is their twin.

## Proving it first

Measured in the app's browser before any picture, each run twice:

1. With the coil current at nothing the pulse is the plain gas: no push from the field.
2. Stock engines: no bad cells; steps for a pulse; push against the formula's; the squeeze at
   its most; how much of the pellet left through the last hoop and how much any other way.
3. Mini-Mag Orion's sliders at their ends: no bad cells.
4. Cost a frame, timed with a real read-back.

**Gate:** a bad cell at a stock setting, or a pulse that cannot be played in reasonable time
on the measuring machine, stops the work for Owen to see. The picture and the app come in a
second plan after he has seen the figures.
