import { PROPELLANTS, PROPELLANT_IDS } from './propellants';
import type { EnergyId, PropellantId } from './types';

/** Where an engine gets the energy it turns into thrust. */
export interface EnergySource {
  id: EnergyId;
  name: string;
  /** One-line explanation, shown on hover */
  tip: string;
  throttleable: boolean;
  /**
   * What the engine's `mixtureRatio` setting means with this source:
   * 'ratio' is oxidiser-to-fuel mass ratio, 'temperature' is the temperature in K the propellant
   * is heated to (nuclear engines: nothing burns), 'none' is fixed, and 'power' means there is no
   * such setting: the engine's electrical power and its flow set the temperature between them.
   */
  mixKind: 'ratio' | 'temperature' | 'none' | 'power';
  /**
   * An electric engine: 'thermal' heats a gas and sends it through a nozzle, 'beam' throws out
   * charged atoms. 'pulse' is not electric: charges set off one at a time behind a pusher plate.
   * Nor is 'magpulse': pellets set off one at a time inside a magnetic nozzle.
   * Absent for every other source.
   */
  kind?: 'thermal' | 'beam' | 'pulse' | 'magpulse';
  /**
   * Heated-gas electric engines: the share of the electrical power that ends up in the gas as heat
   * the nozzle can turn into speed.
   */
  heatingShare?: number;
  /**
   * Where `heatingShare` was fitted to the measured thrust of real engines, and so already holds
   * what their small nozzles lose to friction (friction.ts): the throat Reynolds number of those
   * engines. The nozzle is charged only for how its friction differs from theirs.
   */
  frictionFittedAt?: number;
  /**
   * With regenerative cooling (EngineConfig.regenCooled): the share of the power that does not
   * reach the gas which the incoming propellant carries back in. Absent where it does nothing.
   */
  regenRecovers?: number;
  /** Name and one-line explanation of the temperature setting, for 'temperature' sources */
  mixLabel?: { label: string; tip: string };
  /** Temperature (K) at which a solid reactor core, a heater or an arc's electrodes fail; absent where there is none */
  coreTempLimit?: number;
  /**
   * Fraction of the gas temperature the nozzle wall is exposed to (default 1). Far below 1 where
   * the reaction is held away from the walls, as in a nuclear salt-water rocket.
   */
  wallHeatFactor?: number;
  /** Chamber diameter (m) at which instability destroys the engine */
  instabilityRefDia: number;
  /**
   * Usual proportions of an engine built round this source. `contraction` is chamber diameter
   * as a multiple of throat diameter. `lStar` is the chamber's characteristic length in m where
   * a liquid burns in it, or its length as a multiple of its diameter where nothing does.
   */
  starter: { contraction: number; lStar: number };
}

export const ENERGY_SOURCES: Record<EnergyId, EnergySource> = {
  combustion: {
    id: 'combustion',
    name: 'Combustion chamber',
    tip: 'Burns a liquid fuel with a liquid oxidiser. What almost every rocket engine flown has used.',
    throttleable: true,
    mixKind: 'ratio',
    instabilityRefDia: 1.15,
    starter: { contraction: 1.7, lStar: 1.1 },
  },
  solid: {
    id: 'solid',
    name: 'Solid motor',
    tip: 'A cast block of fuel and oxidiser burning from the inside out. Simple and powerful, but it cannot be throttled.',
    throttleable: false,
    mixKind: 'none',
    instabilityRefDia: 4.0,
    starter: { contraction: 3.0, lStar: 5 },
  },
  reactor: {
    id: 'reactor',
    name: 'Nuclear reactor',
    tip: 'A reactor core heats the propellant instead of burning it. Light propellants leave far faster than any flame can push them.',
    throttleable: true,
    mixKind: 'temperature',
    mixLabel: {
      label: 'Core temperature',
      tip: 'How hot the reactor heats the propellant. Hotter is more efficient, until the core melts.',
    },
    // Temperature at which the reactor's fuel elements fail.
    coreTempLimit: 2900,
    instabilityRefDia: 6.0,
    starter: { contraction: 6.0, lStar: 1.3 },
  },
  saltwater: {
    id: 'saltwater',
    name: 'Nuclear salt water',
    tip: 'Uranium salt dissolved in water fissions continuously in the nozzle. Never built.',
    throttleable: true,
    mixKind: 'temperature',
    mixLabel: {
      label: 'Reaction temperature',
      tip: 'How fiercely the uranium fissions in the nozzle. Hotter is far more efficient, until the nozzle vaporises.',
    },
    // The reaction is held away from the walls by a layer of water, so they see only a
    // small fraction of its temperature.
    wallHeatFactor: 0.0225,
    instabilityRefDia: 8.0,
    // No combustion chamber: a feed pipe barely wider than the throat opens straight into the nozzle.
    starter: { contraction: 1.12, lStar: 4.0 },
  },
  resistojet: {
    id: 'resistojet',
    name: 'Resistojet',
    tip: 'An electric heater warms the propellant, which leaves through an ordinary nozzle. Gentle, simple, and limited by how hot a heater can get.',
    throttleable: true,
    mixKind: 'power',
    kind: 'thermal',
    // Most of a heater's power reaches the gas; the rest is lost as the body's own glow. A textbook
    // figure (Sutton, Rocket Propulsion Elements, gives 65 to 90%; TRW worked out 78 to 89% for
    // its own heaters, NASA CR-174763). It was 0.8 until the nozzle was charged for its friction
    // (friction.ts), which a round 0.8 had been quietly covering. Chosen from the top of the
    // measured range, not fitted: with it the MR-502 example gives its published 0.8 N on 885 W
    // at an Isp 3% under its 303 s.
    heatingShare: 0.88,
    // The heater must be hotter than the gas it heats, and a heater fails a little above this.
    coreTempLimit: 2400,
    // Nothing burns, so there is nothing to shake.
    instabilityRefDia: 100,
    starter: { contraction: 5, lStar: 2 },
  },
  arcjet: {
    id: 'arcjet',
    name: 'Arcjet',
    tip: 'An electric arc heats the propellant far hotter than any heater could. Better efficiency than a flame, on a few kilowatts.',
    throttleable: true,
    mixKind: 'power',
    kind: 'thermal',
    // Much of an arc's power goes into its electrodes, not the gas. The gas that leaves torn into
    // atoms without giving that energy back is a separate loss, which the solver now charges
    // itself (NOZZLE_LAG in chem/pair.ts). Tuned to the MR-510: at 0.61 the example gives its
    // published 258 mN at 2 kW with an Isp of 586 s against its published 585 s. Checked, not
    // tuned, against the ESEX ammonia arcjet (26 kW, 1.88 N, 800 s), which reads 3% low.
    // Hydrogen has a share of its own (propellants.ts).
    heatingShare: 0.61,
    // That share was fitted to thrust measured through a nozzle well under a millimetre across,
    // so it holds that nozzle's friction already: the MR-510's, at a throat Reynolds number of
    // about 1,900. An arcjet is charged for friction only as it differs from that. (Charging the
    // whole of it and fitting a larger share was tried: the two arcjets above then sat 8% apart.)
    frictionFittedAt: 1900,
    // Fitted to NASA's 1993 regeneratively cooled 30 kW hydrogen arcjet (Haag, Table V): its
    // fourteen measured points read 4 to 9% low as a plain arcjet. They need 56% of the power in
    // the gas where a plain hydrogen arcjet has 48%, which is 15% of the rest; with that, all
    // fourteen are within 2.5%. Measured on hydrogen only: for ammonia and hydrazine the same
    // 15% is assumed. The 1960s thrusters claimed nearly twice the gain (Giannini, Avco); NASA's
    // replica did not reproduce it.
    regenRecovers: 0.15,
    // The average gas temperature at which the electrodes erode away.
    coreTempLimit: 6000,
    // The wall sees a cooler layer of gas than the arc's core.
    wallHeatFactor: 0.4,
    instabilityRefDia: 100,
    starter: { contraction: 5, lStar: 2 },
  },
  ion: {
    id: 'ion',
    name: 'Ion thruster',
    tip: 'Propellant atoms are stripped of an electron and pulled out through two charged grids. The faintest push of any engine here, and by far the most efficient. It only works in a vacuum.',
    throttleable: true,
    mixKind: 'none',
    kind: 'beam',
    instabilityRefDia: 100,
    starter: { contraction: 1, lStar: 1 },
  },
  hall: {
    id: 'hall',
    name: 'Hall thruster',
    tip: 'A ring-shaped channel and a magnetic field do the job of an ion thruster\u2019s grids. More push for the power, at a slower exhaust. It only works in a vacuum.',
    throttleable: true,
    mixKind: 'none',
    kind: 'beam',
    instabilityRefDia: 100,
    starter: { contraction: 1, lStar: 1 },
  },
  mpd: {
    id: 'mpd',
    name: 'Magnetoplasmadynamic thruster',
    tip: 'A huge current is driven through the propellant, and the current\u2019s own magnetic field throws the gas out. By far the most push of any electric engine here, for hundreds of kilowatts or more. Only ever run in the laboratory. It only works in a vacuum.',
    throttleable: true,
    mixKind: 'none',
    kind: 'beam',
    instabilityRefDia: 100,
    starter: { contraction: 1, lStar: 1 },
  },
  vasimr: {
    id: 'vasimr',
    name: 'VASIMR',
    tip: 'Radio waves turn the propellant into plasma and then heat it, held off the walls by magnets, and a magnetic nozzle lets it out. It can trade push for exhaust speed on the same power. Tested on the ground, never flown. It only works in a vacuum.',
    throttleable: true,
    mixKind: 'none',
    kind: 'beam',
    instabilityRefDia: 100,
    starter: { contraction: 1, lStar: 1 },
  },
  pulse: {
    id: 'pulse',
    name: 'Nuclear pulse',
    tip: 'Project Orion. Small fission charges are thrown out behind a thick steel plate and set off one after another. Each blast kicks the plate, and shock absorbers turn the kicks into a steady push. Designed in detail in the 1960s, never built.',
    throttleable: true,
    mixKind: 'none',
    kind: 'pulse',
    instabilityRefDia: 100,
    starter: { contraction: 1, lStar: 1 },
  },
  magpulse: {
    id: 'magpulse',
    name: 'Magnetic pulse',
    tip: 'Small nuclear pellets are set off one after another inside a ring of magnet coils. Each turns to plasma, the magnetic field stops it and turns it back, and it leaves as a jet. Nothing solid has to stand the blast. Mini-Mag Orion and Daedalus were both designed this way; neither was built. It only works in a vacuum.',
    throttleable: true,
    mixKind: 'none',
    kind: 'magpulse',
    instabilityRefDia: 100,
    starter: { contraction: 1, lStar: 1 },
  },
  fragment: {
    id: 'fragment',
    name: 'Fission fragment reactor',
    tip: 'A reactor whose fuel is spread so thin, as a cloud of dust or a film on spinning disks, that the two halves of each split atom fly straight out of it. Magnets steer them out of the back at a few percent of the speed of light. Nothing else is thrown out, so the push is tiny and the efficiency enormous. Proposed at Livermore in 1988 and studied by NASA in 2012, never built. It only works in a vacuum.',
    throttleable: true,
    mixKind: 'none',
    kind: 'beam',
    instabilityRefDia: 100,
    starter: { contraction: 1, lStar: 1 },
  },
};

/** True for an engine that runs on electrical power. */
export function isElectric(energy: EnergyId): boolean {
  const kind = ENERGY_SOURCES[energy]?.kind;
  return kind === 'thermal' || kind === 'beam';
}

/** True for an engine that works in separate blasts against a pusher plate: no chamber, throat or nozzle. */
export function isPulse(energy: EnergyId): boolean {
  return ENERGY_SOURCES[energy]?.kind === 'pulse';
}

/** True for an engine that sets pellets off inside a magnetic nozzle: no plate, chamber or throat. */
export function isMagPulse(energy: EnergyId): boolean {
  return ENERGY_SOURCES[energy]?.kind === 'magpulse';
}

/** True for an engine with no chamber, throat or nozzle wall of its own: a beam thruster or either pulse engine. */
export function isBodiless(energy: EnergyId): boolean {
  return isBeam(energy) || isPulse(energy) || isMagPulse(energy);
}

/** True for a thruster that throws out charged atoms with a voltage: no chamber, throat or hot gas. */
export function isBeam(energy: EnergyId): boolean {
  return ENERGY_SOURCES[energy]?.kind === 'beam';
}

export const ENERGY_IDS = Object.keys(ENERGY_SOURCES) as EnergyId[];

export function isEnergyId(v: unknown): v is EnergyId {
  return typeof v === 'string' && Object.hasOwn(ENERGY_SOURCES, v);
}

export { EXHAUSTS, EXHAUST_IDS, isExhaustId } from './exhausts';

/** The propellants an energy source can use, in menu order. */
export function propellantsFor(energy: EnergyId): PropellantId[] {
  // Every beam thruster's propellants are filed under the ion thruster, and each kind offers its own of them.
  const offered = BEAM_OFFERS[energy];
  if (offered) return offered;
  return PROPELLANT_IDS.filter((id) => PROPELLANTS[id].energy === energy && !PLASMA_ONLY.includes(id));
}

/** The propellants only the plasma thrusters use: grids and Hall channels are not built for them. */
const PLASMA_ONLY: PropellantId[] = ['plasma-hydrogen', 'lithium'];
const GRID_GASES: PropellantId[] = ['xenon', 'krypton', 'argon', 'iodine'];

/** What each beam thruster can run on, in menu order. */
const BEAM_OFFERS: Partial<Record<EnergyId, PropellantId[]>> = {
  ion: GRID_GASES,
  hall: GRID_GASES,
  mpd: ['argon', 'plasma-hydrogen', 'lithium'],
  vasimr: ['argon', 'krypton', 'plasma-hydrogen'],
  fragment: ['fission-dust', 'fission-disks'],
};
