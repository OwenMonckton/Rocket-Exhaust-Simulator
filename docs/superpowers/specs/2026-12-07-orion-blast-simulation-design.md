# Simulating the Orion blast: design

7 December 2026. Asked for by Owen: "Today I added a bunch of new nuclear engines to the repo but
none of them actually have any fluid dynamics. So to start off with, can we actually simulate the
plasma explosion from the nukes in the orion drive engines?" He then chose that the simulated
blast sits beside the readings and does not drive them.

Lines marked **(my call)** were decided by Claude, not by Owen, and are his to overrule.

This reverses one decision of `2026-12-03-orion-pulse-design.md`, which kept the gas simulation
out of the nuclear pulse engine. Everything else in that design stands.

## Intent

The simulator's promise (PRODUCT.md) is that the plume is not a drawing. For the two Orion
engines it is one: `src/render/pulseView.ts` draws a shell or a fireball from formulas. This
piece puts each charge's blast into the gas solver, so that what crosses the gap, piles up against
the pusher plate, bounces back and spills past its rim is worked out, not drawn.

Success looks like: pick Orion 10 m, fire it, and watch each blast as simulated gas. In a vacuum,
a fast cone of tungsten plasma crosses the gap, stops against the plate in a bright layer, and
that layer springs back and squirts out sideways. In air, a fireball grows, its blast wave strikes
the plate and wraps round it. Take the altitude from the ground to space and the one turns
smoothly into the other. Under the readings, "From the simulated gas" shows the push the grid
measured on the plate and how far it is from the formula's.

## Goals

- The blast of a **Nuclear pulse** engine is simulated by the gas solver, in vacuum and in air, on
  every world.
- The Display menu offers Simulated and Drawn for it. Simulated is the default where the browser
  can run it.
- The push on the plate is measured from the grid once per blast and shown beside the formula's
  thrust and efficiency, with the gap as a percentage, as it is for other engines.
- Every existing engine's simulated gas is unchanged, to the last digit.

## Non-goals

- The readings, gauges, failures, thrust trace, sound and share links do not change. They stay on
  the formulas in `src/physics/pulse.ts`, pinned to General Atomic's figures.
- The magnetic pulse engines and the fission fragment rockets. A magnetic nozzle needs magnetic
  forces on the plasma, which this solver does not have. They are later pieces.
- Inside the charge. The simulation starts just after the charge has fired (see below).
- Radiation carried through the gas, ionisation, the plate's surface boiling off, the oil sprayed
  on it, the hole in its middle, and the ship behind it. The gas is one ideal gas.
- The plate moving during a blast. In the time a blast takes (a fraction of a thousandth of a
  second) the plate moves millimetres, so in the grid it stands still.
- "Show inside" views (gas speed, gas temperature) of the blast, and a simulated figure for the
  peak pressure on the plate. Both are natural next steps; neither is in this piece **(my call)**.

## Anti-goals

- Tuning the simulation until its push matches the published thrust. The gap is expected (the
  formula has the debris stick to the plate; simulated gas bounces off it) and is to be shown and
  explained, not removed.
- Invented numbers. Every assumption about the charge is a named constant with a comment saying
  where it comes from, and is listed in `docs/future-work.md`.
- Changing anything an existing engine's gas does. `fingerprints()` and `engineFingerprint()` in
  `src/dev/accuracy.ts` give the same results before and after.
- Red for anything but fire and the redline (DESIGN.md).

## Approaches

1. **A blast mode inside the existing plume shader.** Least new code. But the shader is already
   full of branches for nozzles, spikes and walls, graphics cards pay for branches whether taken
   or not (which is why a lean build of it exists), and any slip changes every engine's plume.
2. **A blast build of the same solver (chosen).** The numerical core of `src/render/fluidSim.ts`
   (the gas state, the slope limiter, the flux across a face, the two-stage step, the ring
   geometry) is shared. What a blast needs differently (its boundaries, its one solid, its
   starting state, no housekeeping for open air) is its own code, compiled as its own program, as
   the lean build is. Existing engines run the program they run today.
3. **A separate solver in TypeScript.** Testable in node, but at this grid it is hundreds of times
   too slow to run live, and it would be a second solver to keep honest.

Owen left the how to Claude; 2 is Claude's pick **(my call)**.

## What the grid holds

The solver's shape already fits: it works on a half-slice spun round the centreline, and Orion has
its charge on the centreline behind a round plate.

- **Layout.** The centreline is the engine's axis. The plate is a solid disc standing in the
  grid, with open grid beyond its rim and a strip of open grid behind it (toward the ship), so
  gas can pass the rim and curl round. The charge is on the centreline, the standoff away from the
  plate's face. All outer edges let gas leave freely.
- **Units.** Not a nozzle's exit gas. Length is in plate radii, speed in units of the debris
  speed, density in units of the charge's mass spread over a cube one plate radius on a side
  **(my call)**. For the 10 m engine that unit of density happens to be close to sea-level air.
- **Vacuum.** The solver cannot hold nothing. The space round the engine is filled with gas so
  thin that all of it between the charge and the plate weighs under a hundredth of the debris,
  and cold enough to be still **(my call)**.
- **Air.** The world's air at this altitude, at its true density and pressure in these units.
  Nothing tops it back up or clears it away: a blast wave is the air moving, and the housekeeping
  that keeps air still round a steady plume would erase it.
- **The gas.** One ideal gas for the whole grid, as the solver has. Its ratio of specific heats is
  5/3 (a plasma) in a vacuum and moves toward 1.4 (air) as the air between the charge and the
  plate comes to outweigh the charge, by a smooth rule the builder picks. It is fixed for each
  blast **(my call)**.
- **The second field** the solver already carries (how much of each cell is exhaust) marks the
  charge's own material apart from air.

## How a blast starts

The grid is filled afresh for every charge. The starting state is built by a pure function from
the same figures the readings use (`pulse.ts`), and tested in node.

- **The debris.** A slug of plasma at the charge's place, already moving toward the plate inside
  its cone (`CONE_HALF`). It carries the formula's debris mass (`SIGMA` of the charge) and the
  formula's debris momentum, exactly. So any gap between the simulated push and the formula's is
  what the gas did on the way and at the plate, not a different start.
- **The rest of the charge.** The other nine-tenths of its mass flies apart evenly in all
  directions. Together with the debris it carries a stated share of the yield as motion: a
  quarter, the textbook figure for a burst in a vacuum, to be confirmed against a source during
  the build and labelled an estimate if it cannot be **(my call)**.
- **The X-rays.** Most of the yield leaves as X-rays, which this gas cannot carry. In a vacuum
  they are simply gone. In air they are stopped by the air and are what makes the fireball: their
  heat is spread evenly through the air round the charge, out to the radius whose air they can
  bring to a stated temperature (about 300,000 K, where a fireball's blast wave takes over from
  its radiation; an estimate to be cited). In thick air that is a ball a few metres across and the
  simulation's energy adds up to the same half of the yield the formulas use (`BLAST_SHARE`). In
  thin air the ball is larger than the grid, the heat is spread thin, and it pushes little
  **(my call)**.
- **Size.** The slug and the ball are given enough cells to be smooth; the exact shapes and speed
  spread are the builder's, inside the rules above.

## The picture

- **Layers.** The WebGL layer draws the sky, as now, and over it the simulated gas. The 2D layer
  still draws the ship, the shock absorbers, the plate, the charge on its way out, the flash (which
  is light, not gas), the caption, a failure, and the scale bar. With Simulated on it no longer
  draws the shell, the fireball or the glow on the plate's face: the grid supplies those.
- **Colour and brightness** come from the grid's temperature and density by one stated rule:
  hotter is whiter, thinner is fainter, the charge's material cools through the tungsten tint and
  shocked air through the fireball's yellow to its ember. The colours are the ones `pulseView.ts`
  uses today. How the rule is written is the builder's.
- **Time.** As now: the plate swings at true speed and the blast is slowed. All of this is
  **(my call)**:
  - *The clock leads, the gas follows.* The cycle stays what it is today, a pure function of the
    clock (`cyclePhase`): when the charge goes, when the plate takes its kick, when the thump
    sounds. The solver is slaved to it. Nothing waits for the grid.
  - *Even slow motion.* The blast is slowed by one factor from flash to kick, chosen so the
    formula's arrival time (`blastArrival`) lands on the kick. So a fireball is seen to slow as it
    grows, as it truly does. The solver's time step follows the fastest gas in the grid, which is
    far faster in the first instants than later, so the first frames need many more steps than
    the rest. Each frame takes the steps it can afford; where that is too few the gas falls
    behind the clock and catches up as it slows.
  - *The flash-to-kick time* stays a quarter second for the Drawn picture (`ARRIVAL_S`, and the
    tests that pin it, are untouched). The Simulated picture has its own figure, which may be
    longer if that is what a frame can afford; with Simulated on, the plate's kick and the thump
    follow it.
  - *A machine that cannot keep up* shows the gas reaching the plate after the plate has jumped.
    The caption gives the factor actually achieved up to the gas's arrival where the solver knows
    it, and otherwise says the blast is running behind; it never states a factor that was only
    aimed for.
- **One blast per charge.** A blast runs on the settings it went off with; a slider moved while
  it runs shows from the next charge **(my call)**. Zooming carries the gas over to the new grid,
  as it does for a plume. The grid always holds the plate, the strip behind it and the charge with
  room round it, whatever the zoom.
- **The plate's swing.** In the grid the plate stands still; on screen it swings by metres. The
  gas is drawn stretched between the charge's place, which stays put, and the plate's face, which
  moves, so the gas stays against the plate. This follows the drawn picture, where Owen asked for
  the debris to be kept against the plate as it swings in **(my call)**.
- **Stopping.** With the engine stopped, the blast in the grid runs out and no new one starts. A
  failure clears the grid.
- **Less motion.** For anyone who has asked for reduced motion the picture stays the still, drawn
  one it is today **(my call)**.

## The Display menu

- For a nuclear pulse engine the first choice is offered and reads **Blast**: Simulated or Drawn
  (lighter). "Gas inside the engine" is still not offered: there is no inside.
- Drawn is today's picture, unchanged, and is what a browser without the solver gets.
- The magnetic pulse engines are still not offered a simulation, and their note says why in words
  that are still true ("A blast is not a steady flow the simulation can follow" no longer is).

## The simulated figures

- **What is measured.** The push on the plate: pressure on its face less pressure on its back,
  over its area, added up over the blast. The solver keeps a running total of pressure in the
  cells beside the plate, so one reading per blast is enough; readings are not free (about a
  frame each, as measured for the engine's grid).
- **What is shown.** In the existing "From the simulated gas" row: thrust (the push of one blast
  times pulses a second) and efficiency (the push over the charge's weight), each with its gap
  from the formula's. No flow line: the flow is the charges, which are given, not simulated.
- **When there is none.** A few words, as other engines have: before the first blast has run its
  course; with the engine unlit; with Drawn chosen; when the next charge came before the push was
  over; when the plate is too few cells across in this view to measure. The tooltip spells them
  out and says why the simulated push is larger than the formula's.
- **Which blast, against which formula.** The figure is from the last blast that ran its course,
  and its gap is against the formula's figure for the settings that blast went off with, not the
  settings showing now. So during a climb or a slider drag the row stays filled, is at most one
  charge old, and never sets a push from one altitude beside a formula for another **(my call)**.

## Risks, and the proving step

Three things are not known until the solver is run, so the build starts by proving them in the
browser with `src/dev/accuracy.ts`, before any of the picture or the menu is built **(my call)**:

1. **Very fast, very cold gas.** In a vacuum the debris moves at a hundred times its own speed of
   sound. The solver's numbers are single precision and its floors on density and pressure add a
   little heat. The push on the plate should not care (it is the gas's momentum); the picture's
   temperature might.
2. **The time step in air.** The plume solver sets its time step once, from the fastest the gas
   could ever go. A blast in air cannot: its debris starts at 200 km/s and its blast wave reaches
   the plate at a few km/s, so a fixed step would need many thousands of steps where a period
   affords under two thousand. The blast program's step has to follow the fastest gas actually in
   the grid, which it must learn without a costly reading every frame; how is the builder's. Even
   then the heart of a fireball stays fast long after the blast wave has slowed. Spreading the
   X-rays' heat over the air, as above, is what should keep the steps affordable; whether it does
   has to be measured.
3. **Steps a frame.** A blast has to reach the plate and finish pushing inside the time between
   charges on screen. The blast program is lighter than the nozzle one and runs alone, so it may
   be able to take more steps a frame than the 32 the plume takes.

The proving step measures, and records in `docs/future-work.md`:

- With no plate, in sea-level air: the blast wave's radius against the Sedov-Taylor law the
  formulas use. Aim: within 10% from a third of the standoff outward.
- In a vacuum: when the debris reaches the plate against standoff over debris speed. Aim: within
  5%.
- Mass and energy in the grid before anything leaves it. Aim: held to 2%.
- Both stock engines in a vacuum, and the 10 m with a 0.15 kt charge at sea level (the stock
  charge fails there): steps needed for the blast to run its course, against what a frame affords.
- Every pulse slider at both ends on every world: nothing infinite, and which settings cannot be
  afforded.
- `fingerprints()` and `engineFingerprint()`: unchanged.

The aims are targets, not gates. A miss is recorded with its size and brought to Owen with what it
means before the rest is built; it is not tuned away or hidden.

Where a setting needs more steps than its time allows (very thick air is the likely case), the
picture falls back to Drawn for that setting and the Display menu says so, as a nozzle too long to
simulate whole does today **(my call)**.

## How it plugs in

- `src/render/fluidSim.ts`: the shared core, and the blast program beside the full and lean ones.
  Whether the shader text is split into pieces or switched with `#define`s is the builder's, so
  long as the full and lean programs compile from the same text as today.
- A new pure module for the blast's inputs: units, the starting state, the grid's extent, the push
  from a reading. Tested in node, as `initialEngineState` and `gridLength` are.
- `src/render/plume.ts` and `plume.frag.ts`: stepping and drawing the blast grid.
- `src/sim/runtime.ts` and `src/sim/stageRules.ts`: when a blast starts, which picture is used,
  the simulated figures and their notes.
- `src/render/pulseView.ts`: leaves the gas out when the grid is drawing it.
- `index.html`, `src/main.ts`, `src/ui/copy.ts`, `src/ui/readouts.ts`: the menu's wording and the
  row's lines and tooltip.
- No new field in `EngineConfig`, so no new share-link version.

## Constraints

- The branch is `orion-blast-sim`, from `origin/main`, where the nuclear engines are. More engines
  are being added to main the same day, in files this touches (`runtime.ts` above all): expect to
  rebase.
- TypeScript, Vite, Vitest, WebGL2. Tests run in node with no canvas, so everything but the
  shader is pure functions tested first; the shader is checked in the browser with the accuracy
  tool and its measurements recorded.
- `npm test`, `npx tsc --noEmit -p .` and `npm run build` all clean.
- Plain English in every label, tooltip and note; figures with units.
- Existing pulse tests (`pulse*.test.ts`, `pulseView.test.ts`, `ui/pulse.test.ts`) pass unchanged
  except where a test pins the wording or the offer this design changes.
- `docs/future-work.md` gets a dated entry: what was built, every assumption, every measurement,
  and what was not checked. PRODUCT.md's lines on what is simulated are brought up to date.

## Left to the builder

- Every constant not fixed above: the thin gas that stands in for a vacuum, the floors, the
  smooth rule for the gas's ratio of specific heats, the slug's and the ball's shapes, how many
  cells the plate's thickness takes in the grid, steps a frame.
- How temperature and density become colour and brightness, inside the rule above.
- How the grid's running total of pressure is kept and read.
- The exact wording of the menu, the notes, the tooltip and the caption.
- The order of work after the proving step.
