// A nuclear pulse engine: Project Orion. Small fission charges go off one after another behind a
// thick steel pusher plate; the debris of each strikes the plate, and shock absorbers turn the
// kicks into a steady push. Nothing here is a gas in a nozzle, so it has formulas of its own.
//
// The published figures are from General Atomic's "Nuclear Pulse Space Vehicle Study", GA-5009
// Vol. III (September 1964, NTRS 19770085619), for its 10 m module: effective thrust 3.5 MN, a
// pulse unit of 141 kg and about a kiloton, one about every 0.86 s, set off 76 ft (23.2 m) behind
// the plate. The study does not give the plate's mass, the speed of the debris or the absorbers'
// travel in metres: those are assumptions here, each marked.
import type { EngineConfig, Failure, FlightState, SimResult } from './types';
import { worldOf } from './worlds';

const G0 = 9.80665;
/** Joules in a kiloton. */
export const KT_J = 4.184e12;

/** The 10 m module of GA-5009: what the one fitted number is set by. Impulse is its thrust times its period. */
export const PULSE_REF = { yieldKt: 1, massKg: 141, standoffM: 23.2, plateDiaM: 10, periodS: 0.86, impulseNs: 3.5e6 * 0.86 };

/**
 * Half-angle of the cone a charge throws its debris in: the angle the 10 m plate fills from the
 * charge at its standoff, which is how the study defines it (tan a = plate radius / standoff).
 */
export const CONE_HALF = Math.atan(PULSE_REF.plateDiaM / 2 / PULSE_REF.standoffM);

/**
 * Speed of the debris from the 10 m unit, m/s. An assumption: the 2e7 cm/s that the study's
 * ablation figures are referenced to. It sets how short the blow on the plate is, and so the
 * pressure on its face; the thrust does not depend on it.
 */
export const DEBRIS_SPEED_REF = 2e5;

/** In air: the share of a charge's yield that drives a blast wave. A textbook half. */
export const BLAST_SHARE = 0.5;
/**
 * In air: how much of the blast's outward push on the air ends up on the plate. An estimate, good
 * to a factor of two or three: a point-blast (Sedov-Taylor) sum gives about 1, measured blast
 * loads on walls suggest about 4. No Orion figure was found to set it by.
 */
export const AIR_KICK = 2;

const STEEL_DENSITY = 7850;
/**
 * Pressure the face of a 7.5 cm steel plate stands, Pa. An assumption, set so the 10 m module
 * runs at 60% of it: the study reports about 100,000 psi (0.69 GPa) at the plate's centre, and this
 * model gives it 0.66 GPa. A thicker plate stands more, in proportion.
 */
const PLATE_STRENGTH_PA = 1.1e9;
const PLATE_REF_THICKNESS = 0.075;
/**
 * Heat a square metre of the 10 m plate soaks up from one pulse, J/m2: a rise of 0.07 degC through
 * 7.5 cm of steel. That figure is from a secondary account of a different 10 m design (Atomic
 * Rockets, "USAF 10 m Orion"), used as a stand-in. Nearly all the debris' energy is carried off
 * by the oil sprayed on the plate between pulses.
 */
const HEAT_REF_J_M2 = 2.0e4;
/** What a square metre of plate sheds from both faces glowing at 900 K, about where steel has lost half its strength, W/m2. */
const PLATE_SHED_W_M2 = 2 * 0.8 * 5.670374e-8 * 900 ** 4;

const cone = (halfAngle: number) => 1 - Math.cos(halfAngle);

/**
 * How much of a charge's debris strikes the plate, and how squarely. The debris fills its cone
 * evenly; a plate that fills less of the cone catches less.
 */
export function caught(standoffM: number, plateDiaM: number): { share: number; meanCos: number } {
  const plate = Math.atan(plateDiaM / 2 / standoffM);
  return {
    share: Math.min(1, cone(plate) / cone(CONE_HALF)),
    meanCos: (1 + Math.cos(Math.min(plate, CONE_HALF))) / 2,
  };
}

const REF_MEAN_COS = (1 + Math.cos(CONE_HALF)) / 2;
const REF_MOMENTUM = PULSE_REF.impulseNs / REF_MEAN_COS;
/**
 * The one fitted number: the debris' momentum is sqrt(2 x ETA x yield x charge mass). Set so the
 * 10 m module gives the study's thrust. About 0.008.
 */
export const ETA = REF_MOMENTUM ** 2 / (2 * KT_J * PULSE_REF.yieldKt * PULSE_REF.massKg);
/** The share of a pulse unit's mass that is debris thrown at the plate, which follows from the assumed speed. About a tenth. */
export const SIGMA = REF_MOMENTUM / (PULSE_REF.massKg * DEBRIS_SPEED_REF);

/** Speed of the debris, m/s: it goes as the square root of the yield for each kilogram of charge. */
export function debrisSpeed(yieldKt: number, massKg: number): number {
  return DEBRIS_SPEED_REF * Math.sqrt(yieldKt / massKg / (PULSE_REF.yieldKt / PULSE_REF.massKg));
}

/** What only a pulse engine has to report. */
export interface PulseFigures {
  /** The kick of one pulse on the plate, N s: the debris' and the air's together */
  impulse: number;
  debrisImpulse: number;
  /** The share of the kick that comes from the blast in the air. An estimate. */
  airImpulse: number;
  /** How fast one pulse sets the plate moving, m/s */
  kick: number;
  /** The share of the debris that strikes the plate */
  caught: number;
  /** m/s */
  debrisSpeed: number;
  /** kg */
  plateMass: number;
  /** Pressure on the plate's face at its centre, Pa */
  facePressure: number;
  /** How far the plate swings between pulses, m */
  travelNeeded: number;
  /** Seconds between pulses at this throttle */
  periodS: number;
  /** True where the air gives more than a hundredth of the kick */
  inAir: boolean;
  /** Density of the air round the engine, kg/m3 */
  airDensity: number;
}

/** One pulse at a given air density, kg/m3. */
function pulseAt(cfg: EngineConfig, rho: number, pa: number, throttle: number): PulseFigures & { limits: SimResult['limits'] } {
  const energy = cfg.pulseYieldKt * KT_J;
  const L = cfg.pulseStandoffM;
  const area = (Math.PI / 4) * cfg.exitDia ** 2;
  const plate = Math.atan(cfg.exitDia / 2 / L);
  const { share, meanCos } = caught(L, cfg.exitDia);
  const speed = debrisSpeed(cfg.pulseYieldKt, cfg.pulseMassKg);
  const debrisImpulse = share * meanCos * Math.sqrt(2 * ETA * energy * cfg.pulseMassKg);

  // In air the blast drives the air outward, and the plate takes the push of the share it faces.
  const airMass = (4 / 3) * Math.PI * L ** 3 * rho;
  // That holds while the blast is far stronger than the air it runs into. Once the air inside
  // the standoff holds as much energy as the blast brought, the blast has faded toward a sound
  // wave by the time it reaches the plate, and pushes little.
  const volume = (4 / 3) * Math.PI * L ** 3;
  const stillStrong = (BLAST_SHARE * energy) / (BLAST_SHARE * energy + pa * volume);
  const airImpulse = rho > 0 ? stillStrong * AIR_KICK * (cone(plate) / 2) * Math.sqrt(BLAST_SHARE * energy * airMass) : 0;
  const impulse = debrisImpulse + airImpulse;

  const plateMass = STEEL_DENSITY * area * cfg.wall;
  const kick = impulse / plateMass;

  // The debris arrives over about the time it takes to cross the gap. Air in its way is swept up
  // and slows it, which spreads the blow out. The blast wave is far slower again.
  const sweptAir = (rho * area * L) / 3;
  const debrisTime = (L / speed) * (1 + sweptAir / (SIGMA * cfg.pulseMassKg));
  const blastTime = rho > 0 ? L / (0.4 * Math.sqrt((BLAST_SHARE * energy) / rho) * L ** -1.5) : Infinity;
  // Twice the average at the centre, where the cone is densest.
  const facePressure = (2 * debrisImpulse) / (area * debrisTime) + (rho > 0 ? airImpulse / (area * blastTime) : 0);

  const rate = cfg.pulseRate * throttle;
  const refArea = (Math.PI / 4) * PULSE_REF.plateDiaM ** 2;
  const heatPerPulse = HEAT_REF_J_M2 * share * (cfg.pulseYieldKt / PULSE_REF.yieldKt) * (refArea / area);
  // Shock absorbers that push back steadily: the plate leaves at half the kick, is slowed, and
  // comes back at half the kick in time for the next. The longer between pulses, the further it goes.
  const travelNeeded = kick / (8 * rate);

  return {
    impulse,
    debrisImpulse,
    airImpulse,
    kick,
    caught: share,
    debrisSpeed: speed,
    plateMass,
    facePressure,
    travelNeeded,
    periodS: 1 / rate,
    inAir: airImpulse > 0.01 * impulse,
    airDensity: rho,
    limits: {
      structural: facePressure / ((PLATE_STRENGTH_PA * cfg.wall) / PLATE_REF_THICKNESS),
      heating: (heatPerPulse * rate) / PLATE_SHED_W_M2,
      instability: travelNeeded / cfg.absorberTravelM,
    },
  };
}

/** A pulse engine's figures. `cfg` and `flight` are already sanitised. */
export function simulatePulse(cfg: EngineConfig, flight: FlightState): SimResult {
  const world = worldOf(flight);
  const density = (altitudeM: number) => {
    const p = world.pressure(altitudeM);
    return p > 0 ? p / (world.airR * world.temperature(altitudeM)) : 0;
  };
  const altitudeM = flight.altitudeKm * 1000;
  const pa = world.pressure(altitudeM);
  const { limits, ...pulse } = pulseAt(cfg, density(altitudeM), pa, flight.throttle);
  const rate = cfg.pulseRate * flight.throttle;
  const ispOf = (impulse: number) => impulse / (cfg.pulseMassKg * G0);
  const failure: Failure =
    limits.structural >= 1 ? 'plateShattered' : limits.instability >= 1 ? 'absorberBottomed' : limits.heating >= 1 ? 'plateBurnt' : null;

  return {
    thrust: pulse.impulse * rate,
    isp: ispOf(pulse.impulse),
    ispSeaLevel: ispOf(pulseAt(cfg, density(0), world.pressure(0), flight.throttle).impulse),
    ispVacuum: ispOf(pulse.debrisImpulse),
    massFlow: cfg.pulseMassKg * rate,
    pc: 0,
    pe: 0,
    pa,
    exitMach: 0,
    exitVelocity: pulse.debrisSpeed,
    expansionRatio: 1,
    effectiveExitDia: cfg.exitDia,
    flowExitDia: cfg.exitDia,
    tc: 0,
    gamma: 5 / 3,
    cStarEff: 0,
    lStar: 0,
    combustionEff: 1,
    nozzleEff: pulse.caught,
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
    pulse,
  };
}
