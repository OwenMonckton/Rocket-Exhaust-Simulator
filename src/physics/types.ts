export type PropellantId =
  | 'kerolox'
  | 'hydrolox'
  | 'methalox'
  | 'hypergolic'
  | 'calculated'
  | 'solid'
  | 'ntr-hydrogen'
  | 'ntr-ammonia'
  | 'ntr-methane'
  | 'ntr-water'
  | 'ntr-co2'
  | 'ntr-helium'
  | 'saltwater'
  | 'rj-hydrazine'
  | 'rj-ammonia'
  | 'rj-hydrogen'
  | 'rj-water'
  | 'aj-hydrazine'
  | 'aj-ammonia'
  | 'aj-hydrogen'
  | 'xenon'
  | 'krypton'
  | 'argon'
  | 'iodine'
  | 'plasma-hydrogen'
  | 'lithium'
  | 'pulse-tungsten'
  | 'pellet-fission'
  | 'pellet-fusion'
  | 'pellet-liner'
  | 'pellet-zpinch'
  | 'pellet-laser'
  | 'fission-dust'
  | 'fission-disks';

export type EnergyId = 'combustion' | 'solid' | 'reactor' | 'saltwater' | 'resistojet' | 'arcjet' | 'ion' | 'hall' | 'mpd' | 'vasimr' | 'pulse' | 'magpulse' | 'fragment';
export type ExhaustId = 'bell' | 'deployable' | 'cone' | 'dualBell' | 'none' | 'aerospike' | 'expansionDeflection';

export type RGB = [number, number, number];

export interface GasProps {
  /** Chamber temperature, K */
  tc: number;
  /** Ratio of specific heats */
  gamma: number;
  /** kg/kmol */
  molarMass: number;
  /** Specific gas constant, J/(kg K) */
  R: number;
}

export interface PlumeLook {
  core: RGB;
  mid: RGB;
  edge: RGB;
  /** Colour the plume shifts toward when running fuel-rich */
  richTint: RGB;
  /** 0–1, how solid the plume looks (hydrolox is nearly invisible) */
  opacity: number;
  /** 0–1, baseline sootiness; grows when fuel-rich */
  soot: number;
  /** 0–1, trailing smoke (solids) */
  smoke: number;
  /** Colour of unburnt fuel in the exhaust burning where it meets the air */
  afterburn: RGB;
  /** 0–1, how strongly this propellant afterburns */
  afterburnStrength: number;
  /** 0–1, glowing solid particles carried in the exhaust (alumina in solids, soot in kerosene) */
  particles: number;
}

export interface Propellant {
  id: PropellantId;
  /** The energy source this propellant is for */
  energy: EnergyId;
  name: string;
  /** One-line explanation, shown on hover */
  tip: string;
  fuel: string;
  oxidiser: string;
  ofMin: number;
  ofMax: number;
  ofDefault: number;
  /** Characteristic chamber length (m) needed for complete combustion; 0 = always complete */
  lStarRef: number;
  table: { of: number; tc: number; gamma: number; molarMass: number }[];
  look: PlumeLook;
  /** The fuel and oxidiser (ids in chem/ingredients) a tabled burning propellant is made of */
  pair?: { fuel: string; oxidiser: string };
  /** The thermo reactant a reactor heats, for a fluid the solver can work out */
  fluid?: string;
  /**
   * For an electrically heated propellant whose own figure differs from its energy source's: the
   * share of the electrical power that ends up in the gas as heat the nozzle can turn into speed.
   */
  heatingShare?: number;
  /**
   * For an electrically heated propellant measured to differ from the usual: how far its gas falls
   * behind its own chemistry in the nozzle, from 0 (keeps up) to 1 (not at all). See NOZZLE_LAG.
   */
  nozzleLag?: number;
  /** With a `heatingShare` of its own: the throat Reynolds number of the engines it was fitted to (parts.ts) */
  frictionFittedAt?: number;
}

export interface EngineConfig {
  presetId: string | null;
  /** Where the engine gets its energy: what heats the propellant */
  energy: EnergyId;
  /**
   * How the gas leaves. With an 'aerospike' (XRS-2200), instead of a bell a ring of small thrust
   * cells fires along a central spike, and the outside of the jet is bounded only by the
   * surrounding air. `chambers` is then the number of thrust cells, and the dimensions below
   * describe one cell, with `exitDia` the share of the spike's base that one cell's flow expands
   * across. `nozzleLenPct` sets how much of a full-length spike is kept before it is cut off flat.
   */
  exhaust: ExhaustId;
  propellant: PropellantId;
  /** Fuel and oxidiser ids (chem/ingredients); what burns when the propellant is 'calculated' */
  fuel: string;
  oxidiser: string;
  /** metres */
  chamberDia: number;
  chamberLen: number;
  throatDia: number;
  exitDia: number;
  /** Bell length as % of an equivalent 15° cone, 60–100 */
  nozzleLenPct: number;
  /** Chamber wall thickness, m. Grows with engine scale; not a user control. */
  wall: number;
  chamberPressureBar: number;
  /** Oxidiser-to-fuel mass ratio; for nuclear thermal engines, the reactor core temperature in K */
  mixtureRatio: number;
  /** Engine scale multiplier already applied to the dimensions above */
  scale: number;
  /**
   * How many identical chambers share the engine's turbopump (the RD-170 has four).
   * Every dimension above describes one chamber; thrust and propellant flow are the total.
   */
  chambers: number;
  /**
   * Deployable nozzle extension (RL10B-2). `extFixedDia` is the exit diameter (m) of the fixed
   * nozzle the extension seats onto, or 0 for an ordinary one-piece nozzle; `exitDia` is then
   * the exit of the extension. `extDeploy` runs from 0 (stowed, slid forward around the engine)
   * to 1 (seated on the fixed nozzle).
   */
  extFixedDia: number;
  extDeploy: number;
  /** Half-angle of a plain cone, degrees */
  coneAngleDeg: number;
  /** Diameter at a dual bell's kink, m; 0 means not set yet */
  innerExitDia: number;
  /**
   * An expansion-deflection nozzle's plug: its diameter as a share of the wall's diameter at the
   * ring it leaves round itself. Every other exhaust keeps the setting, for a swap back, and ignores it.
   */
  plugShare: number;
  /**
   * Electrical power an electric engine draws, kW, and the voltage a beam thruster throws its
   * atoms out with, V. Every other engine keeps the settings, for a swap back, and ignores them.
   */
  powerKW: number;
  voltage: number;
  /**
   * True for an arcjet whose incoming propellant is run round the nozzle first, carrying back
   * into the arc some of the heat the nozzle soaked up. Every other engine keeps the setting,
   * for a swap back, and ignores it.
   */
  regenCooled: boolean;
  /**
   * A nuclear pulse engine (Project Orion): the yield of each charge in kilotons, the mass of one
   * whole pulse unit in kg, how far behind the pusher plate it goes off in m, how many go off a
   * second at full throttle, and how far the shock absorbers let the plate travel in m. Its plate's
   * diameter is kept in `exitDia` and its thickness in `wall`. Every other engine carries the
   * settings and ignores them; switching to a pulse engine starts them afresh.
   */
  pulseYieldKt: number;
  pulseMassKg: number;
  pulseStandoffM: number;
  pulseRate: number;
  absorberTravelM: number;
  /**
   * A magnetic pulse engine (Mini-Mag Orion, Daedalus): the current in its nozzle's coils, in
   * millions of amps, all the coils' turns added up. It keeps the energy of each pulse in
   * `pulseYieldKt`, the mass thrown by each in `pulseMassKg`, how many go off a second in
   * `pulseRate` and its nozzle's diameter in `exitDia`. Every other engine carries it and ignores it.
   */
  coilCurrentMA: number;
}

/** The worlds an engine can be fired on: those with a surface and air thick enough to matter. */
export type WorldId = 'earth' | 'venus' | 'mars' | 'titan';

export interface FlightState {
  altitudeKm: number;
  /** 0.4–1 */
  throttle: number;
  /** The world the engine is on. Left out, Earth. */
  world?: WorldId;
}

/**
 * 'compensating': an aerospike below its design altitude, its jet shaped by the air to match it;
 * 'held': a dual bell's jet held at the kink on purpose
 */
export type ExpansionState = 'ideal' | 'over' | 'under' | 'separated' | 'compensating' | 'held';
export type Failure =
  | null
  | 'burst'
  | 'burnthrough'
  | 'instability'
  | 'meltdown'
  | 'flameout'
  | 'inert'
  | 'detonation'
  | 'unsolved'
  /** An electrically heated engine given too little power to turn its propellant into gas */
  | 'underpowered'
  /** A beam thruster switched on in air */
  | 'noVacuum'
  /** A gridded ion thruster asked for more current than its grids can pass */
  | 'gridOverload'
  /** A Hall thruster whose channel cannot shed its waste heat */
  | 'channelOverheat'
  /** A magnetoplasmadynamic thruster run at more current than its flow of propellant can carry */
  | 'onset'
  /** A plasma thruster whose electrodes or walls cannot shed its waste heat */
  | 'plasmaOverheat'
  /** A pulse engine's plate struck harder than its thickness stands */
  | 'plateShattered'
  /** A pulse engine's plate given more heat than it can shed between pulses */
  | 'plateBurnt'
  /** A pulse engine's plate kicked further than its shock absorbers can travel */
  | 'absorberBottomed'
  /** A magnetic pulse engine whose field is too weak to turn the plasma of a pulse */
  | 'fieldBroken'
  /** A magnetic pulse engine whose nozzle soaks up more heat than it can glow away */
  | 'nozzleMelted'
  /** A magnetic pulse engine whose pellets give back less energy than lighting them takes */
  | 'igniterStarved'
  | 'pelletOverdrawn'
  /** The outside air presses back too hard for the chamber to push its gas out through the throat */
  | 'backpressure';

export interface Limits {
  structural: number;
  heating: number;
  instability: number;
}

/** What only an electric engine has to report. */
export interface ElectricFigures {
  /** Electrical power drawn, W, at the throttle setting */
  power: number;
  /** The share of that power that ends up as thrust: thrust squared over twice the flow times the power */
  thrustEfficiency: number;
  /** Beam thrusters only: volts and amps */
  voltage?: number;
  beamCurrent?: number;
  /** Heated-gas engines only: the temperature the gas was heated to, K */
  heatedTo?: number;
}

export interface SimResult {
  /** N */
  thrust: number;
  /** s */
  isp: number;
  ispSeaLevel: number;
  ispVacuum: number;
  /** kg/s */
  massFlow: number;
  /** Pa */
  pc: number;
  pe: number;
  pa: number;
  exitMach: number;
  exitVelocity: number;
  expansionRatio: number;
  /** Diameter of the jet where it leaves the wall; less than exitDia when separated */
  effectiveExitDia: number;
  /** Exit diameter of the nozzle the gas is actually expanding through: the fixed nozzle alone until an extension seats */
  flowExitDia: number;
  tc: number;
  gamma: number;
  cStarEff: number;
  lStar: number;
  combustionEff: number;
  nozzleEff: number;
  /** The throat Reynolds number, which decides what friction costs a small nozzle (friction.ts); 0 for a beam thruster */
  throatReynolds: number;
  state: ExpansionState;
  rough: boolean;
  /** 0–1 */
  shudder: number;
  limits: Limits;
  failure: Failure;
  /** The exhaust's main species and their mole fractions, largest first; empty for a tabled propellant */
  exhaust: { name: string; share: number }[];
  /** Warnings about the fuel and oxidiser; empty for a tabled propellant */
  notes: string[];
  /** True when the gas was worked out by the chemistry solver rather than taken from a table */
  calculated: boolean;
  /** False when no solve settled and the figures come from a stand-in gas; none of them is real */
  settled: boolean;
  /** An electric engine's own figures; absent for every other engine */
  electric?: ElectricFigures;
  /** A nuclear pulse engine's own figures; absent for every other engine */
  pulse?: import('./pulse').PulseFigures;
  /** A magnetic pulse engine's own figures; absent for every other engine */
  magPulse?: import('./magPulse').MagPulseFigures;
}
