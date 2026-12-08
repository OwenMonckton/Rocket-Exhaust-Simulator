import { jetLeftWall } from '../physics/exhausts';
import { destroys } from '../physics/limits';
import { ENERGY_SOURCES } from '../physics/parts';
import type { EnergyId, ExhaustId, ExpansionState, Failure, SimResult } from '../physics/types';

/** The two ways an arcjet's nozzle sheds its heat, as the Cooling picker describes them. */
export const COOLING_TIPS = {
  radiation: 'The nozzle glows its heat away. Simple, and what nearly every arcjet flown has done.',
  regenerative: 'The propellant runs round the hot nozzle on its way in and carries some of that heat back into the arc. A faster exhaust on the same power, from a more complicated engine that runs hotter.',
};

export const TIPS = {
  pulseYieldKt: 'The energy of each charge, in kilotons of TNT. A bigger charge kicks the plate harder: four times the yield is twice the kick. It also strikes the plate harder and heats it more.',
  pulseMassKg: 'The mass of each charge, most of it the slab of tungsten the blast turns to plasma and throws at the plate. A heavier charge kicks harder but throws its debris more slowly, so each kilogram does less.',
  pulseStandoffM: 'How far behind the plate each charge goes off. Further back, the debris has spread wider than the plate and some of it misses; closer in, all of it strikes, and strikes harder.',
  pulseRate: 'How often a charge goes off at full throttle. More often is more thrust and more heat in the plate. Less often lets the plate swing further between kicks.',
  plateDia: 'Width of the pusher plate. A wider plate catches more of the debris, until it catches all of it; wider still, it spreads the blow and the heat over more steel. It also weighs more.',
  plateThickness: 'Thickness of the steel pusher plate, and what it weighs. A thicker plate stands a harder blow, and being heavier is kicked more slowly, which is easier on the shock absorbers.',
  absorberTravelM: 'How far the plate can swing toward the ship before it strikes it. The plate swings further with a harder kick, a lighter plate, or longer between charges.',
  pulseEnergy: 'The energy each pellet releases, in gigajoules. More energy kicks harder: four times the energy is twice the kick. It also asks more of the magnetic field and heats the nozzle more. A pulse cannot release more than its mass holds: a gram of fusion fuel gives 353 GJ at most. Lithium hoops go as far as the NASA study does: 200 times the energy that crushes them.',
  pelletMass: 'Everything each pulse throws out: the pellet and whatever is packed round it to become the jet. More mass kicks harder but leaves more slowly, so each kilogram does less. Mini-Mag Orion’s 11.2 kg is nearly all plastic; its curium is a few tens of grams.',
  magPulseRate: 'How many pellets go off a second at full throttle. More is more thrust and more heat in the nozzle.',
  nozzleDia: 'Width of the magnetic nozzle. A wider one stores more energy in its field for the same current, so it can turn a bigger pulse, and it has more surface to glow its heat away.',
  coilCurrentMA: 'The current in the nozzle’s coils, all their turns added up, in millions of amps. The field’s energy goes as the square of it: twice the current turns four times the pulse.',
  throttleMagPulse: 'Run the engine below full thrust by setting the pellets off further apart. The nozzle heats less; each pulse asks the same of the field.',
  throttlePulse: 'Run the engine below full thrust by setting the charges off further apart. The plate then swings further between kicks, so the shock absorbers need more travel.',
  scale: 'Grows or shrinks the whole engine in proportion, walls included. Thrust grows with the square of size.',
  chamberDia: 'Width of the combustion chamber. Wider chambers strain the walls more and are prone to instability.',
  chamberLen: 'Length of the combustion chamber. Too short and the propellant leaves before it finishes burning.',
  throatDia: 'The narrowest point. A wider throat lets more propellant through, which means more thrust.',
  exitDia: 'Width of the nozzle exit. Bigger suits thin air and vacuum; smaller suits thick air near the ground.',
  nozzleLenPct: 'How long the bell is. Longer bells point the exhaust straighter for slightly better efficiency.',
  coneAngleDeg: "How steeply the cone's wall opens out. A wide cone is short and light, but the jet leaves it spread sideways, which wastes thrust. A narrow cone points the jet straighter, but it has to be longer and heavier.",
  innerExitDia: 'Width of the nozzle at the kink, where the short inner bell opens into the outer one. Near the ground only the inner bell works, so size it for the ground: the closer it is to the right size there, the less thrust is wasted low down.',
  plugShare: 'How much of the throat the plug fills. A bigger plug leaves a thinner ring further out: it adjusts better to the thick air near the ground, but its wide flat back drags more once the engine is in space.',
  powerKW: 'The electrical power the engine draws. More power heats the propellant further, for a faster exhaust, until the heater or the arc cannot take it.',
  voltage: 'The voltage that throws the charged atoms out. More volts means a faster exhaust and better efficiency, but on the same power fewer atoms can be thrown, so the thrust falls.',
  arcVoltage: 'The voltage across the arc. The current is the power divided by this, and the push goes with the current squared: fewer volts means far more push and a slower exhaust. Too many volts for the power and the exhaust outruns what the propellant can carry.',
  ionEnergy: 'The energy the second stage\u2019s radio waves give each ion, in electron-volts. More means a faster exhaust and better efficiency, but on the same power fewer ions can be heated, so the thrust falls.',
  beamDia: 'Width of the thruster\u2019s face. A wider thruster spreads the same power over more area, which keeps it further inside its limit. It does not change the thrust.',
  chamberPressureBar: 'How hard the engine is pushed. More pressure means more thrust, more heat and more stress.',
  energy: 'Where the engine gets its energy. Changing it rebuilds the chamber to suit, keeping the throat and nozzle.',
  exhaust: 'How the hot gas is turned into a jet. Changing it keeps the same total throat size, so as much propellant flows through.',
  propellant: 'What the engine pushes out of the nozzle. Each has its own efficiency, temperature and plume colour.',
  cooling: 'What becomes of the heat the nozzle soaks up from the arc.',
  fuel: 'What burns in the chamber. Changing it works the flame out afresh from the chemistry and sets the mixture ratio to suit.',
  oxidiser: 'What the fuel burns with. Changing it works the flame out afresh from the chemistry and sets the mixture ratio to suit.',
  mixtureRatio: 'Kilograms of oxidiser burned per kilogram of fuel. Lower is fuel-rich, higher is oxidiser-rich.',
  noMixture: 'There is no oxidiser, so there is nothing to mix the fuel with and no ratio to set. Pick an oxidiser to set one.',
  extFixedDia: 'Width of the fixed nozzle where it ends and the extension seats onto it. With the extension stowed this is all the nozzle the engine has, so a small one loses more thrust until the extension is down.',
  deploy: 'Slide the nozzle extension into place, or stow it. The longer nozzle is far more efficient in vacuum.',
  altitudeKm: 'How high the engine is. The air thins out as you climb, and each world\u2019s runs out at a different height.',
  world: 'The world the engine is on. Each has its own air: how hard it presses at the surface, and how high it reaches. Changing world keeps the engine and puts it on the surface.',
  throttle: 'Run the engine below full power by lowering chamber pressure.',
  throttleBeam: 'Run the thruster below full power by drawing less electrical power.',
  powerBeam: 'The electrical power the thruster draws. More power throws out more propellant at the same speed, for more thrust, and brings it nearer its limit.',
  powerMpd: 'The electrical power the thruster draws. On the same voltage, more power means more current, and the push goes with the current squared. It also means more waste heat in the electrodes.',
  powerFragment: 'The power of the reactor’s fission. More power splits more atoms, so more fragments leave at the same speed, for more thrust, and the fuel has more heat to shed.',
  throttleFragment: 'Run the reactor below full power.',
  fragmentDia: 'How wide the reactor is. A wider one spreads its fuel over more area, which can shed more heat, so it can run at more power.',
  powerVasimr: 'The electrical power the thruster draws. More power makes and heats more plasma, for more thrust at the same exhaust speed, and more waste heat to shed.',
  ascent: 'Fire the engine and climb from the ground to space over about 30 seconds.',
  descent: 'Fire the engine and come down from space to the ground over about 30 seconds.',
  overlay: 'Colour the gas inside the engine by how fast or how hot it is.',
};

/** Slider names and tips for an aerospike, whose dimensions describe one of its thrust cells. */
export const AEROSPIKE_DIMS = {
  chamberDia: {
    label: 'Thrust cell width',
    tip: 'Width of each small combustion chamber feeding the spike. Wider cells strain their walls more and are prone to instability.',
  },
  chamberLen: {
    label: 'Thrust cell length',
    tip: 'Length of each thrust cell. Too short and the propellant leaves before it finishes burning.',
  },
  throatDia: {
    label: 'Cell throat diameter',
    tip: 'The narrowest point of each thrust cell. Wider throats let more propellant through, which means more thrust.',
  },
  exitDia: {
    label: 'Engine exit diameter',
    tip: 'Width of the ring of thrust cells, which sets how far the gas can expand along the spike. Below the altitude it suits, the air squeezes the jet to fit, so it never over-expands.',
  },
  nozzleLenPct: {
    label: 'Spike length',
    tip: 'How much of a full-length spike is kept before it is cut off flat. The cut-off end costs only a little efficiency and saves a lot of weight.',
  },
};

/** Name and tip of the slider that sets how many chambers, or thrust cells, the engine has. */
export const COUNT_COPY = {
  chambers: {
    label: 'Chambers',
    tip: 'How many identical chambers share the engine. Thrust and propellant flow rise with each one.',
  },
  cells: {
    label: 'Thrust cells',
    tip: 'How many small chambers fire along the spike. Thrust and propellant flow rise with each one.',
  },
};

/** Tooltip for the figures worked out from the simulated gas. */
export const SIMULATED_TIP =
  'The same figure worked out from the simulated gas, and how far it is from the one above, which comes from a formula. Thrust is measured where the gas leaves the nozzle and propellant flow at the throat. It needs the engine firing with Engine gas set to Simulated, and Plume set to Simulated too while the jet has left the wall, torn off or held at a dual bell\'s kink. There is none for an aerospike, for a nuclear engine whose jet has left the wall, or with a nozzle extension partly seated.';

/** Tooltip for the simulated row on a nuclear pulse engine. */
export const SIMULATED_BLAST_TIP =
  "The push the simulated blast gave the plate, as thrust and efficiency, and how far each is from the figure above, which comes from a formula fitted to General Atomic's published thrust. In space the simulated push comes out about a tenth under the formula's, and it moves by a few percent with how closely the view is zoomed, because the grid is finer close in. In thick air it comes out far lower, and why is not yet known. It is measured once a blast, for the settings that blast went off with. There is none with Blast set to Drawn, when the next charge comes before the push is over, when the view changes or the tab is hidden during a blast, when the plate is too small in the view to measure (zoom in on the plate), or when the charge is too far from the plate for any view to show both finely enough.";

export const STATE_COPY: Record<ExpansionState, { label: string; text: string }> = {
  ideal: {
    label: 'Ideally expanded',
    text: 'Exhaust pressure matches the surrounding air. This nozzle is the right size for this altitude.',
  },
  over: {
    label: 'Over-expanded',
    text: 'The nozzle is too big for this altitude, so the surrounding air pinches the plume inward.',
  },
  under: {
    label: 'Under-expanded',
    text: 'The nozzle is too small for this altitude, so the plume balloons outward after leaving it.',
  },
  compensating: {
    label: 'Altitude compensating',
    text: 'Nothing but air holds in the outside of an aerospike jet, so the air squeezes it until the exhaust leaves at the outside pressure. A bell this size would be over-expanded here.',
  },
  separated: {
    label: 'Flow separation!',
    text: 'The nozzle is far too big for this altitude. The exhaust has torn away from the nozzle wall, wasting thrust.',
  },
  held: {
    label: 'Held at the kink',
    text: 'The big bell is too big for the air here, so the jet lets go of the wall at the kink, on purpose. Only the short inner bell is working, which wastes less thrust than a jet torn off a bell this size.',
  },
};

/** What the air does for an expansion-deflection nozzle too big for the altitude. */
const ED_COMPENSATING_TEXT =
  'The outside air reaches up into the hollow behind the plug, so the gas hugs the wall and leaves at the outside pressure. A plain bell this size would be over-expanded here.';

/** The same nozzle once its hollow has sealed while the bell is still too big for the altitude. */
const ED_SEALED_TEXT =
  'The chamber pressure is high enough here that the hollow behind the plug has sealed itself off from the outside air, so the nozzle runs as a plain bell this size would, less about a tenth of its thrust lost round the plug: too big for this altitude. The outside air reaches the hollow only on a lower-pressure engine.';

/** What the gas does as it leaves an engine with no nozzle, which can be in only these three states. */
const NO_NOZZLE_TEXT: Partial<Record<ExpansionState, string>> = {
  under: 'There is no nozzle, so the gas leaves the throat at well above the outside pressure and balloons outward.',
  ideal: 'There is no nozzle, but the chamber pressure is low enough that the gas leaves the throat at about the outside pressure.',
  over: 'There is no nozzle, but the chamber pressure is so low that the gas leaves the throat below the outside pressure, and the air pinches it inward.',
};

/**
 * The line under the "Nozzle exit vs outside air" state. A dual bell whose jet still has hold of
 * the wall says it fills the outer bell; an engine with no nozzle has its own words.
 */
export function expansionText(result: SimResult, exhaust: ExhaustId): string {
  if (exhaust === 'none' && NO_NOZZLE_TEXT[result.state]) return NO_NOZZLE_TEXT[result.state]!;
  if (exhaust === 'expansionDeflection' && result.state === 'compensating') return ED_COMPENSATING_TEXT;
  if (exhaust === 'expansionDeflection' && result.state === 'over') return ED_SEALED_TEXT;
  const text = STATE_COPY[result.state].text;
  return exhaust === 'dualBell' && !jetLeftWall(result.state) ? `${text} The jet fills the outer bell.` : text;
}

export const FAILURE_COPY: Record<Exclude<Failure, null>, { title: string; text: string }> = {
  burst: {
    title: 'Chamber burst',
    text: 'The chamber pressure was more than the walls could hold. Lower the chamber pressure or narrow the chamber. Growing the whole engine with Engine scale is safe, because the walls thicken with it.',
  },
  burnthrough: {
    title: 'Throat burn-through',
    text: 'The throat got too hot and melted through. Lower the chamber pressure or widen the throat. Small, high-pressure throats are the hardest to keep cool.',
  },
  meltdown: {
    title: 'Reactor core meltdown',
    text: 'The reactor core ran hotter than its fuel elements can take and they broke up. Lower the core temperature. Hotter propellant is more efficient, which is why real nuclear engines run so close to this limit.',
  },
  instability: {
    title: 'Combustion instability',
    text: 'The chamber is so wide that pressure waves built up inside it and shook the engine apart. Narrow the chamber or lower the chamber pressure.',
  },
  flameout: {
    title: 'Flame-out',
    text: 'The mixture is too cold to keep burning: there is so much more of one propellant than the other that the flame went out. The engine is unharmed. Move the mixture ratio back toward the middle of its range. Making ready with nothing changed goes back to the last setup that ran.',
  },
  inert: {
    title: 'Nothing to burn it with',
    text: 'This fuel cannot burn without an oxidiser, and it does not break down by itself, so the engine never lit. The engine is unharmed. Pick an oxidiser. Making ready with nothing changed goes back to the last setup that ran.',
  },
  detonation: {
    title: 'Detonation',
    text: 'One of these propellants explodes when it is pumped or jolted, and it went off in the engine instead of burning steadily. Pick a different fuel or oxidiser.',
  },
  underpowered: {
    title: 'Not enough power to boil the propellant',
    text: 'The electrical power could not turn this much propellant into gas, so the engine never started. The engine is unharmed. Raise the power, or pass less propellant by lowering the chamber pressure or narrowing the throat. Making ready with nothing changed goes back to the last setup that ran.',
  },
  noVacuum: {
    title: 'Needs a vacuum',
    text: 'This thruster makes a thin glow of charged gas and throws it out with a voltage, and that only works in a vacuum: in air the voltage simply arcs across. The thruster is unharmed. Take it up until the altitude reads vacuum and switch it on again. Real ones need an even harder vacuum than that.',
  },
  gridOverload: {
    title: 'Grids overloaded',
    text: 'The two grids can only pull so much current through each square centimetre, and this asked for more: the beam spread and struck the grids, and the thruster tripped off. It is unharmed. Raise the voltage, lower the power or widen the thruster.',
  },
  channelOverheat: {
    title: 'Channel overheated',
    text: 'The power that does not become thrust ends up heating the channel walls, and this was more than they can shed: the thruster tripped off. It is unharmed. Lower the power or widen the thruster.',
  },
  onset: {
    title: 'Onset: the arc starved',
    text: 'The current through this thruster has to be carried by its propellant, and at this exhaust speed there were too few atoms passing to carry it. That point is called onset. Past it the arc starved, went unsteady and began to eat the electrodes, so the thruster tripped off. It is unharmed. Lower the voltage, raise the power, or use a lighter propellant.',
  },
  plasmaOverheat: {
    title: 'Overheated',
    text: 'The power that does not become thrust ends up as heat in the thruster, and this was more than it can shed: it tripped off. It is unharmed. Lower the power or widen the thruster.',
  },
  backpressure: {
    title: 'The air is pressing back too hard',
    text: 'A nozzle only works while the chamber pushes well above the pressure outside, about twice it. Here the air outside is pressing back nearly as hard as the chamber pushes, so the gas cannot get up to speed in the throat. No figure for it here would be real, and the engine will not start. It is unharmed. Raise the chamber pressure or the throttle, or climb to where the air is thinner.',
  },
  plateShattered: {
    title: 'Pusher plate shattered',
    text: 'The blast struck the plate harder than its thickness could stand, and it broke up. Set the charge off further back, use a smaller charge, or make the plate thicker.',
  },
  plateBurnt: {
    title: 'Pusher plate burnt through',
    text: 'Each blast leaves a little heat in the plate, and the charges came faster than the plate could glow it away: it softened and gave way. Use a smaller charge, space the charges out, or use a plate wider than the cone of debris, which spreads the same heat thinner.',
  },
  absorberBottomed: {
    title: 'Shock absorbers bottomed out',
    text: 'The plate was kicked further than the shock absorbers can travel, and it struck the ship. Use a smaller charge or a heavier plate, give the absorbers more travel, or set the charges off closer together: the longer between them, the further the plate swings. In air the blast kicks far harder than in space.',
  },
  fieldBroken: {
    title: 'The field gave way',
    text: 'The plasma of each pulse pushed through the magnetic field instead of being turned by it, and struck the coils. Raise the coil current, widen the nozzle, or use less energy in each pulse. How much a field can turn is an assumption here.',
  },
  nozzleMelted: {
    title: 'Nozzle melted',
    text: 'A little of each pulse’s energy ends up as heat in the nozzle, and the pulses came faster than it could glow that away. Space the pulses out, use less energy in each, or widen the nozzle.',
  },
  igniterStarved: {
    title: 'Not enough power to light the pellets',
    text: 'Lighting each pellet takes energy the engine has to pick back up from its own jet, and these pellets give back too little: it never got going. The engine is unharmed. Put more energy in each pulse, or throw less mass with a fusion pellet, which takes less to light. Lithium hoops are driven by solar panels instead: pulse less often, or use lighter hoops. A Z-pinch takes 416 MJ a pinch from its coils, and a laser 83 MJ a shot: put more energy in each pulse.',
  },
  pelletOverdrawn: {
    title: 'More energy than the pellet holds',
    text: 'Each pulse is set to release more energy than the mass it throws could give if every atom of it burnt, so there is no such pellet and it never got going. The engine is unharmed. Throw more mass with each pulse, or ask less energy of it. For lithium hoops the limit is the highest gain the NASA study looks at.',
  },
  unsolved: {
    title: 'No answer',
    text: 'The chemistry would not settle for this mixture, so there is no way to say how the engine runs, and no figures are shown. Try a different mixture ratio or chamber pressure. Making ready with nothing changed goes back to the last setup that ran.',
  },
};

/**
 * Which of a settled engine's figures are real. Held shut by the air outside, none: no gas flows.
 * An MPD thruster past onset has a real push, from its current, but the exhaust speed and
 * efficiency worked out for it are ones no arc could reach, so only the thrust is.
 */
export function realFigures(result: SimResult): 'all' | 'thrust' | 'none' {
  if (result.failure === 'backpressure') return 'none';
  return result.failure === 'onset' ? 'thrust' : 'all';
}

/** False when the figures cannot be trusted at all: no solve settled, so none are shown. */
export function showsFigures(result: SimResult): boolean {
  return result.settled;
}

/** What the line under the limit bars says about a failure, when it is not the usual one. */
const FAILURE_NOTE: Partial<Record<Exclude<Failure, null>, string>> = {
  flameout: 'This mixture will not keep burning.',
  inert: 'Nothing here will burn.',
  detonation: 'A propellant here would explode in the engine.',
  unsolved: 'No figures: the chemistry would not settle.',
  underpowered: 'Not enough power to turn the propellant into gas.',
  backpressure: 'The air outside is pressing back too hard for this engine to start here.',
  noVacuum: 'This thruster only runs in a vacuum: take it up until the altitude reads vacuum.',
  gridOverload: 'Past its limit: the grids cannot pass this much current.',
  channelOverheat: 'Past its limit: the channel cannot shed this much heat.',
  onset: 'Past onset: too few atoms passing to carry the current.',
  plasmaOverheat: 'Past its limit: the thruster cannot shed this much heat.',
  plateShattered: 'Past its limit: the blast will shatter the plate.',
  plateBurnt: 'Past its limit: the plate cannot shed this much heat.',
  absorberBottomed: 'Past its limit: the plate will swing further than the absorbers can travel.',
  fieldBroken: 'Past its limit: the field cannot turn this much plasma.',
  nozzleMelted: 'Past its limit: the nozzle cannot shed this much heat.',
  igniterStarved: 'Each pellet gives back less than it takes to light it.',
  pelletOverdrawn: 'A pulse this light cannot hold this much energy.',
};

/** The line under the limit bars about the engine's failure, or '' when it has none. */
export function limitNote(result: SimResult): string {
  const f = result.failure;
  if (!showsFigures(result)) return (f && FAILURE_NOTE[f]) ?? FAILURE_NOTE.unsolved!;
  if (!f) return '';
  // A magnetic pulse engine is no thruster.
  if (f === 'igniterStarved' && result.magPulse?.pellet === 'pellet-liner') return 'Each pulse needs more power than the solar panels give.';
  if (f === 'noVacuum' && result.magPulse) return 'This engine only runs in a vacuum: take it up until the altitude reads vacuum.';
  return FAILURE_NOTE[f] ?? 'Past a limit: this engine will fail when fired.';
}

/** Plain names for what the exhaust is made of, keyed by the thermo data's species names. */
export const SPECIES_NAMES: Record<string, string> = {
  // Hydrogen, oxygen, carbon, nitrogen
  H2O: 'Steam',
  'H2O(L)': 'Liquid water',
  'H2O(cr)': 'Ice',
  H2: 'Hydrogen',
  H: 'Hydrogen atoms',
  O2: 'Oxygen',
  O: 'Oxygen atoms',
  OH: 'Hydroxyl (OH)',
  CO2: 'Carbon dioxide',
  CO: 'Carbon monoxide',
  'C(gr)': 'Soot',
  C3: 'Carbon vapour (C3)',
  CH4: 'Methane',
  'C10H8,naphthale': 'Naphthalene',
  N2: 'Nitrogen',
  NO: 'Nitric oxide',
  NH3: 'Ammonia',
  He: 'Helium',
  // Fluorine and chlorine
  HF: 'Hydrogen fluoride',
  H2F2: 'Paired hydrogen fluoride (H2F2)',
  H6F6: 'Hydrogen fluoride clusters (H6F6)',
  F: 'Fluorine atoms',
  F2: 'Fluorine',
  HCL: 'Hydrogen chloride',
  CL: 'Chlorine atoms',
  CL2: 'Chlorine',
  CLF: 'Chlorine monofluoride',
  CLF3: 'Chlorine trifluoride',
  CF: 'Carbon monofluoride (CF)',
  CF2: 'Carbon difluoride (CF2)',
  CF3: 'Trifluoromethyl (CF3)',
  CF4: 'Carbon tetrafluoride',
  CF3CL: 'Chlorotrifluoromethane (CF3Cl)',
  C2F2: 'Difluoroacetylene (C2F2)',
  COF2: 'Carbonyl fluoride',
  NF3: 'Nitrogen trifluoride',
  NOF: 'Nitrosyl fluoride',
  NOF3: 'Trifluoramine oxide (NOF3)',
  NO2F: 'Nitryl fluoride',
  'NH4CL(II)': 'Solid ammonium chloride',
  'NH4F(cr)': 'Solid ammonium fluoride',
  // Boron
  'B(b)': 'Solid boron',
  BO: 'Boron monoxide (BO)',
  B2O2: 'Diboron dioxide (B2O2)',
  B2O3: 'Boron oxide vapour',
  'B2O3(L)': 'Liquid boron oxide',
  'B2O3(cr)': 'Solid boron oxide',
  BOF: 'Boron oxyfluoride (BOF)',
  BF: 'Boron monofluoride (BF)',
  BF2: 'Boron difluoride (BF2)',
  BF3: 'Boron trifluoride',
  BF2CL: 'Boron chlorodifluoride (BF2Cl)',
  BF2OH: 'Difluoroboric acid (BF2OH)',
  'BN(cr)': 'Solid boron nitride',
  HBO: 'Oxoborane (HBO)',
  HBO2: 'Metaboric acid',
  'HBO2(L)': 'Liquid metaboric acid',
  'HBO2(cr)': 'Solid metaboric acid',
  // Aluminium
  'AL2O3(a)': 'Solid aluminium oxide',
  'AL2O3(L)': 'Liquid aluminium oxide',
  'AL(OH)3(a)': 'Solid aluminium hydroxide',
  'AL4C3(cr)': 'Solid aluminium carbide',
  ALF3: 'Aluminium fluoride',
  'ALF3(II)': 'Solid aluminium fluoride',
  ALF2CL: 'Aluminium chlorodifluoride (AlF2Cl)',
  // Beryllium
  Be: 'Beryllium vapour',
  'Be(OH)2': 'Beryllium hydroxide',
  Be2F4: 'Paired beryllium fluoride (Be2F4)',
  Be2O: 'Diberyllium oxide (Be2O)',
  Be2OF2: 'Beryllium oxyfluoride (Be2OF2)',
  'Be3N2(L)': 'Liquid beryllium nitride',
  Be3O3: 'Beryllium oxide rings (Be3O3)',
  Be4O4: 'Beryllium oxide rings (Be4O4)',
  BeCL2: 'Beryllium chloride',
  BeF: 'Beryllium monofluoride (BeF)',
  BeF2: 'Beryllium fluoride',
  'BeF2(a)': 'Solid beryllium fluoride',
  'BeO(L)': 'Liquid beryllium oxide',
  'BeO(a)': 'Solid beryllium oxide',
  'BeO(b)': 'Solid beryllium oxide',
  // Lithium
  Li: 'Lithium vapour',
  Li2: 'Paired lithium (Li2)',
  'Li2CO3(L)': 'Liquid lithium carbonate',
  'Li2CO3(cr)': 'Solid lithium carbonate',
  Li2F2: 'Paired lithium fluoride (Li2F2)',
  Li3F3: 'Lithium fluoride clusters (Li3F3)',
  Li2O: 'Lithium oxide',
  'Li2O(L)': 'Liquid lithium oxide',
  'Li2O(cr)': 'Solid lithium oxide',
  Li2O2H2: 'Paired lithium hydroxide (Li2O2H2)',
  LiCL: 'Lithium chloride',
  LiF: 'Lithium fluoride',
  'LiF(L)': 'Liquid lithium fluoride',
  'LiF(cr)': 'Solid lithium fluoride',
  LiNO3: 'Lithium nitrate',
  'LiNO3(L)': 'Liquid lithium nitrate',
  'LiNO3(cr)': 'Solid lithium nitrate',
  LiO: 'Lithium monoxide (LiO)',
  LiOH: 'Lithium hydroxide',
  'LiOH(cr)': 'Solid lithium hydroxide',
  // Found by sweeping every pair across its mixtures, and every liquid and solid in the data
  HCN: 'Hydrogen cyanide',
  AL: 'Aluminium vapour',
  CN: 'Cyano radical (CN)',
  'C2H2,acetylene': 'Acetylene',
  BO2: 'Boron dioxide (BO2)',
  H3B3O6: 'Metaboric acid rings (H3B3O6)',
  BHF2: 'Difluoroborane (BHF2)',
  B3O3F3: 'Boron oxyfluoride rings (B3O3F3)',
  BFCL2: 'Boron dichlorofluoride (BFCl2)',
  Li2CL2: 'Paired lithium chloride (Li2Cl2)',
  LiH: 'Lithium hydride',
  ALF: 'Aluminium monofluoride (AlF)',
  AL2O: 'Dialuminium oxide (Al2O)',
  ALCL3: 'Aluminium chloride',
  ALFCL2: 'Aluminium dichlorofluoride (AlFCl2)',
  BeO: 'Beryllium oxide vapour',
  BeOH: 'Beryllium monohydroxide (BeOH)',
  BeCL: 'Beryllium monochloride (BeCl)',
  'AL(cr)': 'Solid aluminium',
  'AL(L)': 'Liquid aluminium',
  ALCL: 'Aluminium monochloride (AlCl)',
  'ALCL3(cr)': 'Solid aluminium chloride',
  'ALCL3(L)': 'Liquid aluminium chloride',
  'ALF3(I)': 'Solid aluminium fluoride',
  'ALH3(a)': 'Solid aluminium hydride',
  'ALN(cr)': 'Solid aluminium nitride',
  'ALN(L)': 'Liquid aluminium nitride',
  'B(L)': 'Liquid boron',
  'BN(L)': 'Liquid boron nitride',
  'B3O3H3(cr)': 'Solid boroxine (B3O3H3)',
  'B4C(cr)': 'Solid boron carbide',
  'B4C(L)': 'Liquid boron carbide',
  'Be(a)': 'Solid beryllium',
  'Be(b)': 'Solid beryllium',
  'Be(L)': 'Liquid beryllium',
  'BeAL2O4(cr)': 'Solid beryllium aluminate',
  'BeAL2O4(L)': 'Liquid beryllium aluminate',
  'BeCO3(cr)': 'Solid beryllium carbonate',
  'BeCL2(a)': 'Solid beryllium chloride',
  'BeCL2(b)': 'Solid beryllium chloride',
  'BeCL2(L)': 'Liquid beryllium chloride',
  'BeF2(b)': 'Solid beryllium fluoride',
  'BeF2(L)': 'Liquid beryllium fluoride',
  'Be(OH)2(b)': 'Solid beryllium hydroxide',
  'Be2C(cr)': 'Solid beryllium carbide',
  'Be2C(L)': 'Liquid beryllium carbide',
  'Be3N2(a)': 'Solid beryllium nitride',
  'Be3N2(b)': 'Solid beryllium nitride',
  'H3BO3(cr)': 'Solid boric acid',
  'H3BO3(L)': 'Liquid boric acid',
  'Li(cr)': 'Solid lithium',
  'Li(L)': 'Liquid lithium',
  'LiALO2(cr)': 'Solid lithium aluminate',
  'LiALO2(L)': 'Liquid lithium aluminate',
  'LiBO2(cr)': 'Solid lithium metaborate',
  'LiBO2(L)': 'Liquid lithium metaborate',
  'LiCL(cr)': 'Solid lithium chloride',
  'LiCL(L)': 'Liquid lithium chloride',
  'LiH(cr)': 'Solid lithium hydride',
  'LiH(L)': 'Liquid lithium hydride',
  'LiNO2(II)': 'Solid lithium nitrite',
  'LiNO2(I)': 'Solid lithium nitrite',
  'LiNO2(L)': 'Liquid lithium nitrite',
  'LiOH(L)': 'Liquid lithium hydroxide',
  'Li2O2(cr)': 'Solid lithium peroxide',
  'Li3ALF6(IV)': 'Solid lithium hexafluoroaluminate',
  'Li3ALF6(III)': 'Solid lithium hexafluoroaluminate',
  'Li3ALF6(II)': 'Solid lithium hexafluoroaluminate',
  'Li3ALF6(I)': 'Solid lithium hexafluoroaluminate',
  'Li3ALF6(L)': 'Liquid lithium hexafluoroaluminate',
  'Li3N(cr)': 'Solid lithium nitride',
  'NH4CL(III)': 'Solid ammonium chloride',
  'NH4F(L)': 'Liquid ammonium fluoride',
};

/**
 * A plain name for an exhaust species, or its formula where there is none, tidied from the data's
 * spelling (AL and CL for Al and Cl, a comment after a comma) so that a miss reads as a formula.
 */
export function speciesName(name: string): string {
  if (Object.hasOwn(SPECIES_NAMES, name)) return SPECIES_NAMES[name];
  return name.split(',')[0].replace(/AL/g, 'Al').replace(/CL/g, 'Cl');
}

/** The exhaust as "Steam 63%, hydrogen 29% and more", a list in ordinary words; "and more" where some is too small to list. Never changes `exhaust`. */
export function exhaustLine(exhaust: readonly { name: string; share: number }[]): string {
  if (exhaust.length === 0) return '';
  // Species with the same plain name (two solid forms of one oxide) are one thing to the reader.
  const byName = new Map<string, number>();
  for (const { name, share } of exhaust) {
    const plain = speciesName(name);
    byName.set(plain, (byName.get(plain) ?? 0) + share);
  }
  const merged = [...byName].sort((a, b) => b[1] - a[1]);
  // A list in a sentence: only its first name keeps its capital.
  const parts = merged.map(([name, share], i) => `${i === 0 ? name : name.charAt(0).toLowerCase() + name.slice(1)} ${share < 0.005 ? '<1' : Math.round(share * 100)}%`);
  const listed = exhaust.reduce((sum, e) => sum + e.share, 0);
  return parts.join(', ') + (listed < 0.99 ? ' and more' : '');
}

/** Failure text, with wording specific to an energy source where the general wording would mislead. */
export function failureCopy(failure: Exclude<Failure, null>, energy: EnergyId): { title: string; text: string } {
  if (energy === 'saltwater' && failure === 'burnthrough') {
    return {
      title: 'Nozzle vaporised',
      text: 'The fission reaction ran hotter than the layer of water protecting the nozzle could take. Turn down the reaction temperature, lower the chamber pressure or widen the throat.',
    };
  }
  if (failure === 'noVacuum' && energy === 'mpd') {
    return {
      title: FAILURE_COPY.noVacuum.title,
      text: 'This thruster drives a huge current through a thin gas, and the current\u2019s own magnetism throws the gas out. That only works in a vacuum: in air there is far too much gas in the way, and the arc would only heat it. The thruster is unharmed. Take it up until the altitude reads vacuum and switch it on again.',
    };
  }
  if (failure === 'noVacuum' && energy === 'vasimr') {
    return {
      title: FAILURE_COPY.noVacuum.title,
      text: 'This thruster makes a thin plasma with radio waves and holds it off its walls with magnets. That only works in a vacuum: in air there is far too much gas for the radio waves to heat or the magnets to hold. The thruster is unharmed. Take it up until the altitude reads vacuum and switch it on again.',
    };
  }
  if (failure === 'noVacuum' && energy === 'fragment') {
    return {
      title: FAILURE_COPY.noVacuum.title,
      text: 'This engine’s exhaust is the fragments of split atoms, flying out of fuel spread so thin there is almost nothing in their way. That only works in a vacuum: air would stop the fragments within a few millimetres. The engine is unharmed. Take it up until the altitude reads vacuum and start it again.',
    };
  }
  if (failure === 'plasmaOverheat' && energy === 'fragment') {
    return {
      title: 'The fuel got too hot',
      text: 'Much of the reactor’s power ends up as heat in its fuel, the dust or the disks, which can only get rid of it by glowing. This was more than the fuel can radiate without boiling away, so the reactor shut itself down. It is unharmed. Lower the power or widen the reactor.',
    };
  }
  if (failure === 'noVacuum' && energy === 'magpulse') {
    return {
      title: FAILURE_COPY.noVacuum.title,
      text: 'This engine turns the plasma of each pellet with a magnetic field, and that only works in a vacuum: in air the blast would drive a fireball of air into the coils, which no field can turn. The engine is unharmed. Take it up until the altitude reads vacuum and fire it again.',
    };
  }
  if (failure === 'meltdown' && energy === 'resistojet') {
    return {
      title: 'Heater burnt out',
      text: 'The heater has to be hotter than the gas it heats, and this much power for this little propellant took it past what a heater survives. Lower the power, or pass more propellant by raising the chamber pressure or widening the throat.',
    };
  }
  if (failure === 'meltdown' && energy === 'arcjet') {
    return {
      title: 'Electrodes eroded',
      text: 'The arc ran so hot that it ate away the electrodes it strikes between. Lower the power, or pass more propellant by raising the chamber pressure or widening the throat.',
    };
  }
  if (failure === 'burnthrough' && ENERGY_SOURCES[energy].kind === 'thermal') {
    return {
      title: FAILURE_COPY.burnthrough.title,
      text: 'The throat got too hot and melted through. Lower the power or the chamber pressure, or widen the throat. Small, high-pressure throats are the hardest to keep cool.',
    };
  }
  if (failure === 'unsolved' && ENERGY_SOURCES[energy].kind === 'thermal') {
    return {
      title: FAILURE_COPY.unsolved.title,
      text: 'The chemistry of this propellant would not settle at this power, so there is no way to say how the engine runs, and no figures are shown. Try a different power or chamber pressure. Making ready with nothing changed goes back to the last setup that ran.',
    };
  }
  if (failure === 'unsolved' && ENERGY_SOURCES[energy].mixKind === 'temperature') {
    return {
      title: FAILURE_COPY.unsolved.title,
      text: 'The chemistry of this fluid would not settle at this temperature, so there is no way to say how the engine runs, and no figures are shown. Try a different temperature or chamber pressure. Making ready with nothing changed goes back to the last setup that ran.',
    };
  }
  return FAILURE_COPY[failure];
}

export const LIMIT_COPY = {
  structural: { label: 'Wall stress', tip: 'How close the chamber walls are to bursting from the pressure inside. On another world the air outside presses back and takes some of that load: a great deal on Venus, so an engine that holds at the surface there can burst as it climbs.' },
  heating: { label: 'Heat load', tip: 'How close the hottest part is to melting: the throat, or the reactor core in a nuclear thermal engine. Throat heat rises with chamber pressure and with smaller throats.' },
  instability: { label: 'Instability', tip: 'How close the chamber is to shaking itself apart. Rises with chamber width.' },
};

/** The same three gauges on a nuclear pulse engine, where they are about its plate and its shock absorbers. */
const PULSE_LIMIT_COPY = {
  structural: { label: 'Plate stress', tip: 'How close the blow of each blast is to breaking the plate. It rises with a bigger charge and a shorter standoff, and falls with a thicker plate. The plate’s strength is an assumption, set so the 1964 design runs at 60% of it.' },
  heating: { label: 'Plate heating', tip: 'How close the plate is to soaking up heat faster than it can glow it away. It rises with a bigger charge and with charges set off more often, and falls once the plate is wider than the cone of debris.' },
  instability: { label: 'Absorber travel', tip: 'How much of the shock absorbers’ travel the plate uses between one kick and the next. It rises with a harder kick, a lighter plate, and charges set further apart, which is what throttling down does. The plate never comes to rest: the absorbers slow it, send it back out, and the next blast meets it moving out at half the kick’s speed.' },
};

/** The same three gauges on a magnetic pulse engine: its field, its nozzle's heat and its igniter. */
const MAGPULSE_LIMIT_COPY = {
  structural: { label: 'Field', tip: 'How close the plasma of each pulse is to pushing through the magnetic field. It rises with the energy of each pulse, and falls with more coil current and a wider nozzle. How much a field can turn is an assumption, set so Mini-Mag Orion runs at 60% of it.' },
  heating: { label: 'Nozzle heating', tip: 'How close the nozzle is to soaking up heat faster than it can glow it away at 1,600 K. It rises with the energy of each pulse and with pulses more often, and falls with a wider nozzle. The share of each pulse it soaks up is an assumption, set so Daedalus’s runs at 1,500 K.' },
  instability: { label: 'Igniter power', tip: 'The energy it takes to light each pellet, against what the engine can pick back up from its own jet. It falls with more energy in each pulse, and a heavier fusion pellet takes more to light. That an engine can pick up a twentieth of its jet’s energy is an assumption. Lithium hoops are driven by solar panels instead: for them this is the panels’ power against 1 MW, the most the NASA study fits, and it rises with pulses more often and heavier hoops. A Z-pinch recharges from its nozzle’s coils: for it this is the 416 MJ each pinch takes against the energy the jet leaves behind, and that the coils can give all of that back is an assumption. A laser-lit capsule’s laser draws 83 MJ a shot: for it this is that against a tenth of the energy in its charged debris, the most VISTA’s report takes for power.' },
};

/** A limit gauge's name and tip, with wording specific to an energy source where the general wording would mislead. */
export function limitCopy(key: keyof typeof LIMIT_COPY, energy: EnergyId): { label: string; tip: string } {
  if (energy === 'pulse') return PULSE_LIMIT_COPY[key];
  if (energy === 'magpulse') return MAGPULSE_LIMIT_COPY[key];
  if (key === 'structural' && energy === 'ion') {
    return { label: 'Grid current', tip: 'How close the two grids are to the most current they can pull through. It rises with power and with a narrower thruster, and falls steeply as the voltage rises.' };
  }
  if (key === 'heating' && energy === 'hall') {
    return { label: 'Channel heat', tip: 'How close the channel walls are to the most waste heat they can shed. The power that does not become thrust ends up here. It rises with power and falls with a wider thruster.' };
  }
  if (key === 'structural' && energy === 'mpd') {
    return { label: 'Onset', tip: 'How close the exhaust is to the fastest this propellant can carry the current for, a point called onset. Past it the arc starves and eats the electrodes. It rises with the voltage and falls with more power; a lighter propellant allows a faster exhaust.' };
  }
  if (key === 'heating' && energy === 'mpd') {
    return { label: 'Electrode heat', tip: 'How close the electrodes are to the most waste heat they can shed. The power that does not become thrust ends up here. It rises with power and falls with a wider thruster.' };
  }
  if (key === 'heating' && energy === 'vasimr') {
    return { label: 'Wall heat', tip: 'How close the thruster is to the most waste heat it can shed. The magnets hold the plasma off the walls, but the power that does not become thrust still ends up as heat. It rises with power and falls with a wider thruster.' };
  }
  if (key === 'heating' && energy === 'fragment') {
    return { label: 'Fuel heat', tip: 'How close the fuel is to the most heat it can radiate without boiling away. The fragments that do not get out end up here: about 70% of the power with dust, 45% with disks. It rises with power and falls with a wider reactor.' };
  }
  if (key === 'heating' && energy === 'resistojet') {
    return { label: LIMIT_COPY.heating.label, tip: 'How close the hottest part is to failing: the heater, which must run hotter than the gas it heats, or the throat. Heat rises with power and falls with more propellant flow.' };
  }
  if (key === 'heating' && energy === 'arcjet') {
    return { label: LIMIT_COPY.heating.label, tip: 'How close the hottest part is to failing: the electrodes the arc strikes between, or the throat. Heat rises with power and falls with more propellant flow.' };
  }
  return LIMIT_COPY[key];
}

/**
 * What the button under a failure says. An engine torn open is rebuilt. One that went out or never
 * started is made ready: the button lights nothing, it clears the notice and re-arms the engine.
 */
export function restartLabel(_energy: EnergyId, failure: Exclude<Failure, null>): string {
  return destroys(failure) ? 'Rebuild engine' : 'Make ready again';
}
