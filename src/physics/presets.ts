import type { BeamType } from './electric';
import { FUEL_IDS, OXIDISER_IDS } from './chem/ingredients';
import { PULSE_DEFAULTS, sanitize, simulate } from './engine';
import { ENERGY_SOURCES } from './parts';
import { PROPELLANTS } from './propellants';
import { KT_J } from './pulse';
import { chamberShape, starterEngine, wallFor } from './reshape';
import type { EngineConfig, ExhaustId, PropellantId } from './types';

export interface Preset {
  id: string;
  name: string;
  blurb: string;
  config: EngineConfig;
  published: { thrustKN: number; atVacuum: boolean; ispSL?: number; ispVac: number };
}

interface Spec {
  id: string;
  name: string;
  blurb: string;
  propellant: PropellantId;
  pcBar: number;
  of: number;
  /** Nozzle expansion ratio (exit area / throat area) */
  eps: number;
  /** Expansion ratio of the fixed nozzle, for an engine with a deployable nozzle extension */
  epsStowed?: number;
  /** Chamber diameter as a multiple of throat diameter */
  contraction: number;
  /** Chamber length: characteristic length L* in m, or a multiple of chamber diameter where nothing burns in a liquid spray (solids, nuclear) */
  lStar: number;
  nozzleLenPct: number;
  /** Fraction of the structural limit the stock engine runs at */
  structural: number;
  /** Number of identical chambers sharing one turbopump (default 1), or an aerospike's thrust cells */
  chambers?: number;
  /** How the gas leaves (default a bell) */
  exhaust?: ExhaustId;
  /** Electrical power, kW, for an electric engine */
  powerKW?: number;
  /** A beam thruster: its type, its voltage and the diameter of its face, m. The engine dimensions above are then unused. */
  beam?: { type: BeamType; voltage: number; diameterM: number };
  /**
   * A nuclear pulse engine: its charge, its timing and its plate. The engine dimensions above are
   * then unused. With no yield given, the yield that gives the published thrust is worked out.
   */
  pulse?: { yieldKt?: number; massKg: number; standoffM: number; periodS: number; plateDiaM: number; thicknessM: number; travelM: number };
  /**
   * A magnetic pulse engine: the energy and mass of each pulse, how many a second, its nozzle's
   * diameter and its coils' current. The engine dimensions above are then unused.
   */
  magPulse?: { energyGJ: number; massKg: number; rate: number; nozzleDiaM: number; currentMA: number };
  published: Preset['published'];
}

/** The engine dimensions a beam thruster's entry does not use. */
const BEAM_SPEC = { propellant: 'xenon', pcBar: 100, of: 0, eps: 16, contraction: 1.7, lStar: 1, nozzleLenPct: 80, structural: 0.5 } as const;

const SPECS: Spec[] = [
  {
    id: 'merlin-1d',
    name: 'Merlin 1D',
    blurb: 'SpaceX Falcon 9 first-stage engine. A simple, sturdy kerolox workhorse.',
    propellant: 'kerolox', pcBar: 97, of: 2.36, eps: 16, contraction: 1.7, lStar: 1.1,
    nozzleLenPct: 80, structural: 0.6,
    published: { thrustKN: 845, atVacuum: false, ispSL: 282, ispVac: 311 },
  },
  {
    id: 'merlin-vac',
    name: 'Merlin Vacuum',
    blurb: 'Falcon 9 upper-stage engine. The huge nozzle only works properly in space.',
    propellant: 'kerolox', pcBar: 97, of: 2.36, eps: 165, contraction: 1.7, lStar: 1.1,
    nozzleLenPct: 85, structural: 0.6,
    published: { thrustKN: 981, atVacuum: true, ispVac: 348 },
  },
  {
    id: 'raptor-2',
    name: 'Raptor 2',
    blurb: 'SpaceX Starship engine. Methane-fuelled, with the highest chamber pressure ever flown.',
    propellant: 'methalox', pcBar: 300, of: 3.6, eps: 36, contraction: 1.75, lStar: 1.0,
    nozzleLenPct: 80, structural: 0.87,
    published: { thrustKN: 2260, atVacuum: false, ispSL: 327, ispVac: 350 },
  },
  {
    id: 'rs-25',
    name: 'RS-25',
    blurb: 'Space Shuttle main engine. Hydrogen-fuelled and very efficient from ground to orbit.',
    propellant: 'hydrolox', pcBar: 206, of: 6.03, eps: 69, contraction: 1.72, lStar: 0.9,
    nozzleLenPct: 80, structural: 0.72,
    published: { thrustKN: 1860, atVacuum: false, ispSL: 366, ispVac: 452 },
  },
  {
    id: 'rd-180',
    name: 'RD-180',
    blurb: 'Russian engine used on Atlas V: half an RD-170. One turbopump feeds two very high pressure chambers.',
    propellant: 'kerolox', pcBar: 257, of: 2.72, eps: 36.9, contraction: 1.6, lStar: 1.1,
    nozzleLenPct: 80, structural: 0.8, chambers: 2,
    published: { thrustKN: 3830, atVacuum: false, ispSL: 311, ispVac: 338 },
  },
  {
    id: 'rd-170',
    name: 'RD-170',
    blurb: 'Energia and Zenit booster engine, the most powerful liquid engine flown. One turbopump feeds four chambers; two are shown.',
    propellant: 'kerolox', pcBar: 245, of: 2.63, eps: 36.87, contraction: 1.6, lStar: 1.1,
    nozzleLenPct: 80, structural: 0.8, chambers: 4,
    published: { thrustKN: 7257, atVacuum: false, ispSL: 309, ispVac: 337 },
  },
  {
    id: 'f-1',
    name: 'F-1',
    blurb: 'Saturn V first-stage engine. Enormous, low pressure, and famous for combustion instability.',
    propellant: 'kerolox', pcBar: 70, of: 2.27, eps: 16, contraction: 1.12, lStar: 1.2,
    nozzleLenPct: 80, structural: 0.55,
    published: { thrustKN: 6770, atVacuum: false, ispSL: 263, ispVac: 304 },
  },
  {
    id: 'rl10b-2',
    name: 'RL10B-2',
    blurb: 'Delta IV upper-stage engine. Small and gentle, with a gigantic nozzle extension that slides into place in space.',
    propellant: 'hydrolox', pcBar: 44, of: 5.88, eps: 280, epsStowed: 130, contraction: 2.0, lStar: 0.9,
    nozzleLenPct: 90, structural: 0.4,
    published: { thrustKN: 110, atVacuum: true, ispVac: 465 },
  },
  {
    id: 'nerva',
    name: 'NERVA',
    blurb: '1960s nuclear thermal engine. A reactor heats hydrogen instead of burning it, for roughly twice the efficiency of any chemical engine.',
    propellant: 'ntr-hydrogen', pcBar: 38.6, of: 2360, eps: 100, contraction: 6.0, lStar: 1.3,
    nozzleLenPct: 80, structural: 0.4,
    published: { thrustKN: 246.7, atVacuum: true, ispVac: 841 },
  },
  {
    id: 'nswr',
    name: 'Nuclear salt water',
    blurb: "Robert Zubrin's 1991 concept, never built: uranium salt water fissions continuously in the nozzle, giving huge thrust and huge efficiency at once.",
    // No combustion chamber: a feed pipe barely wider than the throat opens straight into the nozzle.
    propellant: 'saltwater', pcBar: 100, of: 470000, eps: 40, contraction: 1.12, lStar: 4.0,
    nozzleLenPct: 80, structural: 0.5,
    published: { thrustKN: 12900, atVacuum: true, ispVac: 6730 },
  },
  {
    id: 'xrs-2200',
    name: 'XRS-2200 aerospike',
    blurb: 'Linear aerospike built for the X-33, test-fired but never flown. Twenty small thrust cells fire along a spike, and the outside air shapes the jet, so it suits every altitude.',
    // Dimensions are per thrust cell; the spike is cut off at about a third of its full length.
    propellant: 'hydrolox', pcBar: 58.9, of: 5.5, eps: 58, contraction: 2.0, lStar: 0.9,
    nozzleLenPct: 65, structural: 0.4, chambers: 20, exhaust: 'aerospike',
    published: { thrustKN: 917, atVacuum: false, ispSL: 338, ispVac: 428 },
  },
  {
    id: 'solid-booster',
    name: 'Solid booster',
    blurb: 'A generic strap-on solid rocket motor. Bright, smoky, and it cannot be throttled.',
    propellant: 'solid', pcBar: 60, of: 1, eps: 10, contraction: 3.0, lStar: 5,
    nozzleLenPct: 75, structural: 0.5,
    published: { thrustKN: 1200, atVacuum: false, ispSL: 240, ispVac: 265 },
  },
  {
    id: 'mr-502',
    name: 'MR-502 resistojet',
    blurb: 'Aerojet\u2019s hydrazine resistojet, in production since 1987 and flown on over 150 satellites, every Iridium among them. A heater takes hydrazine\u2019s own hot gas from about 230 s of efficiency to 300.',
    // "Up to 0.8 N thrust with up to 885 W at 303 s specific impulse" (Hoskins et al., "30 Years of
    // Electric Propulsion Flight Experience at Aerojet Rocketdyne", IEPC-2013-439). The chamber
    // pressure and nozzle are not given there: 4 bar and an area ratio of 100 are assumed.
    propellant: 'rj-hydrazine', pcBar: 4, of: 0, eps: 100, contraction: 5, lStar: 2,
    nozzleLenPct: 80, structural: 0.5, powerKW: 0.885,
    published: { thrustKN: 0.0008, atVacuum: true, ispVac: 303 },
  },
  {
    id: 'mr-510',
    name: 'MR-510 arcjet',
    blurb: 'Aerojet arcjet that keeps Lockheed Martin A2100 communications satellites on station. Two kilowatts of arc on hydrazine, for about twice the efficiency of a hydrazine thruster alone.',
    // "Over 585 s mission average specific impulse at 2 kW into each thruster" (Hoskins et al.,
    // IEPC-2013-439). Thrust: 222 to 258 mN at 585 to 615 s on 1.53 to 2.04 kW (L3Harris electric propulsion data
    // sheet; satcatalog.com gives the same thrust and Isp ranges). Taken here at the high-thrust end.
    // The chamber pressure and nozzle are not published: 4 bar and an area ratio of 100 are typical.
    propellant: 'aj-hydrazine', pcBar: 4, of: 0, eps: 100, contraction: 5, lStar: 2,
    nozzleLenPct: 80, structural: 0.5, powerKW: 2,
    published: { thrustKN: 0.000258, atVacuum: true, ispVac: 585 },
  },
  // Beam thrusters. Their thrust follows from their power and voltage, so nothing is sized to fit:
  // the figures below are the published ones, and the formula's constants (electric.ts) are set
  // once for all four.
  {
    id: 'nstar',
    name: 'NSTAR ion thruster',
    blurb: 'NASA gridded ion thruster that flew Deep Space 1 and took Dawn to Vesta and Ceres. Less push than the weight of a sheet of paper, kept up for years.',
    // 0.5 to 2.3 kW, 92 mN and over 3,100 s at full power (NASA NEXT/NSTAR comparison tables,
    // NTRS 20080010688; the Deep Space 1 report NTRS 20050237892 gives 92 mN and 2.9 mg/s). The
    // screen grid stands at about 1,090 V at full power. A 30 cm thruster.
    ...BEAM_SPEC, powerKW: 2.3, beam: { type: 'ion', voltage: 1100, diameterM: 0.3 },
    published: { thrustKN: 0.000092, atVacuum: true, ispVac: 3100 },
  },
  {
    id: 'next',
    name: 'NEXT ion thruster',
    blurb: 'NASA\u2019s successor to NSTAR, flown on the DART asteroid mission. Three times the power through grids only a little wider, at a higher voltage.',
    // 6.9 kW, 1,800 V and 3.52 A of beam at full power; 236 mN and 4,190 s; a 36 cm beam (NASA
    // NEXT long-duration test reports, NTRS 20130000079 and 20140016766).
    ...BEAM_SPEC, powerKW: 6.9, beam: { type: 'ion', voltage: 1800, diameterM: 0.36 },
    published: { thrustKN: 0.000236, atVacuum: true, ispVac: 4190 },
  },
  {
    id: 'spt-100',
    name: 'SPT-100 Hall thruster',
    blurb: 'Russian Hall thruster from Fakel, flying since 1994 and the most-flown of its kind. Its name is the width of its channel: 100 mm.',
    // 1,350 W at 300 V, 83 mN (80 mN in some tables), 1,600 s (the SPT-100 and Hall-effect
    // thruster articles on Wikipedia, from Fakel's figures).
    ...BEAM_SPEC, powerKW: 1.35, beam: { type: 'hall', voltage: 300, diameterM: 0.1 },
    published: { thrustKN: 0.000083, atVacuum: true, ispVac: 1600 },
  },
  {
    id: 'xr-5',
    name: 'XR-5 Hall thruster',
    blurb: 'Aerojet Rocketdyne\u2019s 4.5 kW Hall thruster, once called the BPT-4000. In 2010 it became the first American Hall thruster on a working satellite, and later rescued it by raising its orbit alone.',
    // The qualification thruster's measured performance (Welander et al., NASA/TM-2006-214453,
    // Table 2): at 4.5 kW, 254 mN and 2,150 s at 400 V, and 278 mN and 1,960 s at 300 V; at 3 kW,
    // 171 mN and 2,010 s at 400 V, and 190 mN and 1,840 s at 300 V. Taken here at 4.5 kW and
    // 400 V. The formula gives its thrust within 4% at all four points but reads its Isp 9 to 15%
    // low (docs/future-work.md). Its channel width is not in that paper or any source found: the
    // 170 mm here is an assumption, and only its heat gauge depends on it.
    ...BEAM_SPEC, powerKW: 4.5, beam: { type: 'hall', voltage: 400, diameterM: 0.17 },
    published: { thrustKN: 0.000254, atVacuum: true, ispVac: 2150 },
  },
  {
    id: 'princeton-mpd',
    name: 'Princeton benchmark MPD thruster',
    blurb: 'Princeton University\u2019s laboratory thruster, the most-measured of its kind. Twenty thousand amps through argon: three megawatts, and as much push as a small rocket engine. It only ever ran in pulses a thousandth of a second long.',
    // Choueiri and Ziemer, "Quasi-steady magnetoplasmadynamic thruster performance database",
    // J. Propulsion and Power, 2001: at 6 g/s of argon and 20 kA their fitted curves give 150 V,
    // 82.7 N and so 1,405 s. Anode 5.1 cm in radius at the throat and 9.3 cm at its lip.
    ...BEAM_SPEC, propellant: 'argon', powerKW: 3000, beam: { type: 'mpd', voltage: 150, diameterM: 0.19 },
    published: { thrustKN: 0.0827, atVacuum: true, ispVac: 1405 },
  },
  {
    id: 'vx-200',
    name: 'VX-200 (VASIMR)',
    blurb: 'Ad Astra Rocket Company\u2019s 200 kW test engine, run in a vacuum chamber in Houston from 2009. Thirty kilowatts of radio waves make the argon plasma and 170 more heat it. It has never flown.',
    // Longmier et al., J. Propulsion and Power, 2014: 72 +/- 6% thruster efficiency at 4,900 +/-
    // 300 s on argon at 200 kW of radio power; 30 kW to the first stage. The 5.8 N is what those
    // figures imply, and what secondary sources quote. The 550 here is the energy that gives its
    // ions that speed, and the 0.4 m its bore, which is an assumption: only the heat gauge uses it.
    ...BEAM_SPEC, propellant: 'argon', powerKW: 200, beam: { type: 'vasimr', voltage: 550, diameterM: 0.4 },
    published: { thrustKN: 0.0058, atVacuum: true, ispVac: 4900 },
  },
  // Nuclear pulse. General Atomic, "Nuclear Pulse Space Vehicle Study", GA-5009 Vol. III
  // (September 1964, NTRS 19770085619). 10 m module: effective thrust 3.5 MN, effective Isp
  // 1,850 s, pulse unit 141 kg of about a kiloton, one about every 0.86 s, set off 76 ft (23.2 m)
  // behind the plate. 20 m module: 16 MN, 3,150 s, 450 kg, one about every 0.87 s. The plates'
  // thickness and the absorbers' travel are not in the study and are assumptions (pulse.ts).
  {
    id: 'orion-10m',
    name: 'Orion 10 m',
    blurb: 'Project Orion, from General Atomic’s 1964 study for NASA: a kiloton charge every 0.86 seconds behind a 10 metre steel plate. It was to ride up on a Saturn V and start in orbit. The efficiency here counts the charge alone; the study’s 1,850 s also counts the oil and gas used with each one.',
    ...BEAM_SPEC, propellant: 'pulse-tungsten',
    pulse: { yieldKt: 1, massKg: 141, standoffM: 23.2, periodS: 0.86, plateDiaM: 10, thicknessM: 0.075, travelM: 13 },
    published: { thrustKN: 3500, atVacuum: true, ispVac: 1850 },
  },
  {
    id: 'orion-20m',
    name: 'Orion 20 m',
    blurb: 'The larger module of the same 1964 study: a 450 kg charge every 0.87 seconds behind a 20 metre plate, for sixteen meganewtons. The study read here does not give its charge’s yield or how far back it went off: the yield is the one that gives the published thrust, and the distance keeps the 10 metre module’s proportions.',
    // The standoff is an assumption: twice the 10 m module's, so the plate fills the same cone.
    ...BEAM_SPEC, propellant: 'pulse-tungsten',
    pulse: { massKg: 450, standoffM: 46.4, periodS: 0.87, plateDiaM: 20, thicknessM: 0.075, travelM: 15 },
    published: { thrustKN: 16000, atVacuum: true, ispVac: 3150 },
  },
  // Magnetic pulse (magPulse.ts). Mini-Mag Orion: Ewig and Andrews, AIAA 2003-4525, Table 1.
  // The mass of each pulse is not in the paper: 11.2 kg is what its thrust and efficiency imply.
  // The nozzle's 10 m is an assumption; its five coils carry 10 MA each.
  {
    id: 'mini-mag-orion',
    name: 'Mini-Mag Orion',
    blurb: 'Andrews Space’s 2003 design: a pellet of curium squeezed by a pulse of current until it goes off, once a second, inside a magnetic nozzle that turns the plasma into a jet. The paper gives 280 GJ a pulse but not the mass thrown: the 11.2 kg here is what its thrust and efficiency imply, so neither is a check on the model.',
    ...BEAM_SPEC, propellant: 'pellet-fission',
    magPulse: { energyGJ: 280, massKg: 11.2, rate: 1, nozzleDiaM: 10, currentMA: 50 },
    published: { thrustKN: 1100, atVacuum: true, ispVac: 10000 },
  },
  // Daedalus, first stage: British Interplanetary Society, 1978, at second hand (Atomic Rockets,
  // Wikipedia, a 2023 thesis): 7,540 kN, 10,600 km/s, 250 pellets a second of 2.84 g, 0.175 burnt.
  // A chamber of 50 m radius. The 27 MA is an assumption, with no source.
  {
    id: 'daedalus',
    name: 'Daedalus',
    blurb: 'The British Interplanetary Society’s 1978 starship, first stage: 250 pellets of deuterium and helium-3 a second, each lit by electron beams in a magnetic nozzle 100 metres across, to reach a tenth of the speed of light. Its figures here are at second hand, and the share of energy in the jet is fitted to them. The second stage is its own example.',
    ...BEAM_SPEC, propellant: 'pellet-fusion',
    magPulse: { energyGJ: 175, massKg: 0.00284, rate: 250, nozzleDiaM: 100, currentMA: 27 },
    published: { thrustKN: 7540, atVacuum: true, ispVac: 1080000 },
  },
  // Daedalus, second stage, at second hand (Wikipedia, Atomic Rockets): 663 kN, 9,210 km/s, 250
  // pellets a second, 0.133 of each burnt, an engine bell 40 m across. The pellet's 0.288 g is from
  // a 2023 thesis and agrees with thrust / speed / rate. Its energy is not fitted: it is 0.133 of
  // 0.288 g of deuterium and helium-3 at 3.53e14 J/kg. The 12 MA is an assumption, with no source.
  {
    id: 'daedalus-2',
    name: 'Daedalus stage 2',
    blurb: 'The second stage of the 1978 starship, which burns for nearly two years after the first is dropped: 250 pellets a second of a tenth the mass, in a magnetic nozzle 40 metres across. Its energy here is not fitted to its thrust: it is the 0.133 of each pellet the design burns, so the 0.5% by which it overshoots the published 663 kN is the one real check of this model. Figures at second hand; the coils’ 12 MA is an assumption.',
    ...BEAM_SPEC, propellant: 'pellet-fusion',
    magPulse: { energyGJ: 13.5, massKg: 0.000288, rate: 250, nozzleDiaM: 40, currentMA: 12 },
    published: { thrustKN: 663, atVacuum: true, ispVac: 939000 },
  },
  // The Fusion Driven Rocket: Slough and others, MSNW, NASA NIAC Phase I final report (2012),
  // Table 1 at a gain of 40: a 0.365 kg lithium liner, 2,435 s. Each pulse takes 2.92 MJ (hoops at
  // 4 km/s) and gives 40 times that, 117 MJ. The report gives no thrust: the 0.894 kN below is
  // this model's, at the one pulse in 9.7 s that its 300 kW of solar panels can drive. Its driver
  // coil is 1 m in radius; the 2 m nozzle and the 5 MA are assumptions.
  {
    id: 'fusion-driven-rocket',
    name: 'Fusion Driven Rocket',
    blurb: 'John Slough’s 2012 design for NASA: hoops of lithium crushed by magnets onto a small ball of fusion plasma, which turns them to a jet. One 365 g pulse every ten seconds, driven by 300 kW of solar panels, for a 90-day trip to Mars. The study gives the efficiency, 2,435 s, and this comes within half a percent of it with nothing fitted; it gives no thrust, so the thrust here is worked out. The nozzle’s size and current are assumptions.',
    ...BEAM_SPEC, propellant: 'pellet-liner',
    magPulse: { energyGJ: 0.117, massKg: 0.365, rate: 0.103, nozzleDiaM: 2, currentMA: 5 },
    published: { thrustKN: 0.894, atVacuum: true, ispVac: 2435 },
  },
  // The Z-pinch engine: Miernik and others, NASA Marshall, 2011 (NTRS 20120016553): 0.02 kg of
  // plasma with 1 GJ a pulse, 3,812 N s of push each, 10 Hz: 38 kN and 19,436 s. The share of
  // energy in the jet is fitted to that push. The 10 m nozzle and 4 MA are assumptions.
  {
    id: 'z-pinch',
    name: 'Z-pinch fusion engine',
    blurb: 'NASA Marshall’s 2011 design for a Mars ship: ten times a second, a huge current pinches a speck of deuterium and tritium inside a sheath of lithium until it fuses, and a magnetic nozzle of eight coils throws the 20 g of plasma out. The share of each pulse’s 1 GJ that reaches the jet is fitted to the paper’s own thrust, so this is no check of the model. The paper gives no nozzle size or coil current: the 10 m and 4 MA are assumptions.',
    ...BEAM_SPEC, propellant: 'pellet-zpinch',
    magPulse: { energyGJ: 1, massKg: 0.02, rate: 10, nozzleDiaM: 10, currentMA: 4 },
    published: { thrustKN: 38.12, atVacuum: true, ispVac: 19436 },
  },
  // VISTA: Orth, Lawrence Livermore, UCRL-TR-110500 (2003). Up to 7,500 MJ a capsule at up to
  // 30 Hz, about 50 g of hydrogen round each, 17.8 GW of jet power, a coil 13 m in radius carrying
  // 16.8 MA. The report gives no thrust: the 231 kN and 15,710 s below are what its jet power and
  // 50 g imply. It speaks of efficiencies "near 20,000 s", which is with less hydrogen.
  {
    id: 'vista',
    name: 'VISTA',
    blurb: 'Lawrence Livermore’s 2003 design for a ship to Mars and back in 145 days: thirty times a second a 5 MJ laser lights a capsule of deuterium and tritium wrapped in 50 g of hydrogen, and one great magnet coil 26 metres across turns the debris into a jet. Only about 8% of the fusion energy reaches the jet; the rest leaves as neutrons and X-rays. The report gives the jet’s power, 17.8 GW, but no thrust: the thrust and efficiency here follow from that and the 50 g.',
    ...BEAM_SPEC, propellant: 'pellet-laser',
    magPulse: { energyGJ: 7.5, massKg: 0.05, rate: 30, nozzleDiaM: 26, currentMA: 16.8 },
    published: { thrustKN: 231, atVacuum: true, ispVac: 15710 },
  },
  // Fission fragment rocket: Werka, NASA NIAC Phase I final report, 2012 (NTRS 20160010095).
  // 1,000 MW of fission, 43 N, 527,000 s, 0.008 g/s, 111 MW in the jet; 5.7 m across.
  {
    id: 'ffre',
    name: 'Fission fragment rocket',
    blurb: 'NASA’s 2012 study of a reactor that throws out the split atoms themselves, at 1.7% of the speed of light. A thousand megawatts of fission give 43 newtons, about the weight of a bag of shopping, for eight milligrams of uranium a second. Never built: its authors later dropped this shape, whose opening could not be both small enough to keep the reactor going and large enough to let the fragments out.',
    ...BEAM_SPEC, propellant: 'fission-dust', powerKW: 1000000, beam: { type: 'fragment', voltage: 1100, diameterM: 5.7 },
    published: { thrustKN: 0.043, atVacuum: true, ispVac: 527000 },
  },
  // Chapline, Dickson and Schnitzler, 1988 (OSTI 6868318): 10 GW, "approximately a million
  // seconds", half the fragments escaping, a core 1 m across in 3 m of heavy water. The paper
  // gives no thrust: the 918 N is what 45% of 10 GW at a million seconds implies.
  {
    id: 'ffre-disks',
    name: 'Fission fragment rocket (fuel disks)',
    blurb: 'Lawrence Livermore’s 1988 proposal, the first of its kind: a film of americium spun through a reactor core, with half the split atoms flying clear at 3.3% of the speed of light. Ten thousand megawatts and a million seconds. It gave no thrust; the 918 N here is what its figures imply. Never built.',
    ...BEAM_SPEC, propellant: 'fission-disks', powerKW: 10000000, beam: { type: 'fragment', voltage: 1100, diameterM: 7 },
    published: { thrustKN: 0.918, atVacuum: true, ispVac: 1000000 },
  },
];

const round = (v: number) => Math.round(v * 1e4) / 1e4;
/** An electric engine's dimensions are fractions of a millimetre, so they are kept to a thousandth of one. */
const fine = (v: number) => Math.round(v * 1e6) / 1e6;

/** Size the engine so the model reproduces the published thrust. Thrust is proportional to throat area. */
function build(s: Spec): Preset {
  if (s.beam) {
    // No chamber, throat or nozzle to shape: sanitize gives the dimensions it does not have.
    const config = sanitize({
      ...starterEngine(),
      presetId: s.id,
      energy: s.beam.type,
      exhaust: 'none',
      propellant: s.propellant,
      exitDia: s.beam.diameterM,
      powerKW: s.powerKW ?? 2,
      voltage: s.beam.voltage,
    });
    return { id: s.id, name: s.name, blurb: s.blurb, config, published: s.published };
  }
  if (s.pulse) {
    const withYield = (yieldKt: number) => sanitize({
      ...starterEngine(),
      presetId: s.id,
      energy: 'pulse',
      exhaust: 'none',
      propellant: s.propellant,
      exitDia: s.pulse!.plateDiaM,
      wall: s.pulse!.thicknessM,
      pulseYieldKt: yieldKt,
      pulseMassKg: s.pulse!.massKg,
      pulseStandoffM: s.pulse!.standoffM,
      pulseRate: 1 / s.pulse!.periodS,
      absorberTravelM: s.pulse!.travelM,
    });
    let config = withYield(s.pulse.yieldKt ?? 1);
    if (s.pulse.yieldKt === undefined) {
      // In a vacuum the kick goes as the square root of the yield, so the yield that gives the
      // published thrust follows from one trial. Kept to three figures, as the slider shows it.
      const trial = simulate(config, { altitudeKm: 100, throttle: 1 }).thrust;
      config = withYield(Number((((s.published.thrustKN * 1000) / trial) ** 2).toPrecision(3)));
    }
    return { id: s.id, name: s.name, blurb: s.blurb, config, published: s.published };
  }
  if (s.magPulse) {
    const config = sanitize({
      ...starterEngine(),
      presetId: s.id,
      energy: 'magpulse',
      exhaust: 'none',
      propellant: s.propellant,
      exitDia: s.magPulse.nozzleDiaM,
      pulseYieldKt: (s.magPulse.energyGJ * 1e9) / KT_J,
      pulseMassKg: s.magPulse.massKg,
      pulseRate: s.magPulse.rate,
      coilCurrentMA: s.magPulse.currentMA,
    });
    return { id: s.id, name: s.name, blurb: s.blurb, config, published: s.published };
  }
  const electric = s.powerKW !== undefined;
  const tidy = electric ? fine : round;
  const shape = (throatDia: number): EngineConfig => {
    const { chamberDia, chamberLen } = chamberShape(throatDia, s.contraction, s.lStar, PROPELLANTS[s.propellant].lStarRef);
    return {
      presetId: s.id,
      energy: PROPELLANTS[s.propellant].energy,
      exhaust: s.exhaust ?? (s.epsStowed ? 'deployable' : 'bell'),
      propellant: s.propellant,
      // What sanitize gives: the propellant's own fuel and oxidiser, or the first of each.
      fuel: PROPELLANTS[s.propellant].pair?.fuel ?? FUEL_IDS[0],
      oxidiser: PROPELLANTS[s.propellant].pair?.oxidiser ?? OXIDISER_IDS[0],
      chamberDia,
      chamberLen,
      throatDia: tidy(throatDia),
      exitDia: tidy(throatDia * Math.sqrt(s.eps)),
      nozzleLenPct: s.nozzleLenPct,
      wall: round(wallFor(s.pcBar, chamberDia, s.structural)),
      chamberPressureBar: s.pcBar,
      // Where the source has no mixture setting, the propellant's own figure stands.
      mixtureRatio: ENERGY_SOURCES[PROPELLANTS[s.propellant].energy].mixKind !== 'none' ? s.of : PROPELLANTS[s.propellant].ofDefault,
      scale: 1,
      chambers: s.chambers ?? 1,
      // Deployable extension: stock engines have it seated.
      extFixedDia: s.epsStowed ? round(throatDia * Math.sqrt(s.epsStowed)) : 0,
      extDeploy: 1,
      coneAngleDeg: 15,
      innerExitDia: 0,
      plugShare: 0.7,
      powerKW: s.powerKW ?? 2,
      voltage: 300,
      regenCooled: false,
      ...PULSE_DEFAULTS,
    };
  };
  const flight = { altitudeKm: s.published.atVacuum ? 100 : 0, throttle: 1 };
  if (electric) {
    // On a fixed power thrust does not simply go as throat area (more flow is cooler flow), but it
    // does rise with it, so the throat that gives the published thrust is searched for.
    const target = s.published.thrustKN * 1000;
    let lo = 0.0003;
    let hi = 0.01;
    for (let i = 0; i < 40; i++) {
      const mid = Math.sqrt(lo * hi);
      const r = simulate(sanitize(shape(mid)), flight);
      // Too little flow for the power overheats; too much will not boil.
      if (r.failure === 'meltdown' || (r.failure !== 'underpowered' && r.thrust < target)) lo = mid;
      else hi = mid;
    }
    return { id: s.id, name: s.name, blurb: s.blurb, config: sanitize(shape(Math.sqrt(lo * hi))), published: s.published };
  }
  const trial = simulate(shape(0.3), flight).thrust;
  const throatDia = 0.3 * Math.sqrt((s.published.thrustKN * 1000) / trial);
  return { id: s.id, name: s.name, blurb: s.blurb, config: shape(throatDia), published: s.published };
}

export const PRESETS: Preset[] = SPECS.map(build);

export function getPreset(id: string | null | undefined): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}
