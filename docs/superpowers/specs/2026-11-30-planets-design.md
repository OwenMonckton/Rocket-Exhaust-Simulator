# Other worlds: Venus, Mars and Titan

Status: approved and built, 30 November 2026. Changed while building: Earth carries no world in the flight state; Venus's range is 120 km and Titan's 500 km; an engine that never started holds no "moment of failure". `docs/future-work.md`, "Other worlds", says what was built and where each profile came from. A builder's check found one wrong claim (that the outside-pressure rule could not bite on Earth); the design now says what happens there.

## What it is for

Every engine in the simulator fires in Earth's air. The owner wants to try the same engine on
other worlds, and chose the ones where the air makes a difference: **Venus, Earth, Mars and
Titan**. Bodies with no air to speak of were left out on purpose, because an engine behaves the
same in every vacuum. That rules out the gas giants (no surface to stand an engine on) and every
other moon: Titan is the only moon with a thick atmosphere.

A builder should be able to pick a world, see that it looks like that world, fire the engine they
already have, and find out what that air does to it:

- **Venus**, 92 bar at the surface: the air pushes back so hard that most engines cannot get their
  exhaust out at all, and those that can need tiny nozzles.
- **Mars**, 0.006 bar: nearly a vacuum from the ground up, so a sea-level nozzle is far too small.
- **Titan**, 1.5 bar of cold nitrogen that thins out very slowly: still thick at 100 km.

## Words used below

- **World**: one of the four bodies.
- **Surface**: altitude zero on a world. On Earth the page goes on calling it sea level.
- **Top of the air**: the altitude above which the page treats the outside pressure as nothing.
- **Formula**: `simulate` in `src/physics/engine.ts`, which works out every figure on the page.

## Goals

- A **World** picker in the console, beside the altitude it belongs with.
- Each world has its own outside pressure against altitude, from a published profile, and its own
  top of the air. The altitude slider, its marks, the picture's altitude scale and the Ascend and
  Descend sweeps all follow the world's range.
- Every figure responds: thrust, efficiency, the nozzle state, and the "surface / vacuum" pair,
  which is worked out at that world's surface.
- The picture looks like the world: its sky from the surface up to black, and its ground.
- The gas simulation's outside air is that world's: its pressure, and how dense it is for that
  pressure (its temperature and what it is made of).
- Things that depend on Earth's air happen only on Earth (see "What only Earth has").
- Share links carry the world, and every older link still opens, on Earth.

## Not in this piece

- Any world without a thick atmosphere, and the gas giants.
- Local gravity. Efficiency (Isp) is defined against Earth's gravity wherever the engine is, and
  "tonnes of push" stays in Earth tonnes.
- Weather, wind, clouds as objects, day and night.
- Exhaust reacting with the other worlds' air. An oxidiser-rich exhaust would burn in Titan's
  methane; that is left out and recorded.
- The outside air's heat on the engine. Venus's surface is at 460 °C; the heat limits are left as
  they are.
- The outside pressure helping the chamber wall hold. On Venus the wall only has to hold the
  difference between inside and outside, which would let an engine run at a higher pressure. Wall
  stress stays worked out from the chamber pressure alone, so that Earth's figures do not move,
  and the record says so.
- New example engines.

## What would make it a failure

- Any figure, picture or snapshot of an engine on Earth changing, with the one exception stated
  under "Outside pressure that stops the engine". Earth must otherwise come out exactly as it
  does today.
- An engine that appears to run normally on Venus with a chamber pressure below the outside
  pressure.
- A world whose pressure steps or jumps as the altitude slider moves, other than the single cut
  to nothing at the top of its air (which Earth already has at 86 km).
- A pressure profile that is made up. Each must come from a named source.

## Constraints

- `src/physics/presets.regression.test.ts` and `src/render/geometry.regression.test.ts` pin the
  seventeen examples on Earth. Neither snapshot is regenerated.
- Earth's pressure stays the existing function (`ambientPressure`, US Standard Atmosphere 1976),
  byte for byte in its results.
- `FlightState` gains the world. `SimResult` gains no required field.
- `sanitizeFlight` must still turn any flight state into a valid one: an unknown world is Earth,
  and an altitude above the world's range is brought down to it.
- Share links move to `v7` (v6 plus the world). v1 to v6 still open, on Earth.
- The gas simulation's shaders are not changed. They already take the outside air's pressure and
  density as inputs; only what is fed to them changes.

## Approaches

Three were considered.

1. **The world is part of where the engine is, beside altitude (chosen by the owner).** One record
   per world; everything that assumed Earth asks the world. The engine is untouched, so the same
   build can be tried on each. Costs: about a dozen places assume Earth today.
2. **The world as one of the engine's parts.** One more picker in the Build column, but an engine
   is not made of a planet, and loading an example would take you back to Earth.
3. **An outside-pressure slider and no worlds.** Tiny to build; loses the sky, the names and the
   point.

## The worlds

Each world is one record. Surface figures below are the well-known ones; the builder checks each
profile against a source before it is pinned, and where a source disagrees, the source wins and
the record names it.

| | Venus | Earth | Mars | Titan |
|---|---|---|---|---|
| Surface pressure | 92 bar | 1.013 bar | 6.1 mbar | 1.47 bar |
| Surface temperature | 737 K | 288 K | 210 K | 94 K |
| Air | Carbon dioxide | Nitrogen and oxygen | Carbon dioxide | Nitrogen, a little methane |
| Oxygen to burn in | No | Yes | No | No |
| Altitude range | 0 to 150 km | 0 to 100 km | 0 to 100 km | 0 to 600 km |
| Surface name | Surface | Sea level | Surface | Surface |
| Sky at the surface | Dull yellow-orange haze | Blue | Butterscotch, paler near the horizon | Dim orange-brown haze |
| Ground | Dark basalt grey-brown | As now | Rust | Dark orange-brown |

### Pressure against altitude

- **Earth** is the existing function, unchanged.
- **Venus, Mars and Titan** are each a short table of altitude, pressure and temperature from a
  published profile (for instance the Venus International Reference Atmosphere, a Mars reference
  atmosphere from lander and orbiter data, and Titan from the Huygens probe's descent). Between
  rows the pressure is interpolated smoothly (on its logarithm), so it never steps.
- Above the last row, at the top of the world's air, the pressure is nothing. The table runs far
  enough up that the last pressure before the cut is under 1 Pa, as Earth's is.
- The altitude ranges in the table above are proposals: each is set so the top of the air falls
  inside it with room to spare, and is adjusted to what the source's profile shows.

### What the air does to an engine

Everything the formula already does with outside pressure carries over unchanged: thrust lost to
the air pushing back, a nozzle too big or too small for the altitude, a jet torn off the wall, an
aerospike or expansion-deflection nozzle adjusting itself. Two things are new.

- **The "surface" figure.** The efficiency pair now reads "Surface / vacuum" off Earth and is
  worked out at that world's surface pressure. On Earth it reads "Sea level / vacuum" as now.
- **Outside pressure that stops the engine.** A nozzle only works if the chamber pressure is
  comfortably above the outside pressure: enough for the gas to reach the speed of sound at the
  throat (about 1.8 times, depending on the gas). Below that the formula's assumptions do not
  hold, and the engine will not start. It says why ("The air outside is pressing back as hard as
  the chamber pushes") and what to do (raise the chamber pressure or climb). This is a refusal to
  start, like too little power for an arcjet, not a destroyed engine. A running engine throttled
  or brought down to where the air stops it shuts down the same harmless way, as a beam thruster
  does when brought down into air.
- **The same rule holds on Earth.** It is physics, not a property of Venus. It reaches a few
  engines a builder can make today: a small electric engine set below about 2 bar, or any engine
  at the lowest chamber pressure throttled right down, at sea level. Those show figures now that
  no real engine could give; they will refuse to start instead. None of the seventeen examples is
  affected (the lowest runs at 4 bar), so nothing pinned moves.
- A beam thruster's rule is unchanged (it needs under 1 Pa outside), so on each world it lights
  only near the top of the air, and picking one still takes the altitude to the top of the range.

### What only Earth has

- **Fuel-rich exhaust flaring where it meets the air.** It needs oxygen. Off Earth the afterglow
  is switched off, in the drawn plume and wherever else it is applied.
- **The Standard Atmosphere, sea level, and the log's "Passing 10 km. The air is thinning."**
  Other worlds get lines that are true of them (see "The page").

## The picture

- **Sky.** Each world has a surface sky colour (top and horizon) that fades to black with
  altitude, and stars that come out, as Earth's do now. The height over which it fades follows the
  world's air: Titan's haze lasts far higher than Mars's thin dust.
- **Ground.** The strip of ground under the stand takes the world's colour. The stand itself is
  the same steel everywhere.
- **The gas simulation's air.** Its density for a given pressure comes from the world's air (what
  it is made of and how warm it is at that altitude), where today it is always Earth's at one
  temperature. Venus's surface air is about fifty times as dense as Earth's; a plume there should
  be visibly crushed and stubby.
- **The plume's look in thick air.** The drawn plume's roughness, soot, smoke, shock diamonds and
  afterglow grow with outside pressure. They are held at what they are at Earth's sea level where
  the air is thicker (Venus, and Titan's surface), so Venus is not drawn six times as sooty: the
  crushing shows in the plume's size and in the figures.
- **Sound.** The rumble already carries less in thinner air; it follows the world's pressure, held
  to what it is at Earth's sea level where the air is thicker.

## The page

- **World picker.** In the console with altitude, since it says where the engine is. A menu of the
  four, Earth first, with a tip saying what each world's air is like in a sentence. Changing world
  keeps the engine and the throttle, shuts down a running engine first (as changing engine does),
  and puts the altitude at the surface, or at the top of the range for a beam thruster.
- **Altitude.** The slider's range, its marks and the picture's scale follow the world. Marks are
  the surface, one or two round heights that suit the range, and "Vacuum" at the top of the air.
- **Sweeps.** Ascend and Descend cover the world's whole range in the same time as now.
- **Test log.** "World: Venus. 92 bar at the surface." when the world changes. The mid-climb line
  ("Passing 10 km. The air is thinning.") is written at a height that suits each world; "Vacuum."
  at the top of its air.
- **Header and share.** Nothing new in the header. A shared link opens on the world it was made on.
- **Tips and copy.** Text that says "sea level" where it means "the surface of wherever you are"
  is reworded or made to follow the world. Every new control and message has a plain-language tip.

## Left to the builder

- Names of fields, functions and the new failure.
- The exact rows of each profile, within the rule that they come from a named source and are
  recorded.
- The exact sky and ground colours, within the descriptions above and DESIGN.md's rules (the
  picture is the one place colour is not limited to the console's palette).
- Where exactly the World picker sits in the console at each screen size, so long as it is beside
  altitude and the console still fits on a phone.
- How the sky's fade height is derived from the profile.

## Record

When built, `docs/future-work.md` gets a section "Other worlds" saying what was built, each
profile's source and rows, what an example engine does on each world, and what was left out.
