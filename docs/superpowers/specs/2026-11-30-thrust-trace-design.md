# Thrust trace

Status: approved and built, 30 November 2026. A small change; this is the short form.

## What it is for

A run leaves words in the test log but no picture of how thrust went. A trace shows it: the
run-up at ignition, the climb in thrust as the air thins on an ascent, a throttle change, the
drop to nothing at a failure. Kept from one run to the next, it lets a builder see at a glance
whether the engine they just changed did better than it did before.

## What it is

- **A strip chart at the head of the test log**, about 56px tall and the log's full width: thrust
  up the side, time since ignition along the foot. The log is the record of the run, and the
  trace is the same record drawn.
- **It draws only while the engine is lit**, from the figure the readings column shows (thrust
  run up with the engine as it lights). It starts afresh at each ignition.
- **The last run stays as a fainter line behind the new one**, drawn to the same scale, so two
  runs can be compared. Picking a different engine, or changing world, keeps it: that is the
  comparison a builder wants. It is forgotten when the page is reloaded.
- **Scale.** The side runs from zero to the larger of the two runs' highest thrust, with that
  figure written at the top in the unit the thrust reading uses. The foot runs to the longer run's
  length, and no less than 30 seconds, so a short burn does not fill the strip with one steep line.
- **A failure ends the line with a mark**, in the red the log uses for it.
- **Colour.** The current run in off-white, the last run in the dim grey, on the log's dark
  ground: no new colour, and neither red, yellow nor green, which have their own jobs.
- **Words for it.** A line under the strip says what is drawn: "This run" and, where there is one,
  "Last run: Merlin 1D on Earth". A screen reader is given the same in words, with each run's
  highest thrust; the chart itself is hidden from it.

## Approaches

1. **At the head of the test log (chosen).** No new region; the log already has room of its own
   (about six lines), and the strip takes two of them.
2. **Along the foot of the picture.** More width, but it would sit over the ground, the scale bar
   and the plume, and the picture already carries the clock, the altitude scale and the callouts.
3. **In the readings column under the thrust figure.** Closest to the number it draws, but that
   column is the fullest on the page and scrolls first.

Thrust against altitude was considered in place of time: it is the curve nozzles are about, but
it draws nothing unless the altitude is moving, and most runs start with none.

## Constraints

- Figures come from the physics, as shown in the readings column; nothing is smoothed or invented.
- The test log keeps at least five lines of text below the strip at 1440 by 900.
- On a phone the strip is the same, at the head of the log.
- No change to the simulation or to any figure.

## Left to the builder

- How often a point is taken (a few a second is enough) and how many are kept.
- The exact heights and paddings, within DESIGN.md.
