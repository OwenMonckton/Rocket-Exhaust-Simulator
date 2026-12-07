// What one Orion charge leaves behind, in SI units, for the gas solver to start from.
// It is built from the same figures the readings use, so the simulation and the formulas
// begin from one charge.
import type { EngineConfig } from './types';
import { BLAST_SHARE, KT_J, SIGMA, type PulseFigures } from './pulse';

/**
 * Share of the yield that is the motion of the charge's own mass in a vacuum. An assumption,
 * not a confirmed figure: a quarter is the textbook round number for a burst in a vacuum, but
 * no source was read to check it. A published pulse-unit energy balance (for example a Project
 * Orion design report) would settle it.
 */
export const KINETIC_SHARE = 0.25;

/**
 * Heat that brings a kilogram of air to about 300,000 K, J/kg. An estimate, not a cited figure:
 * it is the order of magnitude for hot, ionised air, and no table was read to check it. The
 * energy of air at that temperature in Zel'dovich and Raizer or in Glasstone and Dolan would
 * settle it.
 */
export const FIREBALL_HEAT_J_KG = 1e9;

export interface BlastStart {
  /** The slug thrown at the plate: kg, and the sum of its parts' momenta along their own directions, N s */
  debrisMassKg: number;
  debrisMomentumNs: number;
  /** The rest of the charge, flying apart evenly: kg, and its energy, J */
  restMassKg: number;
  restEnergyJ: number;
  /** Motion of the whole charge, J: the slug's and the rest's together */
  kineticJ: number;
  /** X-ray heat left in the air, J, and the radius of the ball of air it heats, m (Infinity in a vacuum) */
  xrayHeatJ: number;
  fireballRadiusM: number;
  /** The air round the engine: kg/m3 and Pa (both 0 in a vacuum) */
  airDensity: number;
  airPressure: number;
  /** Ratio of specific heats for this blast */
  gamma: number;
  standoffM: number;
  plateRadiusM: number;
  debrisSpeed: number;
  chargeMassKg: number;
}

/** The starting state of one blast. `airPressurePa` is the air pressure at the engine. */
export function blastStart(cfg: EngineConfig, pulse: PulseFigures, airPressurePa: number): BlastStart {
  const yieldJ = cfg.pulseYieldKt * KT_J;
  const debrisMassKg = SIGMA * cfg.pulseMassKg;
  const debrisMomentumNs = debrisMassKg * pulse.debrisSpeed;
  const kineticJ = KINETIC_SHARE * yieldJ;
  const restEnergyJ = kineticJ - 0.5 * debrisMassKg * pulse.debrisSpeed ** 2;

  const rho = pulse.airDensity;
  const hasAir = rho > 0;
  // Whatever the blast gets beyond its own motion is X-rays, and only air can keep them.
  const xrayHeatJ = hasAir ? (BLAST_SHARE - KINETIC_SHARE) * yieldJ : 0;
  const fireballRadiusM = hasAir ? Math.cbrt((3 * xrayHeatJ) / (4 * Math.PI * rho * FIREBALL_HEAT_J_KG)) : Infinity;

  // The gas goes from a plasma toward air as the air in the standoff ball outweighs the charge.
  const airMass = (4 / 3) * Math.PI * cfg.pulseStandoffM ** 3 * rho;
  const gamma = 5 / 3 - (5 / 3 - 1.4) * (airMass / (airMass + cfg.pulseMassKg));

  return {
    debrisMassKg,
    debrisMomentumNs,
    restMassKg: cfg.pulseMassKg - debrisMassKg,
    restEnergyJ,
    kineticJ,
    xrayHeatJ,
    fireballRadiusM,
    airDensity: hasAir ? rho : 0,
    airPressure: hasAir ? airPressurePa : 0,
    gamma,
    standoffM: cfg.pulseStandoffM,
    plateRadiusM: cfg.exitDia / 2,
    debrisSpeed: pulse.debrisSpeed,
    chargeMassKg: cfg.pulseMassKg,
  };
}
