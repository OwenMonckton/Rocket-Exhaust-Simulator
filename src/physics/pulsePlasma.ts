// What one pulse of a magnetic pulse engine starts with, for the simulation of its plasma and
// field (docs/superpowers/specs/2026-12-08-magpulse-plasma-field-simulation-design.md): a ball of
// hot plasma among four hoops of current. Every pellet starts this way; a Z-pinch's own pinch and
// the closing of lithium hoops are over before the simulation begins.
import type { EngineConfig, SimResult } from './types';
import { MU0, type Loop } from './loopField';

/**
 * The radius of each hoop's conductor, as a share of the nozzle's diameter. An assumption: no
 * source gives one. A thin loop's flux at its own wire has no finite value, so some radius is
 * needed to say what flux a hoop holds. A coil's drawing or a winding's cross-section would settle it.
 */
export const WIRE_SHARE = 0.02;
/**
 * The share of a laser-lit capsule's energy that is in its charged debris: VISTA's 1,840 MJ of
 * 7,500 MJ (Orth, UCRL-TR-110500). The one pellet whose paper gives the plasma's energy before
 * the magnet turns it, as well as the jet's after.
 */
export const LASER_DEBRIS_SHARE = 1840 / 7500;
/** The plasma's ratio of specific heats: a gas of single particles. */
export const PLASMA_GAMMA = 5 / 3;

/** Where the picture has the end of the ship, the pellet and the hoops, m (`MagPulseLayout` in src/render/geometry.ts). */
export interface PulseLayout { shipLen: number; shipRadius: number; focusX: number; coils: { x: number; r: number }[] }

export interface PlasmaStart {
  /** The mass one pulse throws, kg */
  massKg: number;
  /** The heat the ball of plasma starts with, J */
  energyJ: number;
  gamma: number;
  nozzleRadiusM: number;
  /** Where on the axis the pellet goes off, and the end of the ship, m along the engine */
  focusXM: number;
  shipLenM: number;
  shipRadiusM: number;
  /** The hoops, each with its share of the nozzle's current */
  loops: Loop[];
  wireRadiusM: number;
  /** The formula's push for one pulse, N s */
  formulaKickNs: number;
}

/**
 * The start of one pulse. The plasma's energy is what the formula puts in the jet (kick² / 2m),
 * an assumption and the weakest here: the papers give the jet's energy, not the plasma's before
 * the nozzle turns it, and no nozzle turns all of it, so the simulated push must come out under
 * the formula's. VISTA's capsule starts with its charged debris instead, which its paper gives.
 * The coil current is the nozzle's whole current (as `fieldEnergy` takes it), shared equally.
 * Null for an engine with no magnetic pulse figures or no layout.
 */
export function plasmaStart(cfg: EngineConfig, result: SimResult, layout: PulseLayout | null | undefined): PlasmaStart | null {
  const m = result.magPulse;
  if (!m || !layout || layout.coils.length === 0) return null;
  const massKg = cfg.pulseMassKg;
  const energyJ = m.pellet === 'pellet-laser' ? LASER_DEBRIS_SHARE * m.energyJ : (m.kick * m.kick) / (2 * massKg);
  const each = (cfg.coilCurrentMA * 1e6) / layout.coils.length;
  return {
    massKg,
    energyJ,
    gamma: PLASMA_GAMMA,
    nozzleRadiusM: cfg.exitDia / 2,
    focusXM: layout.focusX,
    shipLenM: layout.shipLen,
    shipRadiusM: layout.shipRadius,
    loops: layout.coils.map((c) => ({ x: c.x, r: c.r, currentA: each })),
    wireRadiusM: WIRE_SHARE * cfg.exitDia,
    formulaKickNs: m.kick,
  };
}

/**
 * Where a ball of plasma holding `energyJ` stops in a field of `fieldT` that is the same
 * everywhere, m. Pushing such a field out of a ball costs one and a half times the field energy
 * its volume held, because the field crowds round its waist: E = pi B² R³ / mu0.
 */
export function stoppingRadius(energyJ: number, fieldT: number): number {
  return Math.cbrt((MU0 * energyJ) / (Math.PI * fieldT * fieldT));
}
