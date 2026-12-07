// Beam thrusters: the gridded ion thruster and the Hall-effect thruster. Neither has a chamber, a
// throat or hot gas. Propellant atoms are stripped of an electron and thrown out by a voltage, so
// everything follows from the power, the voltage and the mass of one atom.
//
// The relations are the textbook ones (Goebel and Katz, Fundamentals of Electric Propulsion, 2008,
// chapter 2). The shares below are that book's typical figures, set once so that the example
// thrusters as a group come out near their published thrust and Isp; docs/future-work.md has the
// comparison.
import { worldOf } from './worlds';
import type { EngineConfig, Failure, FlightState, RGB, SimResult } from './types';

const E = 1.602176634e-19;  // C, the charge of one electron
const U = 1.66053907e-27;   // kg, one atomic mass unit
const G0 = 9.80665;

export type BeamType = 'ion' | 'hall' | 'mpd' | 'vasimr' | 'fragment';
export type BeamPropellantId = 'xenon' | 'krypton' | 'argon' | 'iodine' | 'plasma-hydrogen' | 'lithium' | 'fission-dust' | 'fission-disks';

const BEAM_TYPES: BeamType[] = ['ion', 'hall', 'mpd', 'vasimr', 'fragment'];
export function isBeamType(id: string): id is BeamType {
  return (BEAM_TYPES as string[]).includes(id);
}

export interface BeamPropellant {
  /** Mass of one atom, atomic mass units */
  massU: number;
  /** Energy to strip its first electron, eV */
  ioniseEV: number;
  /** Colour of its glowing beam */
  colour: RGB;
  colourName: string;
}

export const BEAM_PROPELLANTS: Record<BeamPropellantId, BeamPropellant> = {
  xenon: { massU: 131.29, ioniseEV: 12.13, colour: [0.55, 0.62, 1.0], colourName: 'blue-violet' },
  krypton: { massU: 83.8, ioniseEV: 14.0, colour: [0.85, 0.83, 1.0], colourName: 'pale lilac' },
  argon: { massU: 39.95, ioniseEV: 15.76, colour: [0.92, 0.55, 0.95], colourName: 'pink-violet' },
  // Iodine is stored as a solid and leaves as single atoms.
  iodine: { massU: 126.9, ioniseEV: 10.45, colour: [0.8, 0.95, 0.45], colourName: 'yellow-green' },
  // The plasma thrusters' own. Hydrogen leaves as single atoms.
  'plasma-hydrogen': { massU: 1.008, ioniseEV: 13.6, colour: [1.0, 0.5, 0.62], colourName: 'pink-red' },
  lithium: { massU: 6.94, ioniseEV: 5.39, colour: [1.0, 0.25, 0.22], colourName: 'deep red' },
  // The fission fragment rocket's. A uranium atom splits into two pieces of about half its mass
  // each. The fragments themselves are far too thin to see: the colour is the white-hot dust's.
  'fission-dust': { massU: 118, ioniseEV: 6.19, colour: [1.0, 0.9, 0.7], colourName: 'white-hot' },
  // Americium-242m splits into two pieces of about 121. The colour is the disks' rims at 1,100 K.
  'fission-disks': { massU: 121, ioniseEV: 5.97, colour: [1.0, 0.62, 0.32], colourName: 'orange-hot' },
};

export function isBeamPropellant(id: string): id is BeamPropellantId {
  return Object.hasOwn(BEAM_PROPELLANTS, id);
}

/** A beam thruster lights only where the outside pressure is below this, Pa: about 80 km up. Real ones need a harder vacuum still. */
export const BEAM_VACUUM_PA = 1;

// ---- Gridded ion ----
/** Volts' worth of power spent making each xenon ion, on top of the voltage that throws it out. */
const ION_COST_XENON_V = 200;
/** The share of the beam's push that points straight back, after its spread and the atoms that lost two electrons. */
const ION_BEAM_SHARE = 0.96;
/** The share of the propellant that leaves as ions; the rest drifts out unused, or feeds the neutraliser. */
const ION_USED_SHARE = 0.84;
/**
 * The most current two grids can pull through each square metre of themselves, A/m², per volt to
 * the power 1.5 (the Child-Langmuir law: the charge of the ions already between the grids holds the
 * rest back). About a quarter of the law's figure for grids a millimetre apart, for the area that
 * is holes and for the unevenness of a real beam. Puts NSTAR at 58% of its limit and NEXT at 38%.
 * This is xenon's figure: the law lets a lighter ion through faster, by one over the square root
 * of its mass, so argon's limit is 1.8 times xenon's.
 */
const K_GRID = 1.18e-3;

// ---- Hall effect ----
/** Volts lost in the channel: ions are made part-way down it, and the beam spreads in energy. */
const HALL_LOST_V = 40;
/** The share of the current that is ions leaving; the rest is electrons crossing the field the wrong way. */
const HALL_ELECTRICAL_SHARE = 0.8;
const HALL_BEAM_SHARE = 0.9;
/**
 * The share of xenon that leaves as ions. A lighter atom crosses the channel faster and is likelier
 * to get out un-ionised. Set between the two Hall examples: at 0.93 the SPT-100's Isp reads 4% over
 * its published figure and the BPT-4000's 9% under its measured one at 400 V. Real Hall thrusters
 * differ in this more than one figure can say; the formula gives every one of them the same Isp
 * at a voltage.
 */
const HALL_USED_SHARE_XENON = 0.93;
const HALL_USED_MASS_POWER = 0.15;
/** The channel's share of the thruster's face. */
const HALL_CHANNEL_SHARE = 0.4;
/** The most waste heat a channel's walls can shed, W per square metre of channel. Puts the SPT-100 and the XR-5 near half. */
const K_HALL = 4.5e5;

// ---- Magnetoplasmadynamic ----
/**
 * Newtons of push per ampere squared. Theory (Maecker's law) sets it by the electrodes' radii
 * alone: 2.4e-7 for Princeton's benchmark thruster. That thruster measured 2.0e-7 (Choueiri and
 * Ziemer, 2001) and NASA Glenn's 1.8e-7 (LaPointe et al., NASA/TM-2004-213226); the measured one
 * is used.
 */
const MPD_THRUST_FACTOR = 2.0e-7;
/** Volts lost at the two electrodes before any reach the gas (25 V measured at the anode alone). */
const MPD_FALL_V = 25;
/**
 * The share of the power that does reach the gas that ends up as thrust; the rest heats and
 * ionises it. Argon's and hydrogen's are set to the Princeton thruster's measurements. Lithium's
 * is from a Moscow Aviation Institute thruster that had a magnet to help it, the only lithium
 * figures found, so it flatters a thruster without one.
 */
const MPD_THRUST_SHARE: Partial<Record<BeamPropellantId, number>> = { argon: 0.22, 'plasma-hydrogen': 0.4, lithium: 0.45 };
/**
 * "Onset": pushed to an exhaust faster than this many times the speed at which an atom carries its
 * own ionisation energy, the current has too few atoms to carry it, starves the anode and eats the
 * electrodes. Set to the best the Princeton thruster did on argon, 2,300 s; thrusters differ in
 * this several times over (NASA Glenn's reached 6,000 s).
 */
export const MPD_ONSET = 2.6;
/**
 * The most waste heat the electrodes can shed, W per square metre of the thruster's face: about
 * the most a water-cooled electrode survives. Generous: the megawatt thrusters this is fitted to
 * only ever ran in pulses of a few thousandths of a second.
 */
const K_MPD = 1.5e8;

// ---- VASIMR ----
/** Volts' worth of power its first stage spends making each argon ion: 30 kW of the VX-200's 200. */
const VASIMR_COST_ARGON_V = 105;
/** The share of the second stage's radio power that reaches the ions (Longmier et al. 2014: 85 to 89%). */
const VASIMR_COUPLING = 0.89;
/** The share of the push that points straight back out of the magnetic nozzle. */
const VASIMR_BEAM_SHARE = 0.96;
const VASIMR_USED_SHARE = 0.97;
/** The most waste heat its walls can shed, W per square metre of its face. Puts the VX-200 near half. */
const K_VASIMR = 1e6;

// ---- Fission fragment ----
// Werka, "Final Report: Concept Assessment of a Fission Fragment Rocket Engine (FFRE) Propelled
// Spacecraft", NASA NIAC Phase I, 2012 (NTRS 20160010095). A 1,000 MW reactor whose fuel is a
// cloud of uranium dioxide dust: 43 N of thrust at 527,000 s, 0.008 g/s, 111 MW in the jet and
// 699 MW of heat radiated by the dust. The engine is 5.7 m across.
/** How fast the fragments leave, m/s: the study's 5,170 km/s, 1.7% of the speed of light. */
export const FRAGMENT_SPEED = 5.17e6;
/** The share of the reactor's power that leaves in the fragments that escape: the study's 111 MW of 1,000. */
export const FRAGMENT_ESCAPE_SHARE = 0.111;
/** The share of the reactor's power the dust has to radiate away as heat: the study's 699 MW of 1,000. */
const FRAGMENT_HEAT_SHARE = 0.699;
/**
 * The most heat the dust cloud can radiate without boiling away, W per square metre of the
 * engine's face. An assumption: the study says its engine is limited by this and not by how near
 * it runs, and this puts that engine at 80%.
 */
const K_FRAGMENT = 3.42e7;

// The older design the dust one grew out of: Chapline, Dickson and Schnitzler, "Fission fragment
// rockets: a potential breakthrough", Lawrence Livermore and Idaho, 1988 (OSTI 6868318). Fuel as
// a film on carbon fibres a few thousandths of a millimetre thick, strung on a wheel that spins
// them through the core and out again to cool. A 10 GW reactor; "approximately a million
// seconds"; half the fragments getting out (70% hoped for); 4.5 GW of heat in the fuel, which a
// tonne of it at 1,100 K can radiate 20 GW of; a core 1 m across inside 3 m of heavy water. The
// paper gives no thrust.
/** A million seconds, as an exhaust speed: 3.3% of the speed of light. */
const DISK_SPEED = 1e6 * G0;
/** The share of the power that leaves in the fragments: 10 GW less 4.5 in the fuel and about 1 in neutrons and gamma rays, an assumption for the last. */
const DISK_ESCAPE_SHARE = 0.45;
/** The share the fuel has to radiate: the paper's 4.5 GW of 10. */
const DISK_HEAT_SHARE = 0.45;
/** Puts the paper's engine, taken as 7 m across, at its own 4.5 GW of 20: 22.5%. That it goes by the face's area is an assumption. */
const K_DISK = 4.5e9 / (0.225 * (Math.PI / 4) * 7 ** 2);

/** A fission fragment rocket's figures on `propellant`: the fragments' speed, the shares of the power that leave with them and that heat the fuel, and the heat a square metre of face can shed. */
export function fragmentFigures(propellant: BeamPropellantId): { speed: number; escape: number; heat: number; sheds: number } {
  return propellant === 'fission-disks'
    ? { speed: DISK_SPEED, escape: DISK_ESCAPE_SHARE, heat: DISK_HEAT_SHARE, sheds: K_DISK }
    : { speed: FRAGMENT_SPEED, escape: FRAGMENT_ESCAPE_SHARE, heat: FRAGMENT_HEAT_SHARE, sheds: K_FRAGMENT };
}

const XENON = BEAM_PROPELLANTS.xenon;

/** A magnetoplasmadynamic thruster's push, in newtons per ampere squared. */
export function mpdThrustFactor(): number {
  return MPD_THRUST_FACTOR;
}

/** The exhaust speed at which a magnetoplasmadynamic thruster on `propellant` reaches onset, m/s. */
export function onsetSpeed(propellant: BeamPropellantId): number {
  const p = BEAM_PROPELLANTS[propellant];
  return MPD_ONSET * Math.sqrt((2 * E * p.ioniseEV) / (p.massU * U));
}

/**
 * The shares a thruster of `type` runs at on `propellant` at `voltage`: of its power that becomes
 * beam current times voltage, of the beam's push that counts, of the propellant that is used, and
 * the volts the atoms do not get.
 */
export function beamShares(type: BeamType, propellant: BeamPropellantId, voltage: number): { electrical: number; beam: number; used: number; lostVolts: number } {
  const p = BEAM_PROPELLANTS[propellant];
  // No voltage does the throwing: the fission itself does, and only the fragments that get out count.
  if (type === 'fragment') return { electrical: fragmentFigures(propellant).escape, beam: 1, used: 1, lostVolts: 0 };
  if (type === 'ion') {
    // An atom that is harder to ionise costs more to make an ion of.
    const cost = ION_COST_XENON_V * (p.ioniseEV / XENON.ioniseEV);
    return { electrical: voltage / (voltage + cost), beam: ION_BEAM_SHARE, used: ION_USED_SHARE, lostVolts: 0 };
  }
  if (type === 'vasimr') {
    // Each ion costs its making, then the energy the setting asks for, less what the heating loses on the way.
    const cost = VASIMR_COST_ARGON_V * (p.ioniseEV / BEAM_PROPELLANTS.argon.ioniseEV);
    return { electrical: voltage / (cost + voltage / VASIMR_COUPLING), beam: VASIMR_BEAM_SHARE, used: VASIMR_USED_SHARE, lostVolts: 0 };
  }
  if (type === 'mpd') {
    const lostVolts = Math.min(MPD_FALL_V, 0.5 * voltage);
    return { electrical: ((MPD_THRUST_SHARE[propellant] ?? 0.22) * (voltage - lostVolts)) / voltage, beam: 1, used: 1, lostVolts };
  }
  return {
    electrical: HALL_ELECTRICAL_SHARE,
    beam: HALL_BEAM_SHARE,
    used: HALL_USED_SHARE_XENON * (p.massU / XENON.massU) ** HALL_USED_MASS_POWER,
    // Never all of them: the least voltage a Hall thruster runs at is well above this.
    lostVolts: Math.min(HALL_LOST_V, 0.5 * voltage),
  };
}

/** A beam thruster's figures. `cfg` and `flight` are already sanitised. */
export function simulateBeam(cfg: EngineConfig, flight: FlightState): SimResult {
  const type = cfg.energy as BeamType;
  const propellant: BeamPropellantId = isBeamPropellant(cfg.propellant) ? cfg.propellant : 'xenon';
  const m = BEAM_PROPELLANTS[propellant].massU * U;
  const pa = worldOf(flight).pressure(flight.altitudeKm * 1000);
  const power = cfg.powerKW * 1000 * flight.throttle;
  const shares = beamShares(type, propellant, cfg.voltage);
  const vNet = cfg.voltage - shares.lostVolts;

  let current: number;
  let speed: number;
  let thrust: number;
  let flow: number;
  if (type === 'fragment') {
    // The fragments leave at the speed fission gives them, less what the dust and the field take.
    // The power that escapes with them then fixes how many leave.
    current = 0;
    speed = fragmentFigures(propellant).speed;
    thrust = (2 * shares.electrical * power) / speed;
    flow = thrust / speed;
  } else if (type === 'mpd') {
    // The whole current crosses the gas, and its own magnetic field does the pushing. The power
    // that becomes thrust then fixes how much gas that push is spread over.
    current = power / cfg.voltage;
    thrust = mpdThrustFactor() * current ** 2;
    flow = thrust ** 2 / (2 * shares.electrical * power);
    speed = thrust / flow;
  } else {
    current = (shares.electrical * power) / cfg.voltage;
    speed = Math.sqrt((2 * E * vNet) / m);
    thrust = shares.beam * current * Math.sqrt((2 * m * vNet) / E);
    flow = (current * m) / (E * shares.used);
  }
  const isp = thrust / (flow * G0);
  const efficiency = thrust ** 2 / (2 * flow * power);

  const face = (Math.PI / 4) * cfg.exitDia ** 2;
  // Each type has its limits: the grids' current, onset, or the heat its walls must shed.
  const gridLimit = K_GRID * Math.sqrt(XENON.massU / BEAM_PROPELLANTS[propellant].massU) * cfg.voltage ** 1.5;
  const grid = type === 'ion' ? current / face / gridLimit : type === 'mpd' ? speed / onsetSpeed(propellant) : 0;
  const sheds = type === 'hall' ? K_HALL * HALL_CHANNEL_SHARE : type === 'mpd' ? K_MPD : type === 'vasimr' ? K_VASIMR : 0;
  const heat = type === 'fragment' ? (fragmentFigures(propellant).heat * power) / (fragmentFigures(propellant).sheds * face) : sheds > 0 ? (power * (1 - efficiency)) / (sheds * face) : 0;
  const over: Failure = type === 'mpd' ? 'onset' : 'gridOverload';
  const hot: Failure = type === 'hall' ? 'channelOverheat' : 'plasmaOverheat';

  const lit = pa < BEAM_VACUUM_PA;
  const failure: Failure = !lit ? 'noVacuum' : grid >= 1 ? over : heat >= 1 ? hot : null;

  return {
    thrust: lit ? thrust : 0,
    isp: lit ? isp : 0,
    ispSeaLevel: 0,
    ispVacuum: isp,
    massFlow: lit ? flow : 0,
    pc: 0,
    pe: 0,
    pa,
    exitMach: 0,
    exitVelocity: speed,
    expansionRatio: 1,
    effectiveExitDia: cfg.exitDia,
    flowExitDia: cfg.exitDia,
    tc: 0,
    gamma: 5 / 3,
    cStarEff: 0,
    lStar: 0,
    combustionEff: 1,
    nozzleEff: shares.beam,
    throatReynolds: 0,
    state: 'ideal',
    rough: false,
    shudder: 0,
    limits: { structural: grid, heating: heat, instability: 0 },
    failure,
    exhaust: [],
    notes: [],
    calculated: false,
    settled: true,
    electric: { power, thrustEfficiency: lit ? efficiency : 0, voltage: cfg.voltage, beamCurrent: lit ? current : 0 },
  };
}
