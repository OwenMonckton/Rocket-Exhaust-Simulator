# Simulated exhausts for the last eight engines

23 December 2026. For Owen's approval before anything is built.

## What is asked

Eight example engines, on five energy sources, still only have a drawn exhaust: the ion thrusters (NSTAR, NEXT), the Hall thrusters (SPT-100, XR-5), the MPD thruster (Princeton benchmark), VASIMR (VX-200) and the two fission fragment rockets. Owen asked for all of them to be simulated. The aim is the same as for every other engine: an exhaust that behaves like the real thing when the sliders move, with honest numbers beside the formula's.

## Why these were left out

The app's gas solver follows a gas: atoms that bump into each other, so that pressure pushes them sideways. Three of these five exhausts are not that. An ion thruster's, a Hall thruster's and a fission fragment rocket's atoms are so thinly spread that they never meet. Each flies in a straight line from where it was thrown. Run through the gas solver they would spread from a pressure they do not have, and the picture would be wrong.

The other two, the MPD thruster and VASIMR, throw out a plasma that is thick and hot enough close to the thruster to be treated as a gas, with care.

## Approaches considered

1. **The gas solver for all five.** Least work. Wrong for three of them, as above. Not taken.
2. **A full simulation of plasma and fields for all five.** This is what failed for the magnetic pulse engines over three days. A Hall thruster is worse still: how its electrons cross the magnetic field is not something anyone computes from first principles; real codes put in a measured fudge. Not taken.
3. **Two tools, each matched to what the exhaust is.** Recommended.
   - **The gas solver the app already has** for the MPD thruster and VASIMR.
   - **Particles** for the ion thruster, the Hall thruster and the fission fragment rocket: follow a few thousand sample atoms through the forces that set their paths inside the thruster, and in straight lines after.

## The stages

Each stage is proved first with tools and tests and no picture, measured, and reported at a gate. Its picture comes after its gate. Each can fail its gate and stay drawn without stopping the others. Everything new sits behind the Display menu's Simulated and Drawn, and Drawn stays as it is. Rules are written as plain functions with tests seen to fail first. No constant is tuned to pass a gate.

### Stage 1: the MPD thruster and VASIMR, on the gas solver

About a day. The plume solver needs to know the state the gas leaves the thruster in: how fast, and how hot. The formula already gives the speed. The heat comes from the formula's own books: the power that reaches the gas, less what becomes thrust, less what it cost to strip the atoms. Hot, slow plasma spreads wide; fast, cool plasma stays narrow. So the plume's width would follow the power, voltage and propellant sliders through real sums.

- **Measured:** the plume's spread and the solver's thrust for both stock engines and the ends of the power, voltage and propellant sliders; bad cells; cost beside an ordinary plume.
- **Compared with:** a published measurement of each thruster's plume, if one can be found and read. If none can, the record says so.
- **Gate:** no bad cells; the solver's thrust within 10% of the formula's on both stock engines; cost no more than an ordinary plume's.
- **Said on screen:** that the plasma is shown as a hot gas. VASIMR's magnetic nozzle is not simulated: the gas starts where the nozzle lets it go.

### Stage 2: the fission fragment rockets, as particles

The cleanest of the particle three. Fragments start in every direction at the speed fission gives them, and the engine's magnet bends them toward the back. The app already has the sums for a coil's field (`src/physics/loopField.ts`). Follow sample fragments through that field and count how many get out the back.

- **Compared with:** the study's own figure that 11.1% of the fragments' energy escapes, which the formula uses today.
- **Gate:** every fragment accounted for (out the back, into a wall, or still circling at the time limit); energy kept to within 1% along each path; the count repeatable. The share that escapes is recorded beside 11.1%, not forced to match it.
- **Assumed:** the magnet's layout. The picture's proportions are a drawing's; the study's own field strengths are used where it gives them.

### Stage 3: the ion thrusters, as particles

An ion thruster's beam is thousands of pencil beams, one from each pair of holes in its two grids. How tightly each pencil is focused depends on the voltage and on how much current is asked through the hole. That is a classical calculation: the electric field between the grids, with the ions' own charge counted, and ions followed through it. Too little current and the pencil over-focuses and spreads; too much and it strikes the second grid, which is the "grid overload" the app already has as a limit.

- **Measured:** each pencil's spread across the voltage and power sliders; the current at which ions begin to strike the grid, beside the app's own limit.
- **Compared with:** NSTAR's published beam spread.
- **Gate:** the field solve settles every time; the spread has its least where the textbook says it should, and rises either side; ions first strike the grid within a factor of two of the app's limit.
- **Risk:** this is a field solve, small and steady, nothing like the magnetic pulse work, but it is the one new solver in the plan.

### Stage 4: the Hall thrusters, as particles

The weakest of the five, and said so now. Ions are made along the channel and fall through the voltage; where along it they are made sets their speed and their angle. The shape of that voltage drop has to be put in by hand, from published measurements of real thrusters. So this is a model with assumed parts, not a simulation from first principles.

- **Compared with:** the SPT-100's published plume spread and its spread of ion energies.
- **Gate:** both within 25% of the published figures on the stock SPT-100 with nothing fitted to it; if not, the Hall thrusters stay drawn and the record says why.

## What the pictures would look like

- Stage 1: a plume like the other engines', wide and soft, in the propellant's colour.
- Stages 2 to 4: streams of moving specks, each one a sample atom on its real path. That is what these exhausts are. For the ion thruster, a close-up of one pair of grid holes could show the focusing change as the sliders move; that is a choice for its picture stage.

## What is left to the builder

Where the code goes, the names, the exact tests, the wording of captions and tooltips, the particles' drawing. Each picture stage gets a short plan added to this document before it is built, as the wall's did.

## What it costs

Stage 1 is small. Stages 2 to 4 are a new kind of thing for the app and are each a few days. The whole is the largest piece of work since the Orion blast. It can stop after any stage with the app in a finished state.

## Stage 1, as measured (23 December 2026)

The proving step is done and recorded in `docs/future-work.md` under the same date. Two things differ from the plan above.

- The plasma's heat is taken from measurements of real thrusters, not from the formula's books: the books give a plasma four times hotter than was measured.
- The gate passed as written (no bad cells, the push kept, the cost of an ordinary plume). Against published plume measurements the hot gas spreads too wide: about twice the measured width for the MPD thruster, and 4 to 10 degrees wider than the VX-200's measured cone at the setting it was measured near.

Whether stage 1 gets a picture on that footing is Owen's decision.

## Stage 1's picture: the plan (23 December 2026)

Owen chose to build the picture with the plumes too wide and labelled as such.

- **Where it shows.** The Display menu's Plume choice comes alive for the MPD thruster and VASIMR: Simulated (the default, as for other engines) or Drawn. Drawn is the picture there is today, untouched. The other two menus (the gas inside the engine, the flow overlay) stay off for these thrusters, with a note that they have no inside to look into.
- **What runs.** The app's plume layer, as for any engine, fed the exit state from `beamGas`. The thruster's body is drawn as now; the drawn beam is left out while the plume is simulated.
- **Where the gas starts.** The MPD thruster's jet leaves the middle of its face, 27% as wide as the thruster. VASIMR's gas starts one bore radius behind its face, as wide as the bore, and the stretch between is drawn as the magnetic nozzle opening out. That length is a drawing's, not a measurement.
- **Colour.** The propellant's own glow, as the drawn beam uses.
- **Said on screen.** A line under the picture: the plasma is shown as a hot gas and the real plume is narrower (about half as wide where the MPD thruster's was measured); for VASIMR, also that the magnetic nozzle is not simulated. The Plume menu's tooltip says the same at more length.
- **In air.** These thrusters do not run in air, so nothing is simulated there, as now.
- **Figures.** The Simulated readout stays as it is for a beam thruster: the plume starts from the formula's push, so the solver has no figure of its own to set beside it.
- **Checked in the running app:** both stock engines, Simulated and Drawn; the propellants; the ends of the power and voltage sliders; a failed thruster; switching to and from other engines; a phone's width.

## Stage 2, as measured (23 December 2026)

The gate passed: every fragment accounted for, speed and spin kept, the count repeatable and steady under a finer step. The full tables are in `docs/future-work.md`.

Two things were not as this design supposed.

- **The 11.1% is not a count of fragments.** It is the jet's share of the reactor's power, and most of what it leaves out is the dust's drag, which this stage does not model. So the count cannot be set beside 11.1% directly. From the study's own thrust and speed, about 68% of the fragments would have to leave (my sum). The magnets, laid out as the study describes them, pass about 3%; twelve layouts gave 1.2% to 6.6%.
- **The study's layout is not published, and its authors dropped it.** The magnets' details are in an appendix that is in neither public copy, so the layout here is assumed. The fuller copy's Part 2 says the drum shape could not both stay critical and let the fragments out, that the first fragment code had errors, and that corrected it gave about 0.1 N per thousand megawatts on uranium.

The fuel-disk engine was not measured: it has no published magnet to follow fragments through.

The picture is not started. What it should show, given this, is Owen's choice.

## Stage 2's picture: the plan (23 December 2026)

Owen saw stage 2's count and chose to build the picture on that footing.

- **Which engine.** The dust engine only. The fuel-disk engine has no published magnet to follow fragments through, so it stays drawn and its Plume choice stays off.
- **The Display menu.** The Plume choice comes alive for the dust engine: Simulated, the default, or Drawn. Drawn is the old picture, untouched. It needs no graphics-card solver, so it works in any browser.
- **The engine, Simulated.** Drawn cut away as the count has it: the moderator block, the dust in a flat drum across it, the 2 m bore, the coils where the sums put them, and the nozzle's coils opening out behind. The old drawing (dust in a bore along the axis) would not match the paths.
- **The fragments.** Specks, each on a path the sums followed, seen from the side. They are shown slowed (a couple of million times), each kind at its own speed. One that strikes a wall stops there. Paths are worked out a few each frame, so the picture never stalls.
- **The tally.** A running count under the picture of how many sample fragments have been followed and how many got out. It settles near 3 in 100.
- **Said on screen.** That these are real paths, slowed; and that the thrust shown is the study's first figure, which assumed far more get out. The menu's tooltip adds that the magnets' layout is assumed and that the study's authors later dropped this shape. The example's description gains a sentence saying the same.
- **Resizing.** The engine's sizes scale with the diameter slider and the field stays at about one tesla, so a bigger engine lets a larger share out. The thrust readout does not follow that: it stays the formula's.
- **Reduced motion.** If the device asks for it, the picture is the drawn one, as for the blasts.
- **Left alone.** The thrust, efficiency and heat gauge; the Simulated readout; the other two Display menus; every other engine.
- **To check in the running app:** the stock engine Simulated and Drawn; the ends of the diameter and power slider; a failed reactor and one in air; the fuel-disk engine and an ordinary engine before and after; a phone's width.

## Stage 2's picture, as built (23 December 2026)

Built as planned, with these differences and findings. The full account is in `docs/future-work.md`.

- 1,200 paths are shown, not a few hundred, and every one restarts at the same rate so the picture shows wall strikes and escapes in their true proportion.
- The picture is framed closer than a simulated plume's wide view (1.6 times; 1.25 times on a short picture such as a phone's), and a short picture says what it is in fewer words.
- The tally stops at 20,000 fragments: 3.3% out at the study's size, 1.9% at half the diameter, 4.7% at twice it.
- The fuel-disk engine's greyed Plume choice now gives its own reason.
- Not checked: reduced motion on a device set that way, a real phone, the frame rate on a slow machine.
