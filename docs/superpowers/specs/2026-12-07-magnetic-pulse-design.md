# Magnetic pulse engine: Mini-Mag Orion and Daedalus

Design, 7 December 2026. Follows `2026-12-03-orion-pulse-design.md`, which this builds beside.

## What Owen asked for, and why

"Can you add the magnetic nozzle version?" of the nuclear pulse engine. Asked which real design,
he chose both: **Mini-Mag Orion** (Andrews Space, 2003) and **Daedalus** (British Interplanetary
Society, 1978). Asked how, he chose **a new energy source with its own model and sliders**, the
two examples being settings of it. The audience is tinkerers and builders: it should be fun to
re-tune, and every number should be either sourced or plainly labelled as an assumption.

## Goals

- A new energy source, **Magnetic pulse**, in the Nuclear group, with two examples.
- Sliders that change the figures in ways a person can reason about.
- A picture of a pellet going off in a magnetic nozzle and its plasma being turned into a jet.
- The same honesty as the Orion engine: sourced table, labelled assumptions, a dated record.

## Not goals

- No plasma or field simulation. Formulas for the figures, a drawing for the picture.
- No second-stage Daedalus example (it is named in the blurb). No staging.
- No radiation, neutron dose or shielding.
- Nothing about how the pellets are made, fed or aimed.

## Anti-goals

- A figure that looks measured but is an assumption. Each assumption is named in the code, in
  the gauge's tooltip where it sets a limit, and in `docs/future-work.md`.
- Any change to what an existing engine does or to how an older share link opens.

## Approaches considered

1. **A new energy source with its own model** (chosen). Clean separation from the plate engine,
   whose charges are a million times heavier and whose gauges are about steel. Most work. Each
   pellet type has one fitted number, set by its one example.
2. A plate / magnetic nozzle choice on the existing Nuclear pulse engine. Rejected: nearly every
   control and gauge would swap, tangling `pulse.ts`.
3. Two fixed examples. Rejected: nothing to tinker with.

## Sources

**Mini-Mag Orion**, read from the paper: Ewig & Andrews, "Mini-MagOrion: A Pulsed Nuclear Rocket
for Crewed Solar System Exploration", AIAA 2003-4525, Table 1 (the stated 245Cm baseline):
thrust 1,100 kN, Isp 10,000 s, 1 pulse a second, 280 GJ a pulse, jet power 54,000 MW, pinch
energy 72 MJ a pulse (from the paper's nozzle design point, p. 8), nozzle of 5 coils over 11 m at
10 MA each. Not stated: mass thrown per pulse, nozzle diameter, field strength, any limit.

**Daedalus first stage**, all second-hand (the 1978 report could not be opened): Atomic Rockets
and Wikipedia for thrust 7,540 kN, exhaust speed 10,600 km/s, 250 pulses a second, burn-up 0.175;
a 2023 thesis snippet for pellet mass 2.84 g and beam energy 2.7 GJ a pulse (second stage 0.288 g
and 0.4 GJ); a Project Icarus talk for a "50 m" chamber, read here as its radius; chamber of
molybdenum at 1,500 to 1,600 K.

## The model (`src/physics/magPulse.ts`)

Each pulse releases energy `E` and throws mass `m`. A share `k` of `E`, fixed by the pellet type,
ends up as the jet's energy:

- kick of one pulse = sqrt(2 × k × E × m)
- thrust = kick × pulses a second × throttle; Isp = kick / (m × g0); flow = m × rate × throttle

`k` is the one fitted number per pellet:

- **fission pellet: 0.193**, the paper's own jet power over its yield (54 / 280).
- **fusion pellet: 0.913**, Daedalus's jet energy (159.8 GJ a pulse, from thrust and exhaust
  speed) over 175 GJ a pulse.

Two cross-checks that are not fits, to record: 175 GJ is burn-up 0.175 × 2.84 g × 3.53e14 J/kg for
deuterium and helium-3; and 42.8 g of curium at the paper's 10% burn-up, at 200 MeV a fission, gives about 340 GJ, the
paper's other design point.

Mass per pulse for Mini-Mag Orion is **back-calculated** (11.2 kg, from thrust, Isp and 1 Hz), so
its thrust and Isp both match by construction. Daedalus matches by its fitted `k`. **Neither
example is an independent check of the model**, and the record says so.

It runs only in a vacuum: in air the failure is the existing `noVacuum`, as for a beam thruster,
and picking the engine takes the altitude to the top.

### Three gauges, three new failures

| Gauge (slot) | What it is | Formula | Failure |
|---|---|---|---|
| Field (`structural`) | the jet's energy against what the field can turn | k·E / (X × field energy), field energy = μ0·π·I²·R / 12 for coil current I (amp-turns) and nozzle radius R | `fieldBroken` |
| Nozzle heating (`heating`) | heat soaked up by the nozzle against what it can glow away | h·E·rate / (2 × 0.8σ × 1600⁴ × 2πR²) | `nozzleMelted` |
| Igniter power (`instability`) | energy to light each pellet against what the engine can pick back up from its own jet | igniter energy / (0.05 × k·E) | `igniterStarved` |

Assumptions, each a named constant:

- `X = 21.9`: set so Mini-Mag Orion runs at 60% of the field's limit. No source gives a limit.
- `h = 1.65e-4`: the share of a pulse's energy the nozzle soaks up, set so Daedalus's chamber sits
  at 1,500 K against a 1,600 K limit (77%). Used for both pellets; Mini-Mag Orion then reads 49%.
- Pickup share 0.05: the engine can recycle at most a twentieth of its jet's energy.
- Igniter energy: 72 MJ for a fission pellet whatever its size; 2.7 GJ × (m / 2.84 g)^0.83 for a
  fusion pellet (through Daedalus's two stages).
- Mini-Mag Orion's nozzle is 10 m across; Daedalus's is 100 m; Daedalus's coils carry 27 MA,
  which puts its field gauge at 61%.

Failure order: `noVacuum`, `fieldBroken`, `igniterStarved`, `nozzleMelted`. All three new ones
destroy the engine except `igniterStarved`, which just stops it (it is added to the harmless set).

## Config and share links

- `EnergyId` gains `'magpulse'`; `PropellantId` gains `'pellet-fission'` and `'pellet-fusion'`.
- It reuses `pulseYieldKt` (shown in GJ), `pulseMassKg`, `pulseRate` and `exitDia` (nozzle
  diameter), each with its own range through `rangesFor`:
  energy 0.001 to 1 kt (4.2 to 4,184 GJ), mass 0.0001 to 50 kg, rate 0.1 to 500 a second,
  diameter 2 to 200 m.
- One new field, `coilCurrentMA` (1 to 500, default 50). Share links go to **v10** with one number
  appended; v9 and older open as now.
- `isMagPulse(energy)`; `isBodiless` includes it; `isPulse` stays the plate engine alone.
  Switching to it starts from the Mini-Mag Orion starter; switching away starts from the blank
  engine, as the plate engine and beam thrusters do.

## Controls, readings and words

- Parts: Energy source "Magnetic pulse"; Propellant "Fission pellet (curium)" or "Fusion pellet
  (deuterium and helium-3)". Exhaust and everything chambered is hidden.
- Sliders under "Pellet and nozzle": Energy per pulse ("280 GJ"), Mass per pulse ("11.2 kg",
  grams below a kilogram), Pulses a second, Nozzle diameter, Coil current ("50 MA").
- Gauges and failure notices as the table above, each tooltip saying which part is an assumption.
- Engineer's numbers: "Each pulse" (kick), "Jet speed / share of energy in the jet", "Igniter"
  (energy per pulse and average power). The nozzle, pressure and simulated-gas rows are hidden.
- Throttle spaces the pulses out.

## The picture (`src/render/magPulseView.ts`)

Ship's end at the left with the pellet feed on the axis; the nozzle drawn as coil hoops in
section with faint field lines; a pellet travels to the focus, flashes, its plasma swells until
the field stops it, the field lines bulge, and the plasma streams away aft as a jet (pale
blue-white). The blast is slowed, and above two pulses a second the picture shows one pulse at a
time and says so: a caption gives both ("Blast slowed N times", "one pulse in N shown"). With
reduced motion asked for it holds one still moment. No sound: it only runs in a vacuum. The
thrust trace is flat. The view fits ship and nozzle; pure functions carry the timing and shapes so
tests can run without a canvas.

## Examples

- `mini-mag-orion`: fission pellet, 280 GJ, 11.2 kg, 1 a second, 10 m, 50 MA. Published 1,100 kN,
  10,000 s.
- `daedalus`: fusion pellet, 175 GJ, 2.84 g, 250 a second, 100 m, 27 MA. Published 7,540 kN,
  1,080,000 s. Blurb names the second stage and says the figures are second-hand.

Both go at the end of the Nuclear group, after the two Orions. 24 examples in all.

## Testing

TDD throughout. Physics pinned to the table above; every slider to its ends on every world gives
finite, non-negative figures; v1 to v9 links decode unchanged; non-magpulse results and snapshots
unchanged apart from two added entries; switching to and from the engine leaves valid parts;
picture functions never give a negative radius. App check at 1440×900, 1280×720 and 375×812.
A fresh reviewer goes over the whole change at the end.

## Settled after the builder's check (my calls unless marked)

Figures, corrected:

- With k = 0.913 the Daedalus example gives 7,530 kN and 1,082,000 s, within 0.2% of the
  published 7,540 kN and 1,080,000 s: the published figures are rounded and do not agree with
  each other more closely than that. Tests pin the model's figures and allow the 0.2%.
- Daedalus's field gauge at 27 MA reads 61%, not 60%. The 27 MA is a fit with no source.
- Igniter gauge reads 2.7% for Mini-Mag Orion and 34% for Daedalus.
- The curium cross-check takes 200 MeV a fission (7.9e13 J/kg): 4.28 g burnt gives 337 GJ.

Model:

- Coil current is the total amp-turns of all the coils, treated as one loop at the nozzle's
  radius. Five coils at 10 MA is 50 MA. This is a simplification; `X` soaks it up.
- Mass per pulse is everything thrown: the pellet and the propellant packed round it. Mini-Mag
  Orion's 11.2 kg is mostly propellant (its curium is tens of grams); the tooltip says so.
- Heating takes the nozzle as a half sphere of the nozzle's radius glowing from both faces, with
  the 1,600 K limit for both pellets. Only this gauge moves with the throttle; the field and
  igniter gauges are per pulse. The throttle's range stays as it is (40% to 100%).
- In air it behaves as a beam thruster does: the same pressure threshold, thrust and Isp zero,
  `noVacuum`, sea-level Isp zero, the picture drawn unlit. Picking it or its examples takes the
  altitude to the world's top, as picking a beam thruster does, on every world.
- The first failure in the order is the one reported. `igniterStarved` gives no thrust and no
  damage; it cannot hide `fieldBroken`, which comes first, and an engine that cannot light does
  not heat, so `nozzleMelted` behind it is right.
- Results go in a new `SimResult.magPulse` (kick, jet speed, jet share, igniter energy and
  average power, period, field energy); `SimResult.pulse` stays the plate engine's.

Config, links, controls:

- The global `RANGES` are not touched. `rangesFor('magpulse')` gets its own entries for
  `pulseYieldKt`, `pulseMassKg`, `pulseRate`, `exitDia` and `coilCurrentMA`, and `sanitize` clamps
  the three pulse fields through `rangesFor(energy)` instead of `RANGES` (the same thing for every
  existing engine, so no existing result or snapshot moves). The plate engine's sliders keep
  their own rounding.
- v10 is v9 with `coilCurrentMA` added just before the world name (33 entries). v1 to v9 open
  with 50 MA. The plate engine's standoff, plate thickness and absorber travel are carried and
  ignored, as other engines carry them now.
- The starter sets propellant, the four reused fields and `coilCurrentMA` to Mini-Mag Orion's;
  everything else as the plate engine's starter leaves it.
- The five sliders are logarithmic (their ranges span up to six decades), values kept to three
  significant figures so 2.84 g and 11.2 kg land exactly. Mass shows grams below 1 kg.
- New failures join the `Failure` union, with notices and log lines in `copy.ts` beside the plate
  engine's; `gaugesFor('magpulse')` names the three gauges, as `gaugesFor('pulse')` does. Nothing
  existing is relabelled. The pellets get the same propellant fields the plate engine's charge has.
- "Blast slowed N times" compares the shown cycle with the real time the plasma takes to cross
  the nozzle's radius at the jet's speed.

## Left to the builder

File layout inside the two new files, the exact drawing, tooltip wording, and whether shared
pulse-picture helpers are imported from `pulseView.ts` or lifted into a small shared file.
