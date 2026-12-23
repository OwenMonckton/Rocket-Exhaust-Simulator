// The state a plasma thruster's exhaust leaves in, for the gas simulation.
//
// Two of the beam thrusters, the MPD thruster and VASIMR, throw out a plasma thick and hot enough
// near the thruster to be treated as a gas. The gas simulation needs to know how fast that gas
// leaves and how hot it is. The formula (electric.ts) gives the push and the flow. The heat is
// taken from measurements of real thrusters, because the formula's own books cannot supply it:
// the power it does not turn into push mostly went into the electrodes and into light, not into
// the gas, and counting it all as the gas's heat gives a plasma four times hotter than was
// measured, with more push than the thruster has.
//
// An ion thruster's, a Hall thruster's and a fission fragment rocket's atoms never meet each
// other, so they are not a gas and are not covered here.
import { BEAM_PROPELLANTS, isBeamPropellant } from './electric';
import type { EngineConfig, SimResult } from './types';

/** Heat capacity ratio of a gas of single atoms, which a plasma of ions and electrons is. */
export const PLASMA_GAMMA = 5 / 3;

const E = 1.602176634e-19;
const U = 1.6605390666e-27;

/**
 * Heat of the plasma leaving an MPD thruster, in electron-volts: its ions' and its electrons'
 * together. Ions 10 eV: worked out for the plane of the anode of Princeton's thruster at 15.6 kA
 * and 5.9 g/s of argon (Cory, "Mass, momentum and energy flow from an MPD accelerator", Princeton
 * thesis, NASA CR-127120, 1971, section 5.4). Electrons 2 eV: what Coogan and Choueiri assume in
 * their review of these thrusters (AIAA 2017-4723), which also gives 2 to 20 eV as the range of
 * the few ion measurements there are. Used for every propellant and power, which is an assumption.
 */
export const MPD_TEMP_EV = 12;
/**
 * Width of the jet leaving an MPD thruster as a share of the thruster's own: the current pinches
 * the plasma onto the middle. Cory measured a jet 2 inches across leaving the 4 inch mouth of
 * Princeton's thruster, whose lip is the 0.19 m the app gives it. Used for every MPD thruster,
 * which is an assumption.
 */
export const MPD_JET_SHARE = 0.27;
/**
 * Heat of the ions leaving VASIMR's magnetic nozzle, in electron-volts, measured in step with the
 * beam: 24 eV at 32.8 km/s on the VX-200 (Longmier et al., J. Propulsion and Power 27, 2011). A
 * later paper from the same group quotes about 50 eV for the same speed (AIAA 2012-3930). The
 * electrons' heat is left out: in the nozzle it becomes ion speed, which the formula's speed
 * already has. Used for every setting, which is an assumption.
 */
export const VASIMR_TEMP_EV = 24;

/**
 * How far behind a VASIMR's face its gas is taken to start, in bore radii: the stretch where its
 * magnets' field opens out as a nozzle, which is drawn and not simulated. A drawing's figure, not
 * a measurement.
 */
export const VASIMR_NOZZLE_RADII = 1;

/** A plasma as it leaves a thruster. */
export interface PlasmaExit {
  /** How fast it leaves, m/s: less than the push per kg/s, because its pressure does some of the pushing */
  speed: number;
  /** That speed over the speed of sound in it */
  mach: number;
  /** Its heat, eV: what was asked for, or less where that much heat is more than the push allows */
  tempEV: number;
  /** The share of the push that is its pressure on the way out */
  pressureShare: number;
  /** True where it leaves at exactly its own sound speed, as gas leaving an open pipe does at the least */
  choked: boolean;
}

/**
 * The plasma leaving a thruster, given the push it makes for each kg/s (`thrustPerFlow`, m/s), the
 * mass of its atoms and its heat.
 *
 * The push is the gas rushing out plus its pressure on the way out: thrustPerFlow = u + (kT/m)/u.
 * That gives u. Gas cannot leave an open mouth slower than its own sound, so where the heat asked
 * for would need that, it leaves at exactly its sound speed and its heat is what the push allows.
 */
export function plasmaExit(thrustPerFlow: number, massU: number, tempEV: number): PlasmaExit {
  const g = PLASMA_GAMMA;
  const v = thrustPerFlow;
  if (!(tempEV > 0)) return { speed: v, mach: Infinity, tempEV: 0, pressureShare: 0, choked: false };
  // kT/m: the plasma's pressure over its density.
  const a2 = (tempEV * E) / (massU * U);
  // Leaving at exactly the speed of sound takes this much push per kg/s.
  const sonic = (Math.sqrt(a2) * (g + 1)) / Math.sqrt(g);
  if (v <= sonic) {
    const speed = (v * g) / (g + 1);
    const allowed = (speed * speed) / g;
    return { speed, mach: 1, tempEV: (allowed * massU * U) / E, pressureShare: 1 / (g + 1), choked: true };
  }
  const speed = 0.5 * (v + Math.sqrt(v * v - 4 * a2));
  return { speed, mach: speed / Math.sqrt(g * a2), tempEV, pressureShare: a2 / speed / v, choked: false };
}

/** A plasma thruster's exhaust as the gas simulation takes it in. */
export interface BeamGas extends PlasmaExit {
  /** Radius of the jet where it leaves, m */
  radiusM: number;
  /** How far behind the thruster's face the gas starts, m: nothing, or the length of a magnetic nozzle */
  startM: number;
}

/** True for a thruster whose exhaust is a plasma thick enough near the thruster to treat as a gas. */
export function beamGasOffered(cfg: EngineConfig): boolean {
  return cfg.energy === 'mpd' || cfg.energy === 'vasimr';
}

/**
 * The exhaust of an MPD thruster or a VASIMR as it leaves, from the formula's push and flow and
 * the measured heat. Null for any other engine, and for a thruster that is not running.
 */
export function beamGas(cfg: EngineConfig, result: SimResult): BeamGas | null {
  if (!beamGasOffered(cfg) || !(result.thrust > 0) || !(result.massFlow > 0)) return null;
  const propellant = isBeamPropellant(cfg.propellant) ? cfg.propellant : 'argon';
  const mpd = cfg.energy === 'mpd';
  const exit = plasmaExit(result.thrust / result.massFlow, BEAM_PROPELLANTS[propellant].massU, mpd ? MPD_TEMP_EV : VASIMR_TEMP_EV);
  return { ...exit, radiusM: ((mpd ? MPD_JET_SHARE : 1) * cfg.exitDia) / 2, startM: mpd ? 0 : (VASIMR_NOZZLE_RADII * cfg.exitDia) / 2 };
}
