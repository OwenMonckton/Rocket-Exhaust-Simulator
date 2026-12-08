# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Tinkerers and builders: space enthusiasts who want to build rocket engines from parts, push them to their limits, compare the numbers and share what they made. They are comfortable with some jargon but are not rocket engineers, and neither is the owner.

They use it on a laptop or desktop screen. A phone must work, with a simpler layout, so that a shared link is not broken.

## Product Purpose

A 2D rocket engine simulator that runs in the browser. You pick an example engine or build your own, fire it, and watch a simulated exhaust plume change as the engine climbs from sea level to vacuum, while the readouts show thrust, efficiency and what the nozzle is doing. The same engine can be fired on Venus, Mars or Titan to see what a different air does to it.

Success is enthusiast-level fun: someone builds an engine they are curious about, sees it behave believably, and understands why.

## Positioning

The plume is not a drawing. A gas simulation runs from the combustion chamber through the nozzle and out into the air, and the figures beside it come from the same physics and chemistry, so what you build is what you see. On the two Project Orion engines each charge's blast is simulated too, from the charge to the pusher plate and round it; the magnetic pulse engines and the fission fragment rockets are still drawn from formulas.

## Operating Context

- Thirty example engines (Merlin 1D, RS-25, Raptor, F-1, RD-180, NERVA, a solid booster, an aerospike, eight electric thrusters from a resistojet to a VASIMR, two Project Orion nuclear pulse engines, and six magnetic pulse engines: Mini-Mag Orion, both stages of Daedalus, the Fusion Driven Rocket, NASA’s Z-pinch engine and VISTA, and two fission fragment rockets, NASA’s on dust and Livermore’s on fuel disks), each pinned by a regression test so it always behaves the same.
- An engine builder: energy source (combustion chamber, solid motor, nuclear reactor, nuclear salt water, nuclear pulse, magnetic pulse, and six electric kinds), exhaust type (bell, plain cone, dual bell, aerospike, no nozzle), fuel and oxidiser.
- A fire control, a throttle, and an altitude control from sea level to 1000 km with an automatic ascent and descent.
- Views inside the engine: flame, gas speed, gas temperature.
- On a Project Orion engine, a choice of Blast: Simulated or Drawn, with the push the simulated blast gave the plate shown beside the formula's thrust and efficiency.
- Limits that can be exceeded: wall stress, heat load and instability, with failures that explain themselves and a rebuild.
- A share link that carries the whole engine in the URL.
- Published as a static site on GitHub Pages.

## Capabilities and Constraints

- TypeScript, Vite, Vitest and WebGL2. No framework and no backend.
- The gas simulation needs WebGL2 and a reasonable graphics card; there is a fallback message without it.
- Every figure shown comes from the physics. Nothing is faked or rounded for show, and the difference between a simulated figure and a calculated one stays visible somewhere.
- Every control that exists today stays reachable. Controls may move or be tucked away, but nothing a user can do now is removed.
- Not established as binding by the owner: the exact current wording of labels and tips, and the current share-link behaviour. (Old share links are covered by tests in the code today.)
- Once planned, now built: an expansion-deflection nozzle, plume colour from exhaust make-up, electric thrusters, a nuclear pulse engine and its magnetic-nozzle version. What is left is listed in `docs/future-work.md`.

## Evidence on Hand

- The running simulation itself, and the example engines modelled on real ones.
- `docs/future-work.md`: the plain-English record of what was built, what was left and the known limits.
- A measuring tool in `src/dev/accuracy.ts` that compares simulated figures against calculated ones.
- No testimonials, users counts, press or logo exist. Do not invent any.

## Product Principles

1. Building is the point. The first minute should be easy, but the depth for someone who stays and tinkers is the product, not an advanced mode.
2. Honest numbers over impressive ones.
3. Show why, not only what: when an engine misbehaves or fails, say what happened and what to change.
4. Nothing is taken away. Simplifying means arranging and tucking, never removing.
5. Desktop is where it is designed; a phone must not be broken.
6. Every exhaust gets a simulated gas variant. From 8 December 2026, any engine added or reworked has its exhaust worked out by the gas solver as well as drawn from formulas, whether it is a steady plume or a blast, with the choice of Simulated or Drawn in the Display menu and the simulated figures shown beside the formula's. A drawn-only exhaust is not finished work. The engines still drawn only are owed one: the magnetic pulse engines, and the beam thrusters (ion, Hall, magnetoplasmadynamic, VASIMR and the fission fragment rockets). A beam of charged atoms is not a gas the present solver can follow, so theirs needs a simulation of its own kind, not the gas solver pointed at a beam.
