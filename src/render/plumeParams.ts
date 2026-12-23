import { burnInAir } from '../physics/airBurn';
import { worldOf } from '../physics/worlds';
import { SEA_LEVEL_PRESSURE } from '../physics/atmosphere';
import { areaRatio, machFromAreaRatio, machFromPressureRatio, pressureRatio } from '../physics/nozzle';
import { ENERGY_SOURCES } from '../physics/parts';
import { edCapRadii, edCapTilt, jetLeftWall, lipSlope, ringWallRadius } from '../physics/exhausts';
import { resolveGas } from '../physics/gasSource';
import type { EngineConfig, FlightState, RGB, SimResult } from '../physics/types';
import { SIM_NX, SIM_NY, SPIKE_SAMPLES, type SimInputs, type SimWall } from './fluidSim';
import { engineProfile, spikeJetRadius, spikeSurfaceRadius, type EngineProfile, type SpikeGeometry } from './geometry';

export interface PlumeParams {
  /** Exit pressure over ambient pressure, capped to 0.05–400 */
  pressureRatio: number;
  /** Radius the jet settles to, in exit radii: below 1 pinched, above 1 flared */
  settleRadius: number;
  /** 0 at sea level, 1 for the wide soft fan seen in vacuum */
  bloom: number;
  mach: number;
  /** Radius of the jet where it leaves the engine, m */
  exitRadiusM: number;
  /** 0–1 overall brightness */
  intensity: number;
  /** Visible plume length, in exit radii */
  length: number;
  /** Shock diamond spacing, in exit radii */
  diamondSpacing: number;
  /** 0–1 */
  diamondStrength: number;
  /** Where in each shock cell the bright diamond sits: 0.5 pinched plume, 1 flared plume */
  diamondPhase: number;
  turbulence: number;
  core: RGB;
  mid: RGB;
  edge: RGB;
  opacity: number;
  soot: number;
  smoke: number;
  /** Glow where fuel-rich exhaust burns in the surrounding air (simulated plume only) */
  afterburn: number;
  afterburnColor: RGB;
  /** Glowing particles in the exhaust, which stay bright where plain gas would cool and fade (simulated plume only) */
  particles: number;
  /** Set for a plasma thruster's plume, which glows by how dense it is, not how hot (simulated plume only) */
  plasma?: boolean;
  separated: boolean;
  skyTop: RGB;
  skyBottom: RGB;
  stars: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix3 = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

const OX_RICH_TINT: RGB = [0.86, 0.92, 1.0];

/**
 * The solver cannot reach a true vacuum: the surroundings never get thinner than this fraction of
 * the exhaust's exit pressure. The lower it is, the further each plume can fan out before the
 * leftover gas hems it in, and the more the engines differ from one another in vacuum.
 */
export const VACUUM_FLOOR = 1 / 20000;

/** The outside air as the gas simulation needs it: its gas constant, J/(kg K), and its temperature, K. */
export interface OutsideAir {
  R: number;
  T: number;
}

/**
 * Earth's air: one representative temperature, since the solver only needs air to be cold and
 * dense next to exhaust. (WORLDS.earth carries the same two figures.)
 */
const EARTH_AIR: OutsideAir = { R: 287.05, T: 250 };

/** The air of the world a flight state is on, at its altitude. */
export function airFor(flight: FlightState): OutsideAir {
  const world = worldOf(flight);
  return { R: world.airR, T: world.temperature(flight.altitudeKm * 1000) };
}

/** The gas as it leaves a fixed nozzle that has a deployable extension, whatever the extension is doing. */
export interface FixedExitFlow {
  radiusM: number;
  mach: number;
  /** Pa */
  pressure: number;
  /** True when the jet tore off the wall before reaching the end of the fixed nozzle */
  separated: boolean;
}

/**
 * Null for an ordinary one-piece nozzle. With `wholeNozzle`, the gas as it would leave if it
 * filled the nozzle, whether or not the jet has really torn off the wall: for when the gas
 * simulation is left to work that out for itself.
 */
export function fixedExitFlow(cfg: EngineConfig, r: SimResult, wholeNozzle = false): FixedExitFlow | null {
  if (!(cfg.extFixedDia > 0)) return null;
  const fixedR = cfg.extFixedDia / 2;
  if (!wholeNozzle && jetLeftWall(r.state) && r.effectiveExitDia / 2 < fixedR * 0.999) {
    return { radiusM: r.effectiveExitDia / 2, mach: r.exitMach, pressure: r.pe, separated: true };
  }
  const mach = machFromAreaRatio((cfg.extFixedDia / cfg.throatDia) ** 2, r.gamma);
  return { radiusM: fixedR, mach, pressure: r.pc * pressureRatio(mach, r.gamma), separated: false };
}

/**
 * Pressure of the still gas filling the engine's grid before it fires, over chamber pressure:
 * the outside air, but never a true vacuum, which the solver cannot hold. In vacuum it is a
 * fraction of the pressure the gas leaves at, and no more than 3% of the chamber's. Without
 * that limit an engine with no nozzle, whose gas leaves at about half the chamber pressure, began
 * full of cold gas some ten times as dense as its flame; a big chamber took thousands of frames
 * to clear it, and the simulated figures were far out all that time. `exitPressure` is over
 * chamber pressure too.
 */
export function engineRestPressure(exitPressure: number, pa: number, pc: number): number {
  return Math.min(0.3, Math.max(Math.min(0.03, 0.3 * exitPressure), pa / pc));
}

/**
 * The gas as it would leave a one-piece nozzle if it filled it all the way to the exit. With no
 * nozzle that is the throat.
 */
export function wholeNozzleFlow(r: SimResult): FixedExitFlow {
  const mach = machFromAreaRatio(r.expansionRatio, r.gamma);
  return { radiusM: r.flowExitDia / 2, mach, pressure: r.pc * pressureRatio(mach, r.gamma), separated: false };
}

/**
 * Boundary conditions for the gas simulation, in units of the state where the gas enters it.
 * That is the nozzle exit, or with `start` the exit of a fixed nozzle whose extension the
 * simulation then treats as a solid wall.
 */
export function simInputs(
  cfg: EngineConfig,
  r: SimResult,
  fire: number,
  start?: { flow: FixedExitFlow; wallSlope?: number },
  air: OutsideAir = EARTH_AIR,
): SimInputs {
  const g = r.gamma;
  const mach = start ? start.flow.mach : r.exitMach;
  const pressure = start ? start.flow.pressure : r.pe;
  const separated = start ? start.flow.separated : jetLeftWall(r.state);
  const t0 = 1 + ((g - 1) / 2) * mach * mach;
  const exitTemp = r.tc / t0;
  // The top of the range is a badly over-expanded nozzle at sea level: outside air at a hundred
  // times the pressure the exhaust would leave at.
  const pAmb = r.pa > 0 ? clamp(r.pa / pressure, VACUUM_FLOOR, 150) : VACUUM_FLOOR;
  const gasR = resolveGas(cfg, r.pc / 1e5, r.expansionRatio).gas.R;
  // Slope of the wall at the lip (see engineProfile). An aerospike's jet leaves its base running
  // straight back, the spike having already turned it, and with no nozzle the gas leaves the
  // throat straight back too.
  const wallSlope = start?.wallSlope ?? lipSlope(cfg);
  return {
    gamma: g,
    uExit: mach * Math.sqrt(g),
    pAmb,
    // Air is denser than hot exhaust at the same pressure. The ratio is capped: against an
    // exhaust as hot and thin as a nuclear salt-water rocket's, true air would be thousands of
    // times denser and the plume would take minutes to push through it.
    rhoAmb: pAmb * Math.min(30, (gasR * exitTemp) / (air.R * air.T)),
    fire: clamp(fire, 0, 1),
    t0,
    // A jet that has already left the wall leaves straighter and more evenly.
    divergence: separated ? 0.06 : wallSlope,
    profile: separated ? 0 : 0.4,
    // Set by the caller from the engine's drawn contour; a straight cone until then.
    wallCurve: 0,
  };
}
/**
 * Boundary conditions for simulating an aerospike. The simulation's origin is the plane of the
 * lip and its unit of length the lip's radius. It is given the spike's shape and the gas as it
 * leaves the thrust cells; everything from there on, it works out for itself.
 */
export function spikeSimInputs(cfg: EngineConfig, r: SimResult, fire: number, spike: SpikeGeometry, air?: OutsideAir): SimInputs {
  const lipR = spike.lip.r;
  // The gas leaving the cells: part-expanded, at the Mach number the spike's surface starts from.
  const mach = spike.contour[0].mach;
  const flow = { radiusM: lipR, mach, pressure: r.pc * pressureRatio(mach, r.gamma), separated: false };
  const length = spike.base.x - spike.lip.x;
  const radii: number[] = [];
  for (let i = 0; i < SPIKE_SAMPLES; i++) {
    radii.push(spikeSurfaceRadius(spike, spike.lip.x + (i / (SPIKE_SAMPLES - 1)) * length) / lipR);
  }
  // The last point is the edge of the flat base, not the nothing behind it.
  radii[SPIKE_SAMPLES - 1] = spike.base.r / lipR;
  // How much further the whole spike would expand the gas.
  const g = r.gamma;
  const expansion = pressureRatio(machFromAreaRatio(r.expansionRatio, g), g) / pressureRatio(mach, g);
  return {
    ...simInputs(cfg, r, fire, { flow, wallSlope: 0 }, air),
    // The cells deliver the same gas all the way across the ring.
    profile: 0,
    spike: {
      radii,
      length: length / lipR,
      tilt: spike.cell.tilt,
      designDensity: Math.pow(expansion, 1 / g),
      designTemp: Math.pow(expansion, (g - 1) / g),
    },
  };
}

/** The longest the plume grid may be, in entry radii (`SIM_MAX_LENGTH` in plume.ts). */
const ED_MAX_LENGTH = 24;
/**
 * The gas of an expansion-deflection nozzle enters the grid just past the speed of sound, so that
 * nothing downstream can reach back through the ring and change what it delivers.
 */
export const ED_ENTRY_MACH = 1.3;


/** The grid an expansion-deflection nozzle needs, in units of the wall's radius at the ring. */
export interface EdGrid {
  /** Length of the grid downstream of the ring */
  lengthRadii: number;
  /** Length of the bell, and radius of its mouth */
  bellRadii: number;
  mouthRadii: number;
  /** False when the bell is too long for the longest grid there is */
  fits: boolean;
}

/**
 * How big the plume grid must be to hold a whole expansion-deflection nozzle and its plume: long
 * enough for 2.2 bell lengths, and tall enough for 1.25 times the mouth's radius, whichever asks
 * for more. It is set by the bell, not by the zoom, so the ring always spans the same cells.
 */
export function edGrid(profile: EngineProfile, ringWallR: number): EdGrid {
  const bellRadii = (profile.exitX - profile.throatX) / ringWallR;
  const mouthRadii = profile.points[profile.points.length - 1].r / ringWallR;
  // The grid is SIM_NY cells tall, each (length + upstream strip) / SIM_NX across, and the strip
  // beside the nozzle is 15% of the length up to 2 radii (as the renderer makes it).
  const span = (1.25 * mouthRadii * SIM_NX) / SIM_NY;
  const forHeight = span / 1.15 <= 2 / 0.15 ? span / 1.15 : span - 2;
  const needed = Math.max(2.2 * bellRadii, forHeight);
  return { lengthRadii: Math.min(ED_MAX_LENGTH, needed), bellRadii, mouthRadii, fits: needed <= ED_MAX_LENGTH };
}

/**
 * Everything the plume grid needs to simulate a whole expansion-deflection nozzle, or null where
 * there is none to simulate: another exhaust, or a bell too long for the grid.
 *
 * The grid's origin is the plane of the ring and its unit the wall's radius there. The plug is a
 * solid body with a flared cap and a flat back; the gas enters through the ring between its rim and
 * the wall, heading outward along the wall; the bell is a solid wall from the ring to the mouth. The hollow behind
 * the plug, and whether the outside air reaches into it, the grid works out for itself.
 */
export function edSimInputs(
  cfg: EngineConfig,
  r: SimResult,
  fire: number,
  profile: EngineProfile,
  air?: OutsideAir,
): { inputs: SimInputs; wall: SimWall; grid: EdGrid } | null {
  if (!profile.plug) return null;
  const rw = ringWallRadius(cfg);
  const grid = edGrid(profile, rw);
  if (!grid.fits) return null;
  const g = r.gamma;
  const flow = { radiusM: rw, mach: ED_ENTRY_MACH, pressure: r.pc * pressureRatio(ED_ENTRY_MACH, g), separated: false };
  const chord = (grid.mouthRadii - 1) / grid.bellRadii;
  // The bell leaves the ring steeply and reaches its mouth shallow: the grid's wall is a curve
  // with that start (as steep as its fit allows) and those ends.
  const wall: SimWall = { x0: 0, r0: 1, x1: grid.bellRadii, r1: grid.mouthRadii, slope0: 1.9 * chord };
  // The gas leaves the ring heading outward along the wall, which is what holds it to the wall
  // and leaves the hollow behind the plug for the outside air. It is sent no more steeply than
  // keeps its speed along the grid's axis past the speed of sound.
  const tilt = edCapTilt(cfg);
  // The ring's width in the plane of the grid's edge: wide enough for gas at this speed and
  // heading to carry the throat's flow.
  const throatShare = (cfg.throatDia / 2 / rw) ** 2;
  const ringInner = Math.sqrt(Math.max(0, 1 - (throatShare * areaRatio(ED_ENTRY_MACH, g)) / Math.cos(tilt)));
  // The plug's cap: past the ring it flares outward beside the wall, turning the gas with it,
  // and ends in a flat back.
  const capLength = edCapRadii(cfg);
  const radii: number[] = [];
  for (let i = 0; i < SPIKE_SAMPLES; i++) radii.push(ringInner + Math.tan(tilt) * ((i / (SPIKE_SAMPLES - 1)) * capLength));
  // How much further the whole bell would expand the gas.
  const expansion = pressureRatio(machFromAreaRatio(r.expansionRatio, g), g) / pressureRatio(ED_ENTRY_MACH, g);
  return {
    inputs: {
      ...simInputs(cfg, r, fire, { flow, wallSlope: 0 }, air),
      // The ring delivers the same gas all the way across.
      profile: 0,
      spike: {
        radii,
        length: capLength,
        // Outward: the opposite of an aerospike's cells, which fire inward.
        tilt: -tilt,
        designDensity: Math.pow(expansion, 1 / g),
        designTemp: Math.pow(expansion, (g - 1) / g),
      },
      ed: { ringInner, lengthRadii: grid.lengthRadii },
    },
    wall,
    grid,
  };
}

/** The flare of an exhaust burning in air that is the fuel, a blue flame, and of one that leaves soot. */
const AIR_FUEL_FLARE: RGB = [0.55, 0.7, 1.0];
const SOOTY_FLARE: RGB = [1.0, 0.6, 0.2];

/** Turn the physics result into what the plume should look like. `fire` is the 0–1 ignition ramp. */
export function plumeParams(cfg: EngineConfig, r: SimResult, flight: FlightState, fire: number): PlumeParams {
  const gasSource = resolveGas(cfg, r.pc / 1e5, r.expansionRatio);
  const look = gasSource.look;
  const world = worldOf(flight);
  // How thick the air is beside Earth's at sea level, for how rough, sooty and bright the plume is
  // drawn. Held at one where the air is thicker still (Venus, Titan's surface): the crushing shows
  // in the plume's size and in the figures, not in six times the soot.
  const paFrac = Math.min(1, r.pa / SEA_LEVEL_PRESSURE);
  const pressureRatio = r.pa > 0 ? clamp(r.pe / r.pa, 0.05, 400) : 400;
  const logPr = Math.log(pressureRatio);
  const bloom = clamp(logPr / Math.log(400), 0, 1);
  const settleRadius = clamp(Math.pow(pressureRatio, 0.45), 0.5, 4.5);

  // Fully-expanded jet Mach number sets the shock cell length (Prandtl), compressed for the screen.
  const jetMach = r.pa > 0 ? machFromPressureRatio(r.pa / r.pc, r.gamma) : r.exitMach;
  const diamondSpacing = clamp(1.3 * 2 * settleRadius * Math.sqrt(Math.max(0.1, jetMach * jetMach - 1)) * 0.3, 1.4, 7);
  const mismatch = Math.sqrt(clamp((Math.abs(logPr) - 0.1) / 0.6, 0, 1));
  const diamondStrength = r.pa > 0 ? Math.pow(paFrac, 0.35) * mismatch * (r.state === 'separated' ? 0.6 : 1) : 0;

  const rich = gasSource.richness;
  let core = look.core;
  let mid = look.mid;
  let edge = look.edge;
  let opacity = look.opacity;
  // A look worked out from the exhaust already carries its mixture: richer gas is sootier in the make-up itself.
  const derived = gasSource.derivedLook;
  if (derived) {
    // Nothing more to tint.
  } else if (rich > 0) {
    mid = mix3(mid, look.richTint, 0.6 * rich);
    edge = mix3(edge, look.richTint, 0.6 * rich);
  } else {
    core = mix3(core, OX_RICH_TINT, -0.5 * rich);
    mid = mix3(mid, OX_RICH_TINT, -0.5 * rich);
    opacity *= 1 + 0.25 * rich;
  }
  // Soot and smoke only billow where there is air to hold them up; in vacuum there is nothing to see.
  const air = Math.pow(paFrac, 0.4);
  const soot = look.soot * (derived ? 1 : clamp(0.4 + 1.2 * rich, 0, 2)) * air;

  const throttle = ENERGY_SOURCES[cfg.energy].throttleable ? flight.throttle : 1;
  const altM = flight.altitudeKm * 1000;
  // Not worked out where there is no air to burn in.
  const burn = r.pa > 0 ? burnInAir(cfg, r, flight) : null;

  return {
    pressureRatio,
    settleRadius,
    bloom,
    mach: r.exitMach,
    // An aerospike's cells all feed one jet, wrapped around the spike's flat base.
    exitRadiusM: cfg.exhaust === 'aerospike'
      ? spikeJetRadius(cfg, r.effectiveExitDia, engineProfile(cfg).spike!.base.r)
      : r.effectiveExitDia / 2,
    intensity: clamp(fire, 0, 1) * (0.55 + 0.45 * throttle),
    length: (10 + 8 * look.opacity) * (0.7 + 0.3 * throttle) * (1 - 0.35 * bloom) * (0.25 + 0.75 * clamp(fire, 0, 1)),
    diamondSpacing,
    diamondStrength,
    diamondPhase: pressureRatio < 1 ? 0.5 : 1,
    turbulence: 0.35 + 0.65 * Math.sqrt(paFrac) + (r.state === 'separated' ? 0.5 : 0) + (r.rough ? 0.3 : 0) + 0.5 * r.shudder,
    core,
    mid,
    edge,
    opacity,
    soot,
    smoke: look.smoke * air,
    // On Earth unburnt fuel flares where it meets the air. On another world whatever in the
    // exhaust burns in that world's air does: spare oxygen in Titan's methane.
    afterburn: (burn ? burn.strength : look.afterburnStrength * (derived ? 1 : clamp(0.35 + 0.9 * rich, 0, 1.2))) * Math.sqrt(paFrac),
    afterburnColor: burn ? (burn.sooty ? SOOTY_FLARE : AIR_FUEL_FLARE) : look.afterburn,
    particles: look.particles * (derived || rich > 0 ? 1 : 1 + 0.6 * rich),
    separated: jetLeftWall(r.state),
    // The world's own sky, fading to the black of space over the heights its air does.
    skyTop: mix3(world.sky.top, [0.0, 0.0, 0.015], smooth(world.sky.topFadeKm[0] * 1000, world.sky.topFadeKm[1] * 1000, altM)),
    skyBottom: mix3(world.sky.horizon, [0.008, 0.01, 0.03], smooth(world.sky.horizonFadeKm[0] * 1000, world.sky.horizonFadeKm[1] * 1000, altM)),
    stars: smooth(world.sky.starsKm[0] * 1000, world.sky.starsKm[1] * 1000, altM),
  };
}
