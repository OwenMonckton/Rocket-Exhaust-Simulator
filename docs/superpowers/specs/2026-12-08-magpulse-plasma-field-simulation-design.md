# Simulating a magnetic pulse engine's plasma and field: design

8 December 2026. First of three pieces of work that give every drawn-only engine a simulated
exhaust (PRODUCT.md, principle 6). The other two, the electric beam thrusters and the fission
fragment rockets, get designs of their own afterwards and are not covered here.

## What Owen asked for, and why

"Can we give all the drawn engines simulated plumes now." Asked what the simulated versions are
for, he said: a picture that **behaves like the real thing when you move the sliders**. A second
set of figures to check the formula's is welcome but is not the point.

Offered three ways to do the magnetic pulse engines (the gas solver with the field's push
applied to it; a full simulation of plasma and field together; a moving plasma surface), he
chose the **full plasma-and-field simulation**, knowing it is the largest and the riskiest.

## Where things stand

- Five pellets share one engine model (`src/physics/magPulse.ts`): Mini-Mag Orion's fission
  pellet, Daedalus's fusion pellet, the Fusion Driven Rocket's lithium hoops, the Z-pinch and
  VISTA's laser-lit capsule. Sliders: energy per pulse, mass per pulse, pulse rate, nozzle
  diameter, coil current. Vacuum only.
- The model gives each pulse's kick, jet speed, the share of the energy in the jet (fitted for
  each pellet from its paper, `JET_SHARE`), the energy stored in the field, and three gauges
  (field, nozzle heat, igniter). It never works out a field strength anywhere in space.
- The picture (`src/render/magPulseView.ts`) is drawn on the 2D canvas with fixed timings: a
  flash, a ball that swells to 0.62 of the nozzle's wall in 0.18 s, a slug that streams away.
  Nothing in it moves with the coil current or the energy. Four hoops of coil are drawn at
  places `magPulseProfile` (`src/render/geometry.ts`) gives; the pellet goes off at `focusX`.
- The Orion blast solver (`src/render/blastSim.ts`) is the model to build on: 384 by 162 cells,
  axis along x, radius up, finite volume with HLLC fluxes and two-stage time stepping, a partial
  density for the charge's own material, a stand-in thin gas for vacuum, an asynchronous
  read-back, and round it the frame logic (`src/sim/blastFrame.ts`, `blastCycle.ts`), the pacing
  (`blastPace.ts`), the fall back to the drawn picture, the Simulated/Drawn menu and the row of
  simulated figures.

## Goals

1. On a magnetic pulse engine, with Simulated chosen, each pulse shown is a simulation of the
   pellet's plasma and the coils' magnetic field acting on each other, drawn as it runs.
2. Moving a slider changes the picture the way the physics says:
   - more energy: the plasma swells further before it is stopped;
   - more coil current: it is stopped sooner and leaves as a tighter jet;
   - more mass: it swells and leaves more slowly;
   - a wider nozzle: more room before the field holds it;
   - energy the field cannot turn: plasma gets out between the hoops.
3. The field is seen: its lines are drawn, and they bend, crowd together and spring back.
4. The push the simulation gave the engine is shown beside the formula's, with the difference,
   as the Orion blast's is.
5. Simulated or Drawn is a choice in the Display menu; the drawn picture stays exactly as it is.

## Not goals

- The readings, gauges and failures stay the formula's. The simulation adds a picture and one
  row of figures; it never fails an engine or changes thrust or efficiency.
- No field or plasma out of the picture's plane: no swirl, no field going round the axis. The
  Z-pinch's own pinch and the lithium hoops' closing happen before the simulation starts; every
  pellet starts as a hot ball of plasma among the coils, as the drawn picture has it.
- No radiation, neutrons, ionisation, or heat into the coils (the nozzle heat gauge is the
  formula's).
- The electric beam thrusters and the fission fragment rockets.

## What would make it a failure even if it runs

- A figure or picture tuned to agree with the formula. No constant is to be chosen by what it
  does to the gap between the simulated push and the formula's (as with the blast).
- A picture that looks simulated but does not answer to the sliders.
- An existing engine's picture or figures changing. The plume and blast fingerprints recorded
  in `docs/future-work.md` must still match.
- A page that stutters on a slow machine. The pacing and the fall back to Drawn apply here too.

## Approaches considered

1. **The gas solver with the field's push applied** (recommended to Owen, not chosen). One new
   force in the blast solver, the field taken from a formula for the coils and strengthened by
   a rule as the plasma squeezes it. Cheap and sturdy; the field is not solved.
2. **Plasma and field solved together** (chosen). The plasma carries the field with it; the
   field in the empty space round it is worked out afresh as the plasma moves; the field pushes
   back on the plasma where the two meet. Most faithful; new numerical work with real risk at
   the plasma's edge.
3. **A moving plasma surface.** A skin pushed out by pressure and back by the field. Small, but
   an animated formula more than a simulation.

## The physics, as decided

These are the designer's calls (Owen chose the approach, not these), each open to the builder's
correction where the proving step shows it wrong.

**One number for the field.** With nothing going round the axis, the whole field is given by
the flux function psi(x, r): the magnetic flux through the circle of radius r at x, over 2 pi.
The field is its slope (B_x = (1/r) dpsi/dr, B_r = -(1/r) dpsi/dx), so a field made this way
has no sources or sinks by construction, which is the usual stumbling block of such solvers.
Lines of equal psi are the field lines.

**In the plasma, the field is carried.** A hot plasma is so good a conductor that flux cannot
slip through it: psi rides with the plasma (d psi/dt + u . grad psi = 0). The plasma starts
with the coils' field already through it, and as it swells that field is stretched thin inside
it and crowded up outside it.

**In empty space, the field settles at once.** Where there is no plasma there is no current, so
psi satisfies the current-free equation there (r d/dr((1/r) dpsi/dr) + d2psi/dx2 = 0). Its
edges are the plasma's surface, the coils, the axis (psi = 0) and the grid's open edges.

**The coils keep their flux.** Each hoop holds the psi it started with (a superconducting loop
keeps the flux through it; its current rises to do so). So the field between the plasma and the
hoops strengthens as the plasma squeezes it, and the hoops' currents at their peak can be read
off and shown. Assumption: no source says how the real coils are driven through a pulse.

**The field pushes the plasma.** Where psi departs from the current-free equation there is a
current round the axis, J = -(1/(mu0 r)) x (that equation's left side), and the force on the
plasma is J x B, with its work added to the plasma's energy. The force is applied in proportion
to how much of a cell is the pellet's own material, so the thin stand-in gas that fills the
"vacuum" is never pushed about by it.

**The starting field** is the exact field of four circular current loops at the hoops'
positions (`magPulseProfile`), worked out on the processor from the standard loop formula
(complete elliptic integrals). The coil current slider is the nozzle's whole current, as
`fieldEnergy` in `src/physics/magPulse.ts` takes it (Mini-Mag Orion's 50 MA is its five coils
of 10 MA), shared equally among the four hoops. Each hoop's conductor is given a radius of
0.02 of the nozzle's diameter, an assumption fixed in metres so that nothing depends on the
grid's cell: a thin loop's flux at its own wire has no finite value without one.

**The ship is a wall.** The end of the ship (`shipLen`, `shipRadius`) is solid, as the Orion
plate is: plasma that runs forward along the axis strikes it and is turned back, and its
pressure on that face counts toward the push. Assumption: the real designs put a shield or a
magnetic mirror there; none is modelled.

**The starting plasma** is a ball at `focusX` holding the pulse's mass, still, with heat equal
to the energy the formula puts in the jet (`jetJ`: the pulse's energy times `JET_SHARE`, less
the lithium's ionisation). This is an assumption and the weakest one: the papers give the jet's
energy, not the plasma's before the nozzle turns it, except VISTA, which gives both (1,840 MJ
of charged debris of which the magnet turns 32% into the jet). For VISTA's capsule the ball
starts with the 1,840 MJ share instead, so its simulated share turned is a real check against
the paper's 32%. For the other four the simulated push must come out under the formula's (no
nozzle turns all of it), and the row says so. Ratio of specific heats 5/3.

**Units.** Length: the nozzle's radius. Mass: the pulse's. Speed: the square root of twice the
starting energy over the mass. Field: the square root of mu0 times the density unit, times the
speed unit.

**The nozzle is four hoops, and what the plasma does is shown** (Owen's decision, 8 December
2026). On the stock Mini-Mag Orion and Daedalus each pulse's jet carries about 13 times the
energy stored in the coils' field (the formula allows 21.9 times, `FIELD_HOLDS`, an assumption).
A reader of this design predicted, from arithmetic and with nothing run, that a real solve may
show plasma pouring out between the hoops on an engine whose field gauge reads 60%. Owen was
offered a continuous flux-holding shell along the hoops' line instead (Daedalus has one) and
chose to keep four separate hoops and show whatever the physics gives. So: no shell, nothing
adjusted afterwards to make the picture agree with the gauge, and if a stock engine leaks
while its gauge reads healthy, the row's tip and the record say that the simulation and the
formula's limit disagree, and why (the limit is an assumption; the simulation has only four
hoops to hold the field).

## The solver

A new solver beside the blast's, sharing its grid size, its reconstruction and flux code
(`GLSL_STATE`, `GLSL_FLUX` in `src/render/fluidSim.ts`), its floors and its way of reading back.

- **State**: the blast's (density, two momenta, energy; the pellet material's partial density)
  plus psi. Whether psi takes the second scalar channel or a texture of its own is the
  builder's.
- **A step**: (1) the two gas stages as now, with psi carried upwind by the same limited
  scheme, the J x B force and its work added as sources; (2) the current-free equation solved
  over the cells that are not plasma, coils held, starting from the last step's answer.
- **Solving the empty space is the costly part.** Plain relaxation moves a correction one cell
  a sweep, and an error across the whole grid takes thousands of sweeps to die, so a few plain
  sweeps a step would leave the field lagging the plasma by about the plasma's own crossing
  time: the hoops would feel the squeeze late. Plan for a multigrid solve (a few cycles a
  step), or red-black over-relaxation with tens of sweeps, chosen in the proving step by
  measuring the lag (check 3) and the cost (check 7) of each.
- **Plasma or not** is decided from the pellet material's share of a cell, blended over a
  narrow range so the edge is not a staircase.
- **Time step**: the blast's rule with the fast speed sqrt(sound^2 + B^2/(mu0 density)) in
  place of the sound speed, and the same fast speed in the flux code's wave-speed estimates.
  Where the density is very low that speed is capped (the density used in it is floored) so
  the thin edge of the plasma cannot stall the clock. The same floored density must limit the
  acceleration the force gives (cap the force, or a Boris-style correction): capping the clock
  alone would break the stability limit in exactly the cells at risk. The cap is a named
  constant with a comment that it is numerical.
- **Edges**: the axis mirrors; open edges let gas out and hold psi at the loops' own field (far
  from the plasma that is what it is).
- **The push** on the engine is worked out where it lands: on each hoop, its current (from
  the jump in psi's slope across it) times the radial field there, and on the ship's face, the
  gas pressure; summed over time into a running total read back as the blast's plate reading
  is. The axial J x B force on the plasma summed over the grid is kept as a cross-check only:
  the two agree only when the empty space is fully solved and the edges carry no stress.
- **Hoops are not walls.** They are a few cells each that hold psi; gas passes them. Plasma
  seen going between or past them is the picture of a field that could not hold it.
- **Without float render targets** the solver is not built and the picture is drawn, as now.

## The picture

- The plasma is drawn from the grid as the blast is (temperature to colour, density to how much
  it covers), in the plasma's pale blue-white, mirrored about the centreline, over the sky and
  under the 2D drawing of the ship and hoops.
- The field lines are drawn from psi as thin lines at evenly spaced values, in the colour the
  drawn picture's field lines have now. With Simulated chosen the 2D picture leaves out its own
  ball, slug and field lines, and keeps the ship, the hoops, the pellet travelling in and the
  flash.
- Time is slowed as now, and the caption states the slowdown achieved ("Blast slowed N times",
  with the pulses-skipped wording unchanged). One pulse is shown at a time, at most two a
  second, as now.
- Reduced motion, a failed engine, no solver, or a machine that cannot keep up: the drawn
  picture, with the menu's tip saying which, as for the Orion blast.

## The app round it

- `blastOffered`'s rule is widened or twinned so a magnetic pulse engine is offered a simulated
  pulse; the Display menu's first choice reads "Pulse" with Simulated and Drawn (lighter).
  Simulated is the default.
- The frame logic, pacing, fallback and notes of the Orion blast are reused, generalised where
  they name the plate (a run's course, its two readings, "blast cut short", "view changed").
  What cannot be shared cleanly is twinned, not bent.
- Engineer's numbers gains the row "From the simulated gas" for these engines: the push each
  pulse gave, as thrust and efficiency beside the formula's with the percentage between them,
  and, new, the peak of the hoops' summed current beside the slider's ("coils peak at 71 MA"). The tip says
  what the simulation leaves out and why its push is under the formula's.
- `NO_MAGPULSE_SIMULATION_NOTE` goes.

## Proving it first

Before anything is wired into the app the solver is proved by itself with tools in
`src/dev/accuracy.ts`, as the blast was, and the measurements are written into
`docs/future-work.md`. Each is a check against something known, not against the formula:

1. **The field with no plasma.** Relaxing from a rough start must reach the loop formula's
   field; and the loop formula's field, relaxed, must not move.
2. **Flux is kept.** With a plasma run through a pulse, psi at the hoops does not change and
   the flux through the plasma's own material is the same at the end as at the start, to a
   stated tolerance.
3. **A ball in a uniform field.** A hot ball in a field that is the same everywhere must stop
   near the textbook radius R = (mu0 E / (pi B^2))^(1/3) and bounce. (Pushing a uniform field
   out of a ball costs one and a half times the field energy the ball's volume held, because
   the field crowds round its waist.) How near is measured and recorded; a factor of
   two out means something is wrong.
4. **Energy.** Plasma energy plus field energy, less what has left the grid, drifts by no more
   than a recorded few percent through a pulse.
5. **Every slider at both ends, for every pellet**: no cell goes bad, and the steps a pulse
   needs are counted (they set the slowdown and the steps a frame, as for the blast).
6. **VISTA's capsule**: the share of the debris' energy turned into the jet, taken as push
   squared over twice the mass times the debris' energy, beside the paper's 32%. A comparison
   to record, not a pass or fail: the paper's figure is for one coil of 13 m radius, and the
   app draws four hoops in a bell whose proportions no source gives.
7. **Cost**: milliseconds a frame at the steps a frame chosen.

**A gate.** If the solver cannot be made steady at the plasma's edge, or check 3 stays a factor
of two out, the work stops there and Owen is told, with what was measured, before any of it
reaches the app. The first approach (the field's push applied to the gas solver) is the
fallback to offer him then.

## Left to the builder

- Texture layout, the number of relaxation sweeps, the plasma-edge blend, the speed cap, the
  spacing of the field lines, how the frame logic is shared with the blast.
- Whether the starting ball needs a size rule like the blast's slug (a few cells at least).
- The exact wording of notes and tips, in the app's plain English, with figures.
- Tests: plain arithmetic (loop field, units, starting cells, frame logic, readout text) is
  tested without a GPU, test first; the solver itself is proved by the measurements above.

## Risks, said plainly

- **The plasma's edge.** All the force acts in a layer a cell or two thick, from second
  differences of psi divided by r. It may ring or go unstable, worst near the axis. This is the
  reason for the gate.
- **Relaxing a few sweeps a step** makes the empty-space field lag the plasma a little, as if
  the field travelled at a finite speed. Measured in check 3.
- **Cost.** Each step is the blast's two passes plus the sweeps. On a slow machine the pacing
  will cut the steps and the pulse may fall back to Drawn.
- **The starting plasma's energy** is an assumption for four pellets of five, so for those the
  simulated push is a picture's by-product, not a check. The row and the record must say so.
- **It was not the recommended approach.** If the gate trips, the time spent proves the
  cheaper approach is the right one and is not otherwise recovered.
