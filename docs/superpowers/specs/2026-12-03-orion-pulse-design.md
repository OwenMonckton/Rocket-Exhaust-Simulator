# Nuclear pulse engine (Project Orion): design

3 December 2026. Asked for by Owen: "I would also love to see a nuclear pulsed fission engine. I
know that isn't continuous exhaust but we could simulate the outward expansion of the plasma from
the explosion." He then chose Orion with a pusher plate over pulses in a magnetic nozzle, and a
blast model of its own over reworking the gas simulation.

Lines marked **(my call)** were decided by Claude, not by Owen, and are his to overrule.

## Intent

Add the first engine that works in separate bangs rather than a steady flow: Project Orion, the
1958 to 1965 General Atomic design. Small fission charges are thrown out behind a thick steel
pusher plate and set off; the plasma strikes the plate, and shock absorbers turn the kicks into a
push the ship can bear. The audience is the same tinkerers and builders as the rest of the
simulator: it should be fun to fire, and every figure on screen should come from stated physics.

Success looks like: pick an Orion from the engine picker, fire it, watch each charge go off and
its plasma spread and strike the plate, see the plate jump and the shock absorbers stroke, read an
average thrust and efficiency close to the published design's, then change the charge or the
plate and break it in ways that make sense.

## Goals

- A new energy source, **Nuclear pulse**, under Nuclear in the Energy source menu.
- Two example engines from the 1964 General Atomic study for NASA: the 10 m and the 20 m
  Orion **(my call)**. Their published thrust and efficiency are pinned by regression tests, as
  every other example is.
- A picture of each blast spreading outward, in vacuum and in air, in slow motion with the
  slow-down stated on screen.
- Readings, gauges, the thrust trace, failures, share links and the log all work as they do for
  other engines.

## Non-goals

- The existing gas simulation takes no part. The Display menu's Simulated and Drawn choices are
  not offered for this engine, as they are not for a beam thruster.
- No fallout, radiation dose, electromagnetic pulse or crew shielding.
- No fusion pulses (Daedalus), no magnetic nozzle (Mini-Mag Orion), no flight path.
- No detail inside the charge: how the fission device works is not modelled, only its yield, its
  mass and where its debris goes.

## Anti-goals

- Invented numbers. Where a figure is fitted or estimated, the code comment, the tooltip and
  `docs/future-work.md` say so. Reference figures are confirmed against a published source during
  the build; one that cannot be confirmed is labelled an estimate and not pinned as fact.
- A cartoon. The shell's size, speed and brightness in the picture come from the same pulse
  figures the readings use.
- Red used for anything but fire and the redline (DESIGN.md).

## Approaches

1. **A blast model of its own (chosen).** The spread of the plasma is worked out from formulas
   and drawn on the 2D canvas, as the beam thrusters' picture is. Testable figure by figure, the
   same in vacuum and air. It does not show a shock bouncing back off the plate.
2. **The gas simulation.** Set the blast off as a ball of hot gas in the GPU solver. It would show
   reflected shocks, but the solver works in units of a nozzle's exit gas, cannot reach a vacuum,
   and is unproven at these temperatures. Riskier and much longer; possible later for air only.
3. **Both: formulas in vacuum, gas simulation in air.** All of the work of 2 plus the work of 1.

Owen picked 1.

## What the user sets (all my call)

| Control | Meaning | Kept in |
|---|---|---|
| Charge yield | Energy of each charge, kilotons | new `pulseYieldKt` |
| Charge mass | Mass of one whole pulse unit, kg | new `pulseMassKg` |
| Standoff | Distance behind the plate at which it goes off, m | new `pulseStandoffM` |
| Pulses a second | Rate at full throttle | new `pulseRate` |
| Plate diameter | Width of the pusher plate, m | `exitDia`, as a beam thruster's diameter is |
| Plate thickness | Steel thickness, which sets the plate's mass | `wall` |
| Shock absorber travel | How far the plate may move toward the ship, m | new `absorberTravelM` |

The throttle scales the pulse rate, which is how Orion throttled. The Exhaust, Fuel, Oxidiser,
Cooling, chamber, throat, nozzle, pressure and mixture controls are hidden. The Propellant menu
shows the one thing a charge throws: tungsten.

New fields are added to `EngineConfig`, which means a new share-link version; older links open
unchanged with the defaults.

## The physics

One file, `src/physics/pulse.ts`, with pure functions, tested without a canvas.

For one pulse:

- **Energy.** Yield times 4.184e12 J per kiloton.
- **Debris speed.** A share of that energy becomes the motion of the charge's propellant. That
  share is the model's one fitted number: set so that the 10 m design gives its published
  efficiency, then checked against the 20 m design without refitting. The check's result is
  recorded, pass or fail.
- **Aim.** Orion's charges threw their propellant in a cone toward the plate. The share that
  strikes the plate follows from the cone's spread, the standoff and the plate's diameter. Too far
  back and most of it misses; closer and more is caught, at a price below.
- **Impulse.** Caught mass times speed, allowing for the angle it arrives at. Effective
  efficiency (Isp) is impulse over the whole charge's weight. Average thrust is impulse times
  pulses a second.
- **The plate.** Its kick is impulse over its mass. The pressure on its face is the impulse per
  square metre over the time the debris takes to arrive. The heat on its face is the energy
  arriving per square metre.
- **The shock absorbers.** The travel a kick needs follows from the plate's speed and the
  absorbers' stiffness; the plate must be back before the next charge, which caps the pulse rate.
- **In air.** The air between the charge and the plate is swept up by the debris, which slows it
  and heats it into a fireball whose radius grows with time by the Sedov-Taylor law. The fireball's
  pressure adds impulse and adds load on the plate. This part is an estimate: no published Orion
  figure for it will be pinned, and the tooltip says so. Thicker air (Venus) loads the plate more.

The three gauges keep their places **(my call)**:

- **Wall stress** becomes **Plate stress**: face pressure against what the steel stands.
- **Heat load** becomes **Plate heating**: energy per square metre against what ablates it away.
- **Instability** becomes **Absorber travel**: travel used against travel there is.

Three new failures, each with its own notice and log line:

- **Plate shattered**: the charge was too big or too close for the plate's thickness.
- **Plate burnt through**: more heat on its face than it can shed between pulses.
- **Shock absorbers bottomed out**: the kick used more travel than there is, or the next charge
  came before the plate was back.

Readings: average thrust, efficiency, and in place of the nozzle rows: impulse per pulse, plate
kick in metres a second, debris speed, the share of debris caught, and propellant used per second.
Figures that mean nothing here (chamber pressure, exit Mach, expansion ratio) are left out, not
shown as zero.

## The picture

One file, `src/render/pulseView.ts`, drawn on the 2D canvas over the sky, as `beamView.ts` is.

- The engine: the end of the ship, two stages of shock absorber, the pusher plate with its
  central hole, at true scale against the scale bar.
- Each cycle: a charge leaves through the hole and travels to the standoff; a flash; the debris
  spreads as a shell, densest along the cone toward the plate; the part that strikes the plate
  lights its face; the plate jumps toward the ship and the absorbers bring it back.
- In vacuum the shell keeps its speed and thins. In air it becomes a fireball that grows and
  slows by the same law the physics uses, then cools and fades.
- Time: the plate's motion plays at true speed, about a pulse a second. The blast, which is over
  in under a thousandth of a second, is slowed so its spread can be seen, and a caption states
  the factor ("blast slowed 2,000 times") **(my call)**.
- Colour: the flash white, cooling through the propellant's own glow; no red.
- Reduced motion: the flash does not strobe; the shell and plate still move.

The thrust trace shows what the ship feels after the absorbers, with each kick visible as a
ripple, and its caption gives the average. The rumble plays a thump per pulse where there is air
to carry it.

## How it plugs in

Follows the beam thrusters' pattern: a predicate (`isPulse`) beside `isBeam`, a branch in
`simulate`, a branch in the stage to draw `pulseView`, hidden controls by a set, and copy keyed by
energy. `SimResult` gains an optional `pulse` block, as it has an optional `electric` one.

## Settled after a fresh reader's questions (all my call)

- **The fit and its check.** The fitted share is applied to the whole charge's mass, so the
  charge's inner make-up is not a second unknown. The 10 m example matches its published
  efficiency and thrust to within 1% by the fit. The 20 m example passes if it lands within 15%
  of its published figures with nothing refitted, and those are then pinned. If it misses, it
  still ships, pinned at what the model gives, with the gap stated in its blurb and in
  `docs/future-work.md`. No second fitted number is added.
- **Published figures are pinned in vacuum only.** In air the readings are whatever the estimate
  gives, including a sea-level efficiency above the vacuum one if that is what comes out, and the
  readings' tooltips say the air figures are an estimate.
- **Both examples must run without failing at Earth's surface** as built, and a test holds them
  to it: Orion was meant to lift off from the ground. Picking one leaves the altitude where it
  is. Other worlds are free to break it; Venus is expected to.
- **Plate heating is worked out afresh each instant, not added up over a firing.** The gauge is
  the heat arriving per pulse times the pulse rate, against what the plate can shed between
  pulses. Nothing creeps while firing, and `simulate` stays without memory.
- **A pulse rate faster than the absorbers can follow is a failure, not a silent cap.** The
  Absorber travel gauge shows it coming.
- **Engine scale is hidden**, as for a beam thruster. Each size has its own slider.

## Constraints

- TypeScript, Vite, Vitest; tests run in node with no DOM, so UI logic is pure functions.
- Test first for every piece. `npm test`, `npx tsc --noEmit -p .`, `npm run build` all clean.
- Plain English in every label, tooltip and log line; figures with units.
- DESIGN.md: flat panels, 3px radius at most, Barlow type, no eyebrow labels.
- `docs/future-work.md` gets a dated entry, including what was not checked.

## Left to the builder

- The constants: cone spread, steel's limits, absorber stiffness, slider ranges and defaults,
  chosen so both examples run inside every limit as built, and cited where they come from.
- The exact wording of tooltips, notices and log lines.
- How the cycle is paced on screen within the rule above.
- Whether the plate's central hole and the charge's path are drawn in section or in outline.
