// What the plume solver is given for a plasma thruster's exhaust (an MPD thruster's or a
// VASIMR's), and the measures of a plume's shape that published measurements are stated in.
import { PLASMA_GAMMA, type BeamGas } from '../physics/beamGas';
import type { EngineConfig, RGB, SimResult } from '../physics/types';
import { beamAlpha, beamColour } from './beamView';
import type { SimInputs } from './fluidSim';
import { VACUUM_FLOOR, type PlumeParams } from './plumeParams';

/**
 * How much denser the thin gas left around the jet is than the jet's own gas would be at that
 * pressure: the most the plume solver allows any engine (plumeParams.ts), which every engine as
 * hot as a plasma reaches.
 */
const REST_DENSITY = 30;

/**
 * The plume solver's inputs for a plasma leaving a thruster, in units of the state it leaves in.
 * It leaves straight back and even across: there is no nozzle wall for it to follow. These
 * thrusters only run in a vacuum, so the gas around the jet is the thinnest the solver can hold.
 */
export function beamGasSimInputs(gas: BeamGas, fire: number): SimInputs {
  const g = PLASMA_GAMMA;
  return {
    gamma: g,
    uExit: gas.mach * Math.sqrt(g),
    pAmb: VACUUM_FLOOR,
    rhoAmb: VACUUM_FLOOR * REST_DENSITY,
    fire: Math.min(1, Math.max(0, fire)),
    t0: 1 + ((g - 1) / 2) * gas.mach * gas.mach,
    divergence: 0,
    profile: 0,
    wallCurve: 0,
  };
}

/**
 * The width of a jet's profile as Cory measured the Princeton MPD thruster's: the profile across
 * the jet is treated as a bell curve over distance from the centreline, and this is that curve's
 * standard deviation. `values` are the profile at the middle of each cell out from the
 * centreline, `dr` the cell's size.
 */
export function profileSigma(values: ArrayLike<number>, dr: number): number {
  let sum = 0;
  let squares = 0;
  for (let j = 0; j < values.length; j++) {
    const v = Math.max(0, values[j]);
    const r = (j + 0.5) * dr;
    sum += v;
    squares += v * r * r;
  }
  return sum > 0 ? Math.sqrt(squares / sum) : 0;
}

/**
 * The same width read from the middle of the jet alone: the distance from the centreline at which
 * the profile has fallen to 61% of its middle value, which is one standard deviation of a bell
 * curve. A faint wide skirt, which `profileSigma` counts, does not move it.
 */
export function profileCoreSigma(values: ArrayLike<number>, dr: number): number {
  const middle = Math.max(0, values[0] ?? 0);
  if (!(middle > 0)) return 0;
  const level = middle * Math.exp(-0.5);
  for (let j = 1; j < values.length; j++) {
    if (values[j] <= level) {
      const before = values[j - 1];
      return (j - 0.5 + (before - level) / (before - values[j])) * dr;
    }
  }
  return values.length * dr;
}

/**
 * The same width by Cory's own rule for a bell curve: the whole push is 2 pi sigma squared times
 * the profile's middle value. A profile fuller or thinner than a bell curve gives another figure
 * than the other two measures do.
 */
export function profileThrustSigma(values: ArrayLike<number>, dr: number): number {
  const middle = Math.max(0, values[0] ?? 0);
  if (!(middle > 0)) return 0;
  let whole = 0;
  for (let j = 0; j < values.length; j++) whole += Math.max(0, values[j]) * 2 * Math.PI * (j + 0.5) * dr * dr;
  return Math.sqrt(whole / (2 * Math.PI * middle));
}

/**
 * The radius of the circle that holds `share` of a profile summed over the whole plane (each cell
 * counting for the ring it stands for), as the VX-200's plume was measured: the circle holding
 * 90% of the force.
 */
export function radiusHolding(values: ArrayLike<number>, dr: number, share: number): number {
  let total = 0;
  for (let j = 0; j < values.length; j++) total += Math.max(0, values[j]) * (j + 0.5);
  if (!(total > 0)) return 0;
  let within = 0;
  for (let j = 0; j < values.length; j++) {
    const ring = Math.max(0, values[j]) * (j + 0.5);
    if (within + ring >= share * total) {
      // Part-way across this cell's ring, by area.
      const inner = j * dr;
      const outer = (j + 1) * dr;
      const part = (share * total - within) / ring;
      return Math.sqrt(inner * inner + part * (outer * outer - inner * inner));
    }
    within += ring;
  }
  return values.length * dr;
}

/** The angle from straight back, in degrees, of the line through two such circles along the jet. */
export function coneHalfAngleDeg(near: { x: number; r: number }, far: { x: number; r: number }): number {
  return (Math.atan2(far.r - near.r, far.x - near.x) * 180) / Math.PI;
}

/** How far the plasma's glow is drawn, in jet radii, before it has faded from sight. */
const PLASMA_LENGTH = 22;

/**
 * What a simulated plasma plume looks like: the sky it is given, and over it a steady jet in a
 * vacuum glowing in the propellant's own colour, whiter down the middle. As bright as the drawn
 * beam is for the same power. Nothing of a flame in air: no soot, smoke, flare or shock diamonds.
 */
export function plasmaPlumeParams(sky: PlumeParams, cfg: EngineConfig, result: SimResult, gas: BeamGas, fire: number): PlumeParams {
  const colour = beamColour(cfg);
  const towards = (to: number, share: number): RGB => [colour[0] + (to - colour[0]) * share, colour[1] + (to - colour[1]) * share, colour[2] + (to - colour[2]) * share];
  return {
    ...sky,
    pressureRatio: 400,
    settleRadius: 4.5,
    bloom: 1,
    mach: gas.mach,
    exitRadiusM: gas.radiusM,
    intensity: beamAlpha(result, cfg, fire),
    length: PLASMA_LENGTH,
    diamondStrength: 0,
    turbulence: 0.15,
    core: towards(1, 0.55),
    mid: colour,
    edge: towards(0, 0.35),
    opacity: 0.8,
    soot: 0,
    smoke: 0,
    afterburn: 0,
    particles: 0,
    plasma: true,
    separated: false,
  };
}
