// A magnetic pulse engine: small nuclear pellets set off one after another inside a ring of magnet
// coils. The plasma of each swells until the magnetic field stops it, and the field turns it back
// out as a jet. Nothing here is a gas in a nozzle wall, so it has formulas of its own.
//
// Two designs set its numbers, and neither of those is an independent check of them.
//
// Mini-Mag Orion: Ewig and Andrews, "Mini-MagOrion: A Pulsed Nuclear Rocket for Crewed Solar
// System Exploration", AIAA 2003-4525, Table 1: thrust 1,100 kN, 10,000 s, one pulse a second of
// 280 GJ, jet power 54,000 MW, a 72 MJ pinch to set each off, a nozzle of five coils of 10 MA.
// It does not give the mass thrown by each pulse: the 11.2 kg here is what its thrust and
// efficiency imply. Nor does it give the nozzle's diameter or any limit.
//
// Daedalus, first stage (British Interplanetary Society, 1978), at second hand: thrust 7,540 kN,
// exhaust 10,600 km/s, 250 pellets a second of 2.84 g, 0.175 of each burnt (175 GJ), lit by
// 2.7 GJ of electron beams, in a molybdenum chamber of 50 m radius running at about 1,500 K.
// Its second stage: 0.288 g pellets lit by 0.4 GJ, 0.133 of each burnt, 663 kN at 9,210 km/s.
// That stage is the one check: with nothing fitted to it, the model gives 666 kN.
//
// The Fusion Driven Rocket (Slough, Pancotti, Kirtley and others, MSNW, NASA NIAC Phase I final
// report, 2012): hoops of lithium, 0.365 kg in all, driven inward at up to 4 km/s (2.92 MJ) onto a
// fusion plasma, which gives back 20, 40 or 200 times that. Its equation 13: the jet's energy is
// the fusion energy less what it costs to ionise half the lithium. Its Table 1: 1,606 s, 2,435 s
// and 5,722 s at those gains, which that equation gives back to within 0.7% with nothing fitted.
// It gives no thrust, pulse rate, nozzle width or field.
//
// The Z-pinch engine (Miernik, Statham, Adams, Polsgrove and others, NASA Marshall, "Z-Pinch
// Magneto-Inertial Fusion Propulsion Engine Design Concept", 2011): a huge current pinches
// deuterium and tritium inside a sheath of lithium. Each pulse is 0.02 kg of plasma with 1 GJ,
// pushing the ship by 3,812 N s, ten a second: 38 kN at 19,436 s. A gain of 3: 333 MJ to pinch
// each, 416 MJ in the capacitors, recharged from the nozzle's coils. It gives no nozzle width or
// coil current. The share in the jet is fitted to its own push, so it is no check.
//
// VISTA (Orth, Lawrence Livermore, UCRL-TR-110500, 2003): capsules of deuterium and tritium in
// about 50 g of hydrogen, lit by a 5 MJ laser of 6% efficiency up to 30 times a second, each
// giving up to 7,500 MJ: 225 GW. A quarter is in charged debris (1,840 MJ at most), of which the
// magnet turns 32% into the jet: 17.8 GW of jet power. Another 5 to 10% of the debris' energy is
// taken for power; the laser draws 2.5 GW. The coil is 13 m in radius and carries 16.8 MA. It
// gives no thrust: 231 kN and 15,710 s are what its jet power and 50 g imply.
import { BEAM_VACUUM_PA } from './electric';
import { KT_J } from './pulse';
import type { EngineConfig, Failure, FlightState, PropellantId, SimResult } from './types';
import { worldOf } from './worlds';

const G0 = 9.80665;
const MU0 = 4e-7 * Math.PI;
const STEFAN = 5.670374e-8;

export type PelletId = 'pellet-fission' | 'pellet-fusion' | 'pellet-liner' | 'pellet-zpinch' | 'pellet-laser';

/**
 * The share of a pulse's energy that ends up in the jet. Fitted, one figure for each pellet: the
 * paper's own jet power over its yield (54 / 280), and Daedalus's jet energy (159.8 GJ a pulse,
 * from its thrust and exhaust speed) over its 175 GJ. Lithium hoops are not fitted: the study
 * takes all of the fusion energy, less the cost of ionising the lithium below.
 */
export const JET_SHARE: Record<PelletId, number> = { 'pellet-fission': 0.193, 'pellet-fusion': 0.913, 'pellet-liner': 1, 'pellet-zpinch': 0.3633, 'pellet-laser': 17.8 / 225 };

/** What lithium hoops take from the jet, J/kg: half the lithium ionised once, at 5.392 eV an atom of 6.941 g/mol. */
export const LINER_ION_J_PER_KG = (0.5 * 5.392 * 96485) / 0.006941;
/** How fast the hoops close, m/s: the study's upper bound. Their energy of motion is what each pulse takes to set off. */
const LINER_SPEED = 4000;
/** The most solar power to drive the hoops, W: the 1 MW the study fits for its fastest trip. As a limit, an assumption. */
export const LINER_SOLAR_W = 1e6;

/**
 * How many times the energy stored in its field a nozzle can turn in one pulse. An assumption:
 * no source gives a limit. Set so Mini-Mag Orion runs at 60% of it.
 */
export const FIELD_HOLDS = 21.9;

/**
 * The share of a pulse's energy the nozzle soaks up as heat. An assumption, set so Daedalus's
 * chamber sits at 1,500 K against the limit below; used for both pellets.
 */
export const NOZZLE_SOAK = 1.65e-4;
/** The temperature the nozzle may glow at, K: molybdenum, as Daedalus's chamber. An assumption for any other. */
export const NOZZLE_LIMIT_K = 1600;
const NOZZLE_EMISSIVITY = 0.8;

/** The most of its jet's energy an engine can pick back up to light the next pellet. An assumption. */
export const PICKUP_SHARE = 0.05;

/**
 * The most energy a kilogram thrown can release, J/kg: every atom of it burnt. For a fusion
 * pellet, deuterium and helium-3; for a fission pulse, as if all its mass were curium, at
 * 200 MeV a fission. Past this the figures would be of a pellet that cannot exist. For lithium
 * hoops it is the study's highest gain: 200 times the energy of hoops closing at 4 km/s. For a
 * Z-pinch or a laser-lit capsule, as if all its mass were deuterium and tritium.
 */
export const PELLET_HOLDS: Record<PelletId, number> = { 'pellet-fission': 7.9e13, 'pellet-fusion': 3.53e14, 'pellet-liner': 1.6e9, 'pellet-zpinch': 3.38e14, 'pellet-laser': 3.38e14 };

/** Each pellet's own design, which a change of pellet moves the engine to: Mini-Mag Orion, Daedalus and the Fusion Driven Rocket. */
export const PELLET_DESIGN: Record<PelletId, { energyGJ: number; massKg: number; rate: number; nozzleDiaM: number; currentMA: number }> = {
  'pellet-fission': { energyGJ: 280, massKg: 11.2, rate: 1, nozzleDiaM: 10, currentMA: 50 },
  'pellet-fusion': { energyGJ: 175, massKg: 0.00284, rate: 250, nozzleDiaM: 100, currentMA: 27 },
  'pellet-liner': { energyGJ: 0.117, massKg: 0.365, rate: 0.103, nozzleDiaM: 2, currentMA: 5 },
  'pellet-zpinch': { energyGJ: 1, massKg: 0.02, rate: 10, nozzleDiaM: 10, currentMA: 4 },
  'pellet-laser': { energyGJ: 7.5, massKg: 0.05, rate: 30, nozzleDiaM: 26, currentMA: 16.8 },
};

const FISSION_PINCH_J = 72e6;
/** What the capacitors hold to pinch one Z-pinch pulse, J: the paper's 333 MJ at 80%. */
const ZPINCH_BANK_J = 416e6;
/** What one laser shot draws, J: VISTA's 5 MJ of light from a laser 6% efficient. */
const LASER_SHOT_J = 5e6 / 0.06;
/** The share of a laser-lit capsule's energy that can be taken for power: a tenth of the 1,840 MJ of 7,500 MJ in its debris, the most VISTA takes. */
const LASER_POWER_SHARE = 0.1 * (1840 / 7500);
const FUSION_BEAM = { J: 2.7e9, massKg: 0.00284, power: 0.83 };

export const pellet = (id: PropellantId): PelletId => (id === 'pellet-fusion' || id === 'pellet-liner' || id === 'pellet-zpinch' || id === 'pellet-laser' ? id : 'pellet-fission');

/**
 * The energy it takes to set one pellet off, J. A fission pellet is squeezed by the same pinch
 * whatever is packed round it. A fusion pellet's beams grow with it: the power runs through
 * Daedalus's two stages. Lithium hoops take the energy of their own closing.
 */
export function igniterEnergy(propellant: PropellantId, massKg: number): number {
  if (pellet(propellant) === 'pellet-fission') return FISSION_PINCH_J;
  if (pellet(propellant) === 'pellet-liner') return 0.5 * massKg * LINER_SPEED ** 2;
  if (pellet(propellant) === 'pellet-zpinch') return ZPINCH_BANK_J;
  if (pellet(propellant) === 'pellet-laser') return LASER_SHOT_J;
  return FUSION_BEAM.J * (massKg / FUSION_BEAM.massKg) ** FUSION_BEAM.power;
}

/**
 * The energy stored in the nozzle's field, J: all the coils taken as one loop at the nozzle's
 * radius carrying their whole current, and the field it makes filling half a ball of that radius.
 */
export function fieldEnergy(currentMA: number, diaM: number): number {
  return (MU0 * Math.PI * (currentMA * 1e6) ** 2 * (diaM / 2)) / 12;
}

export interface MagPulseFigures {
  /** The push of one pulse, N s */
  kick: number;
  /** m/s */
  jetSpeed: number;
  /** The share of a pulse's energy that ends up in the jet */
  jetShare: number;
  /** The energy one pulse releases, J */
  energyJ: number;
  /** The energy it takes to light one pellet, J, and that as an average power, W */
  igniterJ: number;
  igniterW: number;
  /** J */
  fieldEnergyJ: number;
  /** Seconds between pulses at this throttle */
  periodS: number;
  pellet: PelletId;
}

/** A magnetic pulse engine's figures. `cfg` and `flight` are already sanitised. */
export function simulateMagPulse(cfg: EngineConfig, flight: FlightState): SimResult {
  const pa = worldOf(flight).pressure(flight.altitudeKm * 1000);
  const energyJ = cfg.pulseYieldKt * KT_J;
  const mass = cfg.pulseMassKg;
  const kind = pellet(cfg.propellant);
  // Lithium hoops have to be ionised before they are a jet; where that costs more than the fusion gives, there is none.
  const jetJ = Math.max(0, JET_SHARE[kind] * energyJ - (kind === 'pellet-liner' ? LINER_ION_J_PER_KG * mass : 0));
  const jetShare = jetJ / energyJ;
  const kick = Math.sqrt(2 * jetJ * mass);
  const jetSpeed = kick / mass;
  const rate = cfg.pulseRate * flight.throttle;
  const igniterJ = igniterEnergy(cfg.propellant, mass);
  const fieldEnergyJ = fieldEnergy(cfg.coilCurrentMA, cfg.exitDia);
  // The nozzle as half a ball of its own radius, glowing from both faces.
  const sheds = 2 * NOZZLE_EMISSIVITY * STEFAN * NOZZLE_LIMIT_K ** 4 * 2 * Math.PI * (cfg.exitDia / 2) ** 2;
  const limits = {
    structural: jetJ / (FIELD_HOLDS * fieldEnergyJ),
    heating: (NOZZLE_SOAK * energyJ * rate) / sheds,
    // Hoops are driven by solar panels; the others pick their power back up from the jet.
    // A Z-pinch recharges from its nozzle's coils, which cannot give back more than the jet leaves behind: an assumption.
    instability: kind === 'pellet-liner' ? (igniterJ * rate) / LINER_SOLAR_W
      : kind === 'pellet-zpinch' ? igniterJ / (energyJ - jetJ)
      : kind === 'pellet-laser' ? igniterJ / (LASER_POWER_SHARE * energyJ)
      : igniterJ / (PICKUP_SHARE * jetJ),
  };
  const inVacuum = pa < BEAM_VACUUM_PA;
  const failure: Failure = !inVacuum ? 'noVacuum'
    : energyJ > PELLET_HOLDS[pellet(cfg.propellant)] * mass ? 'pelletOverdrawn'
    : limits.structural >= 1 ? 'fieldBroken'
    : limits.instability >= 1 ? 'igniterStarved'
    : limits.heating >= 1 ? 'nozzleMelted' : null;
  // In air, or with pellets that cannot exist or that it cannot light, it does not run at all.
  const lit = inVacuum && failure !== 'igniterStarved' && failure !== 'pelletOverdrawn';
  const isp = jetSpeed / G0;

  return {
    thrust: lit ? kick * rate : 0,
    isp: lit ? isp : 0,
    ispSeaLevel: 0,
    ispVacuum: isp,
    massFlow: lit ? mass * rate : 0,
    pc: 0,
    pe: 0,
    pa,
    exitMach: 0,
    exitVelocity: jetSpeed,
    expansionRatio: 1,
    effectiveExitDia: cfg.exitDia,
    flowExitDia: cfg.exitDia,
    tc: 0,
    gamma: 5 / 3,
    cStarEff: 0,
    lStar: 0,
    combustionEff: 1,
    nozzleEff: jetShare,
    throatReynolds: 0,
    state: 'ideal',
    rough: false,
    shudder: 0,
    limits,
    failure,
    exhaust: [],
    notes: [],
    calculated: false,
    settled: true,
    magPulse: { kick, jetSpeed, jetShare, energyJ, igniterJ, igniterW: igniterJ * rate, fieldEnergyJ, periodS: 1 / rate, pellet: kind },
  };
}
