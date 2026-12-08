import { createSpeaker, spokenLine } from './spoken';
import { BEAM_PROPELLANTS, fragmentFigures, isBeamPropellant } from '../physics/electric';
import { ENERGY_SOURCES } from '../physics/parts';
import { PROPELLANTS } from '../physics/propellants';
import type { EngineConfig, EnergyId, ExhaustId, Limits, PropellantId, SimResult, WorldId } from '../physics/types';
import type { SimulatedFigures } from '../render/simFigures';
import { colourNote } from '../physics/plumeLook';
import { FROZEN_RUN_LINE, pairLabel } from './runState';
import { worldOf, type World } from '../physics/worlds';
import { LIMIT_COPY, SIMULATED_BLAST_TIP, SIMULATED_TIP, STATE_COPY, expansionText, exhaustLine, limitCopy, limitNote, realFigures, showsFigures } from './copy';

export interface ReadoutInfo {
  result: SimResult;
  /** The engine's exhaust type, which the words under the nozzle state depend on */
  exhaust: ExhaustId;
  /** The engine's energy source, which some wording and the gauges shown depend on. Left out, a combustion chamber. */
  energy?: EnergyId;
  /** The engine's propellant, which names a beam thruster's beam. Left out, none is named. */
  propellant?: PropellantId;
  /** The engine itself, which a pulse engine's readings name the charge of. Left out, none is named. */
  config?: EngineConfig;
  /** The unmodified preset at the same altitude and throttle, when the engine has been changed */
  stock: SimResult | null;
  stockName: string | null;
  /** The same figures worked out from the simulated gas, when there are any */
  simulated: SimulatedFigures | null;
  /** Why there are none, in a few words */
  simulatedNote: string;
  /** The world the engine is on, which names the surface figure. Left out, Earth. */
  world?: WorldId;
  /** One line on whether the exhaust burns in this world's air; empty on Earth */
  airNote?: string;
  /** How far the engine has run up: 0 unlit, 1 at full power. Left out, the engine is taken as running. */
  fire?: number;
  /** True while a failure is showing and these are the engine's last live readings, held */
  frozen?: boolean;
}

/** The limit gauges an engine built round `energy` shows: nothing burns in an electric one, so it has no instability. */
export function gaugesFor(energy: EnergyId): (keyof Limits)[] {
  // A beam thruster has one limit: the current through its grids, or the heat of its channel.
  if (energy === 'ion') return ['structural'];
  if (energy === 'hall' || energy === 'vasimr' || energy === 'fragment') return ['heating'];
  // A pulse engine's three are its plate's stress, its plate's heating and its absorbers' travel.
  // A magnetic pulse engine's are its field, its nozzle's heat and its igniter.
  if (energy === 'pulse' || energy === 'magpulse') return ['structural', 'heating', 'instability'];
  return ENERGY_SOURCES[energy].kind ? ['structural', 'heating'] : ['structural', 'heating', 'instability'];
}

/** The rows of the panel an engine built round `energy` leaves out: a beam thruster has no hot gas, nozzle or sea-level figure. */
export function rowsHidden(energy: EnergyId): string[] {
  // A pulse engine has no nozzle or gas either, but it does run in air, after a fashion, and its blast is simulated.
  if (energy === 'pulse') return ['nozzleRow', 'pressRow'];
  // A magnetic pulse engine, like a beam thruster, does not run in air at all.
  const kind = ENERGY_SOURCES[energy].kind;
  return kind === 'beam' || kind === 'magpulse' ? ['ispBothRow', 'nozzleRow', 'pressRow', 'simRow'] : [];
}

/**
 * What a beam thruster's panel says where an engine's would talk of gas: how far it has run up,
 * its power and what becomes thrust, its voltage and beam current, the speed of its atoms, and
 * what its beam is made of and the colour that gives it.
 */
export function beamReadout(r: SimResult, propellant: PropellantId, fire: number, energy: EnergyId = 'ion'): Record<'run' | 'power' | 'volts' | 'temp' | 'tempLabel' | 'tempSub' | 'flowSub' | 'exhaust' | 'colour', string> {
  const e = r.electric;
  const name = PROPELLANTS[propellant]?.name ?? 'Xenon';
  const beam = BEAM_PROPELLANTS[isBeamPropellant(propellant) ? propellant : 'xenon'];
  return {
    run: fire <= 0 ? (r.failure === 'noVacuum' ? 'Will not light in air' : 'Forecast: the thruster is off') : fire < 1 ? 'Running up' : 'Running',
    power: e ? `${fmtWatts(e.power)} / ${fmtIntoThrust(e.thrustEfficiency)}` : '',
    volts: !e ? '' : energy === 'fragment'
      ? `${(fragmentFigures(isBeamPropellant(propellant) ? propellant : 'fission-dust').escape * 100).toFixed(1)}% get out, at ${((r.exitVelocity / 299792458) * 100).toFixed(1)}% of the speed of light`
      : energy === 'vasimr'
      ? `${Math.round(e.voltage ?? 0).toLocaleString('en-US')} eV for each ion`
      : `${Math.round(e.voltage ?? 0).toLocaleString('en-US')} V / ${fmtAmps(e.beamCurrent ?? 0)}`,
    temp: energy === 'fragment' ? `${Math.round(r.exitVelocity / 1000).toLocaleString('en-US')} km/s` : `${(r.exitVelocity / 1000).toFixed(1)} km/s`,
    tempLabel: 'Exhaust speed',
    tempSub: '',
    flowSub: '',
    exhaust: energy === 'fragment' ? 'Fission fragments' : energy === 'mpd' || energy === 'vasimr' ? `${name} plasma` : `${name} ions`,
    colour: energy === 'fragment' ? (propellant === 'fission-disks' ? 'Colour: the fragments are too thin to see. The glow is the hot rims of the disks.' : 'Colour: the fragments are too thin to see. The glow is the white-hot dust.') : `Colour: ${name.toLowerCase()} glowing ${beam.colourName}.`,
  };
}

/** A kick, in newton-seconds, in the unit that suits its size. */
export function fmtImpulse(ns: number): string {
  if (ns >= 1e9) return `${whole(ns / 1e6)} MN s`;
  if (ns >= 1e6) return `${Number((ns / 1e6).toPrecision(3))} MN s`;
  if (ns >= 1e3) return `${Number((ns / 1e3).toPrecision(3))} kN s`;
  return `${whole(ns)} N s`;
}

/**
 * What a pulse engine's panel says where an engine's would talk of gas: the kick of each pulse and
 * how fast it sets the plate moving, how much of that is the air's, how fast the debris travels and
 * how much of it strikes the plate, and how often a charge is spent.
 */
/** Why the plate is seen moving before a blast reaches it: said beside the kick, since the picture alone reads as a mistake. */
const PLATE_RETURNING = 'The plate is on its way back out when each blast turns it round';

export function pulseReadout(r: SimResult, cfg: Pick<EngineConfig, 'pulseMassKg'>): Record<'note' | 'pulse' | 'pulseSub' | 'temp' | 'tempLabel' | 'tempSub' | 'flowSub' | 'exhaust' | 'colour', string> {
  const p = r.pulse!;
  const airShare = p.impulse > 0 ? p.airImpulse / p.impulse : 0;
  return {
    pulse: `${fmtImpulse(p.impulse)} / ${p.kick < 10 ? p.kick.toFixed(1) : whole(p.kick)} m/s`,
    note: p.inAir ? `In air, ${Math.round(airShare * 100)}% of each kick comes from the blast: an estimate, good to a factor of two or three.` : '',
    pulseSub: p.inAir ? `${Math.round(airShare * 100)}% of it from the blast in the air: an estimate. ${PLATE_RETURNING}` : PLATE_RETURNING,
    temp: `${whole(p.debrisSpeed / 1000)} km/s / ${Math.round(p.caught * 100)}%`,
    tempLabel: 'Debris speed / share striking the plate',
    tempSub: '',
    flowSub: `one ${whole(cfg.pulseMassKg)} kg charge every ${p.periodS.toFixed(2)} s`,
    exhaust: p.inAir ? 'Tungsten plasma, and a fireball of air' : 'Tungsten plasma',
    colour: p.inAir ? 'Colour: air heated white, cooling through yellow.' : 'Colour: tungsten heated white, cooling to a pale blue.',
  };
}

const three = (v: number) => Number(v.toPrecision(3)).toLocaleString('en-US');
/** A figure with the prefix that suits its size: 72 MJ, 675 GW. */
export function fmtBig(v: number, unit: string): string {
  for (const [size, prefix] of [[1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k']] as const) {
    if (v >= size) return `${three(v / size)} ${prefix}${unit}`;
  }
  return `${three(v)} ${unit}`;
}

/**
 * What a magnetic pulse engine's panel says where an engine's would talk of gas: the kick of each
 * pulse, how fast its jet leaves and how much of the pulse's energy is in it, what it takes to
 * light each pellet, and how often one is spent.
 */
export function magPulseReadout(r: SimResult, cfg: Pick<EngineConfig, 'pulseMassKg' | 'propellant'>, fire: number): Record<'run' | 'pulse' | 'pulseLabel' | 'pulseTip' | 'temp' | 'tempLabel' | 'tempSub' | 'igniter' | 'flowSub' | 'exhaust' | 'colour', string> {
  const m = r.magPulse!;
  const mass = cfg.pulseMassKg >= 1 ? `${three(cfg.pulseMassKg)} kg` : cfg.pulseMassKg >= 0.001 ? `${three(cfg.pulseMassKg * 1000)} g` : `${three(cfg.pulseMassKg * 1e6)} mg`;
  return {
    run: fire <= 0 ? (r.failure === 'noVacuum' ? 'Will not light in air' : 'Forecast: the engine is unlit') : fire < 1 ? 'Running up' : 'Live readings',
    pulse: fmtImpulse(m.kick),
    pulseLabel: 'Each pulse',
    pulseTip: 'The push one pulse gives the engine through its magnetic field. The thrust above is these pushes averaged out.',
    temp: r.failure === 'pelletOverdrawn' ? 'no such pellet' : `${three(m.jetSpeed / 1000)} km/s / ${Math.round(m.jetShare * 100)}%`,
    tempLabel: 'Jet speed / share of energy in the jet',
    tempSub: '',
    igniter: `${fmtBig(m.igniterJ, 'J')} a pulse, ${fmtBig(m.igniterW, 'W')} on average`,
    flowSub: m.periodS >= 1 ? `one ${mass} pulse every ${three(m.periodS)} s` : `${three(1 / m.periodS)} pellets of ${mass} a second`,
    exhaust: cfg.propellant === 'pellet-liner' ? 'Plasma of lithium' : cfg.propellant === 'pellet-zpinch' ? 'Plasma of lithium and helium' : cfg.propellant === 'pellet-laser' ? 'Plasma of hydrogen' : cfg.propellant === 'pellet-fusion' ? 'Plasma of helium and hydrogen' : 'Plasma of plastic and curium',
    colour: 'Colour: plasma glowing a pale blue-white.',
  };
}

/** The name and tip of the row that reads out a beam thruster's voltage: an arc's and a VASIMR's are not a grid's. */
export function voltsRowCopy(energy: EnergyId): { label: string; tip: string } {
  if (energy === 'mpd') return { label: 'Arc voltage / current', tip: 'The voltage across the arc, and the current it drives through the propellant.' };
  if (energy === 'fragment') return { label: 'Fragments escaping', tip: 'The share of the reactor’s power that leaves in the fragments that get out of the back, and how fast they go. The rest of the fragments hit the fuel or the walls and end up as heat.' };
  if (energy === 'vasimr') return { label: 'Ion energy', tip: 'The energy the radio waves give each ion on its way out, in electron-volts.' };
  return { label: 'Voltage / beam current', tip: 'The voltage that throws the charged atoms out, and the current they carry away as a beam.' };
}

/** A limit gauge's figure. Ten times past a limit and more is not a measurement of anything, so it is not given as one. */
export function fmtGauge(share: number): string {
  const pct = Math.round(share * 100);
  return pct > 999 ? 'over 999%' : `${pct}%`;
}

const whole = (n: number) => Math.round(n).toLocaleString('en-US');
/** A time in seconds, as efficiency is given, with a comma in the thousands. */
export const fmtSeconds = (s: number) => `${whole(s)} s`;
/** A temperature, with a comma in the thousands. */
export const fmtKelvin = (k: number) => `${whole(k)} K`;

/** Thrust in the unit that suits its size: a number, a space and the unit. */
export function fmtThrust(n: number): string {
  if (n === 0) return '0 N';
  if (n < 0.1) return `${(n * 1000).toFixed(1)} mN`;
  if (n < 1) return `${(n * 1000).toFixed(0)} mN`;
  if (n < 10) return `${n.toFixed(2)} N`;
  if (n < 1000) return `${n.toFixed(0)} N`;
  const kn = n / 1000;
  if (kn >= 10000) return `${(kn / 1000).toFixed(2)} MN`;
  if (kn >= 100) return `${whole(kn)} kN`;
  return `${kn.toFixed(1)} kN`;
}

function fmtPressure(pa: number): string {
  const bar = pa / 1e5;
  if (bar === 0) return '0 bar';
  if (bar >= 0.1) return `${bar.toFixed(2)} bar`;
  if (bar >= 0.001) return `${(bar * 1000).toFixed(1)} mbar`;
  return `${(bar * 1000).toFixed(3)} mbar`;
}

/** The formula's figures a simulated figure's gap is taken against: its own blast's where it carries them, else the reading showing. */
export function simulatedAgainst(sim: SimulatedFigures, r: Pick<SimResult, 'thrust' | 'isp'>): { thrust: number; isp: number } {
  return sim.against ?? { thrust: r.thrust, isp: r.isp };
}

/** False for a pulse engine, whose flow is its charges and is not simulated. */
export function simulatedFlowShown(energy: EnergyId): boolean {
  return energy !== 'pulse';
}

/** A figure from the simulated gas, with how far it is from the formula's. */
function simulatedLine(text: string, simulated: number, formula: number): string {
  const pct = formula > 0 ? ((simulated - formula) / formula) * 100 : 0;
  const diff = Math.abs(pct) < 0.05 ? 'same' : `${pct > 0 ? '+' : '\u2212'}${Math.abs(pct).toFixed(1)}%`;
  return `${text} (${diff})`;
}

export function fmtFlow(kgs: number): string {
  if (kgs > 0 && kgs < 1e-7) return `${(kgs * 1e9).toFixed(1)} \u00b5g/s`;
  if (kgs < 1e-3) return `${(kgs * 1e6).toFixed(1)} mg/s`;
  if (kgs < 1) return `${(kgs * 1000).toFixed(2)} g/s`;
  return kgs >= 100 ? `${kgs.toFixed(0)} kg/s` : `${kgs.toFixed(1)} kg/s`;
}

/**
 * The two figures pinned under the picture on a phone, where the readings column has scrolled
 * away: thrust (run up with the engine, as the column has it) and efficiency. Dashes where no
 * figure would be real.
 */
export function glanceFor(r: SimResult, fire: number): { thrust: string; isp: string } {
  const real = showsFigures(r) ? realFigures(r) : 'none';
  if (real === 'none') return { thrust: '\u2014', isp: '\u2014' };
  const thrust = fire > 0 && fire < 1 ? r.thrust * fire : r.thrust;
  return { thrust: fmtThrust(thrust), isp: real === 'all' ? fmtSeconds(r.isp) : '\u2014' };
}

/**
 * What a thrust would hold up against gravity, in words. On Earth it is "tonnes of push", the
 * usual way of saying it; on another world it is the mass the same thrust would hold up there,
 * where things weigh less or more.
 */
export function fmtPush(n: number, world?: Pick<World, 'name' | 'gravity'>): string {
  const local = world && world.name !== 'Earth';
  const kg = n / (local ? world.gravity : 9.80665);
  const mass =
    kg >= 10000 ? `${(kg / 1000).toFixed(0)} tonnes`
    : kg >= 1000 ? `${(kg / 1000).toFixed(1)} tonnes`
    : kg >= 1 ? `${kg.toFixed(0)} kg`
    : kg >= 0.01 ? `${(kg * 1000).toFixed(0)} grams`
    : `${(kg * 1000).toFixed(1)} grams`;
  if (!local) return `${mass} of push`;
  return kg > 0 ? `holds up ${mass} on ${world.name}` : `holds up nothing on ${world.name}`;
}

/**
 * The share of the electrical power that ends up as thrust. Hydrazine brings heat of its own, so
 * on little power its jet carries more than the electricity supplied: that is said, not given as
 * a figure, which would be a ratio to almost nothing.
 */
export function fmtIntoThrust(share: number): string {
  return share > 1 ? 'over 100%' : `${(share * 100).toFixed(0)}%`;
}

function fmtWatts(w: number): string {
  if (w < 1000) return `${w.toFixed(0)} W`;
  if (w >= 1e8) return `${Math.round(w / 1e6).toLocaleString('en-US')} MW`;
  if (w >= 1e6) return `${(w / 1e6).toFixed(2)} MW`;
  // The same figures the power slider shows: whole kilowatts from a hundred up.
  if (w >= 1e5) return `${Math.round(w / 1000)} kW`;
  return w < 10000 ? `${(w / 1000).toFixed(2)} kW` : `${(w / 1000).toFixed(1)} kW`;
}

/** A current: to a hundredth of an amp for a beam of ions, in whole amps for an arc's thousands. */
function fmtAmps(a: number): string {
  return a < 100 ? `${a.toFixed(2)} A` : `${Math.round(a).toLocaleString('en-US')} A`;
}

/** How far a figure is from the stock engine's. Nothing, where the stock figure is nothing: a beam thruster in air. */
export function delta(now: number, stock: number): string {
  if (!(stock > 0)) return '';
  const pct = ((now - stock) / stock) * 100;
  if (Math.abs(pct) < 0.05) return 'same as stock';
  // Past ten times stock a percentage says nothing more.
  if (pct > 900) return 'over 10 times stock';
  return `${pct > 0 ? '+' : ''}${pct.toFixed(1)}% vs stock`;
}

const html = `
  <p class="sr-only" role="status" data-r="spoken"></p>
  <p class="run" data-r="run"></p>
  <div class="gauges" data-r="meters"></div>
  <div class="hero" title="The push the engine produces right now. Under it, the mass that push would hold up against gravity where the engine is: far more on Mars or Titan, where things weigh less.">
    <span class="k">Thrust</span>
    <span class="v"><span data-r="thrust"></span><small data-r="thrustUnit"></small></span><span class="d" data-r="thrustSub"></span>
  </div>
  <div class="pair">
    <div class="stat" title="Specific impulse: how much push you get per kilogram of propellant each second. Higher is more efficient.">
      <span class="k">Efficiency (Isp)</span><span class="v mid" data-r="isp"></span><span class="d" data-r="ispSub"></span>
    </div>
    <div class="stat" data-r="ispBothRow" title="Efficiency this engine would have on the ground, and in space.">
      <span class="k" data-r="pairLabel">Sea level / vacuum</span><span class="v small" data-r="ispBoth"></span><span class="d" data-r="ispBothSub"></span>
    </div>
  </div>
  <div class="stat nozzle" data-r="nozzleRow" title="Exhaust pressure at the nozzle exit compared with the surrounding air. The closer they match, the better the nozzle is working.">
    <span class="k">Nozzle</span>
    <span class="state" data-r="state" aria-live="polite"></span><span class="d" data-r="stateText"></span>
  </div>
  <div class="stat air" data-r="airRow" title="Whether anything in the exhaust burns when it meets the air of this world, worked out from the chemistry of the two mixed. It changes the flare round the plume, not the thrust.">
    <span class="k">Exhaust in this air</span><span class="d" data-r="air"></span>
  </div>
  <details class="more">
    <summary>Engineer's numbers</summary>
    <div class="stat" data-r="pressRow" title="Exhaust pressure at the nozzle exit compared with the surrounding air.">
      <span class="k">Nozzle exit vs outside air</span><span class="v small" data-r="press"></span>
    </div>
    <div class="stat" title="How much propellant the engine burns every second.">
      <span class="k">Propellant flow</span><span class="v small" data-r="flow"></span><span class="d" data-r="flowSub"></span>
    </div>
    <div class="stat" data-r="powerRow" title="The electrical power the engine is drawing, and the share of it that ends up as thrust. The rest leaves as heat. With hydrazine on little power it can be more than all of it, because hydrazine gives off heat of its own as it breaks down.">
      <span class="k">Power / into thrust</span><span class="v small" data-r="power"></span>
    </div>
    <div class="stat" data-r="voltsRow">
      <span class="k" data-r="voltsLabel">Voltage / beam current</span><span class="v small" data-r="volts"></span>
    </div>
    <div class="stat" data-r="pulseRow" title="The kick one blast gives the plate, and how fast that sets the plate moving toward the ship. The thrust above is these kicks averaged out by the shock absorbers, which push back steadily: the plate never comes to rest between blasts, and is moving back out at half the kick’s speed when the next one turns it round. In air the blast adds a great deal, and that part is an estimate, good to a factor of two or three.">
      <span class="k" data-r="pulseLabel">Each pulse / plate kick</span><span class="v small" data-r="pulse"></span><span class="d" data-r="pulseSub"></span>
    </div>
    <div class="stat" data-r="tempRow" title="Flame temperature inside the chamber, and how fast the exhaust leaves the nozzle.">
      <span class="k" data-r="tempLabel">Flame temp / exhaust speed</span><span class="v small" data-r="temp"></span><span class="d" data-r="tempSub"></span>
    </div>
    <div class="stat" data-r="simRow" title="${SIMULATED_TIP}">
      <span class="k">From the simulated gas</span>
      <span class="sim" data-r="thrustSim"></span>
      <span class="sim" data-r="ispSim"></span>
      <span class="sim" data-r="flowSim"></span>
    </div>
    <div class="stat exhaust" data-r="exhaustRow" title="What the exhaust is made of where it leaves the nozzle, as a share of its molecules, largest first.">
      <span class="k">Exhaust</span><span class="v small" data-r="exhaust"></span><span class="d" data-r="colour"></span>
    </div>
  </details>
`;

/** Where the redline starts on a limit gauge, as a share of the limit. */
const REDLINE = 0.85;

export function createReadouts(root: HTMLElement): (info: ReadoutInfo) => void {
  root.innerHTML = html;
  const get = (name: string) => root.querySelector<HTMLElement>(`[data-r="${name}"]`)!;
  const meters = get('meters');
  const meterEls = {} as Record<keyof Limits, { fill: HTMLElement; value: HTMLElement; box: HTMLElement; label: HTMLElement }>;
  for (const key of Object.keys(LIMIT_COPY) as (keyof Limits)[]) {
    const box = document.createElement('div');
    box.className = 'meter';
    box.title = LIMIT_COPY[key].tip;
    box.setAttribute('role', 'meter');
    box.setAttribute('aria-label', LIMIT_COPY[key].label);
    box.setAttribute('aria-valuemin', '0');
    box.setAttribute('aria-valuemax', '100');
    box.innerHTML = `<span class="k">${LIMIT_COPY[key].label}</span><span class="pct"></span><span class="bar"><span class="redline"></span><span class="fill"></span></span>`;
    box.style.setProperty('--redline', String(REDLINE));
    meters.append(box);
    meterEls[key] = { box, fill: box.querySelector('.fill')!, value: box.querySelector('.pct')!, label: box.querySelector('.k')! };
  }
  const notes = document.createElement('p');
  notes.className = 'notes';
  notes.dataset.r = 'notes';
  meters.append(notes);

  const set = (name: string, text: string) => {
    const node = get(name);
    if (node.textContent !== text) node.textContent = text;
  };

  const exhaustRow = get('exhaustRow');
  const airRow = get('airRow');
  const powerRow = get('powerRow');
  const dash = '—';
  const gasFigures = ['thrust', 'thrustSub', 'isp', 'ispSub', 'ispBoth', 'ispBothSub', 'flow', 'flowSub', 'temp', 'tempSub', 'press', 'state', 'stateText'];

  const voltsRow = get('voltsRow');
  const tempRow = get('tempRow');
  const pulseRow = get('pulseRow');
  const TEMP_TIP = tempRow.title;
  const PULSE_TIP = pulseRow.title;
  const simRow = get('simRow');
  const hideable = ['ispBothRow', 'nozzleRow', 'pressRow', 'simRow'];

  // The figures change many times a second, so a screen reader is not pointed at them. It is
  // given one sentence of them, once they have held still (src/ui/spoken.ts).
  const spoken = get('spoken');
  const speak = createSpeaker();
  const say = () => {
    const thrust = get('thrust').textContent ?? '';
    const line = spokenLine({
      run: get('run').textContent ?? '',
      thrust: thrust === dash ? '' : `${thrust} ${get('thrustUnit').textContent ?? ''}`.trim(),
      isp: get('isp').textContent ?? '',
      gauges: (Object.keys(meterEls) as (keyof Limits)[])
        .filter((key) => !meterEls[key].box.hidden)
        .map((key) => ({ label: meterEls[key].label.textContent ?? '', pct: parseInt(meterEls[key].value.textContent ?? '0', 10) || 0 })),
      notes: notes.textContent ?? '',
    });
    const now = speak(line, performance.now());
    if (now !== null) spoken.textContent = now;
  };

  return (info) => {
    paint(info);
    say();
  };

  function paint({ result: r, exhaust: exhaustId, energy = 'combustion', propellant, config, stock, stockName, simulated: sim, simulatedNote, fire = 1, frozen = false, world, airNote = '' }: ReadoutInfo): void {
    set('pairLabel', pairLabel(worldOf({ world })));
    const shown = gaugesFor(energy);
    const beam = ENERGY_SOURCES[energy].kind === 'beam' && propellant ? beamReadout(r, propellant, fire, energy) : null;
    const pulse = r.pulse && config ? pulseReadout(r, config) : null;
    const mag = r.magPulse && config ? magPulseReadout(r, config, fire) : null;
    pulseRow.hidden = !pulse && !mag;
    set('pulseLabel', mag ? mag.pulseLabel : 'Each pulse / plate kick');
    const pulseTip = mag ? mag.pulseTip : PULSE_TIP;
    if (pulseRow.title !== pulseTip) pulseRow.title = pulseTip;
    const hidden = rowsHidden(energy);
    for (const name of hideable) get(name).hidden = hidden.includes(name);
    const simTip = energy === 'pulse' ? SIMULATED_BLAST_TIP : SIMULATED_TIP;
    if (simRow.title !== simTip) simRow.title = simTip;
    voltsRow.hidden = !beam && !mag;
    if (mag) {
      set('voltsLabel', 'Igniter');
      const tip = 'The energy it takes to light each pellet, and that as a steady power. The engine has to pick it back up from its own jet.';
      if (voltsRow.title !== tip) voltsRow.title = tip;
    }
    if (beam) {
      const volts = voltsRowCopy(energy);
      set('voltsLabel', volts.label);
      if (voltsRow.title !== volts.tip) voltsRow.title = volts.tip;
    }
    // On another world, whether the exhaust burns in the air there: beside the nozzle, in plain view.
    set('air', airNote);
    airRow.hidden = airNote === '';
    const tempTip = mag ? 'How fast the jet leaves the magnetic nozzle, and how much of each pulse’s energy ends up in it. The rest leaves as radiation and particles the field cannot turn.' : pulse ? 'How fast the debris of each charge travels, and how much of it strikes the plate. The rest misses and is wasted.' : beam ? 'How fast the charged atoms leave the thruster.' : r.electric ? 'Temperature the gas is heated to, and how fast the exhaust leaves the nozzle.' : TEMP_TIP;
    if (tempRow.title !== tempTip) tempRow.title = tempTip;
    powerRow.hidden = !r.electric;
    set('tempLabel', r.electric ? 'Gas temp / exhaust speed' : 'Flame temp / exhaust speed');
    // Unlit, the figures are what the engine would do; they run up with it as it lights.
    root.dataset.run = frozen ? 'failed' : fire <= 0 ? 'unlit' : fire < 1 ? 'starting' : 'running';
    const exhaust = exhaustLine(r.exhaust);
    set('exhaust', exhaust);
    // What in that make-up is colouring the plume. Empty, like the make-up, for a hand-picked look.
    set('colour', colourNote(r.exhaust));
    exhaustRow.hidden = exhaust === '';
    if (beam) {
      // A beam has no make-up to list: it is its propellant, charged.
      set('exhaust', beam.exhaust);
      set('colour', beam.colour);
      exhaustRow.hidden = false;
    }

    // With no settled chemistry every figure from the gas would be made up, so none is shown.
    const figures = showsFigures(r);
    for (const key of Object.keys(meterEls) as (keyof Limits)[]) meterEls[key].box.hidden = !figures || !shown.includes(key);
    if (!figures) {
      for (const name of gasFigures) set(name, name.endsWith('Sub') || name === 'stateText' ? '' : dash);
      delete get('state').dataset.state;
      for (const name of ['thrustSim', 'ispSim', 'flowSim', 'power']) set(name, '');
      set('thrustUnit', '');
      set('run', '');
      set('notes', limitNote(r));
      return;
    }

    // While the engine runs up or down, the thrust shown is the share of full thrust it has reached.
    const thrustNow = fire > 0 && fire < 1 ? r.thrust * fire : r.thrust;
    const [thrustNumber, thrustUnit] = fmtThrust(thrustNow).split(' ');
    set('thrust', thrustNumber);
    set('thrustUnit', thrustUnit);
    // One line says what every figure below it is: a forecast for a cold engine, or readings from a lit one.
    set('run', fire <= 0 ? 'Forecast: the engine is unlit' : fire < 1 ? 'Running up' : 'Live readings');
    set('thrustSub', stock ? delta(r.thrust, stock.thrust) : fmtPush(thrustNow, worldOf({ world })));
    set('power', r.electric ? `${fmtWatts(r.electric.power)} / ${fmtIntoThrust(r.electric.thrustEfficiency)}` : '');
    set('isp', fmtSeconds(r.isp));
    set('ispSub', stock ? delta(r.isp, stock.isp) : stockName ? `stock ${stockName}` : 'custom engine');
    set('ispBoth', `${fmtSeconds(r.ispSeaLevel)} / ${fmtSeconds(r.ispVacuum)}`);
    set('ispBothSub', stock ? `stock ${fmtSeconds(stock.ispSeaLevel)} / ${fmtSeconds(stock.ispVacuum)}` : '');
    set('flow', fmtFlow(r.massFlow));
    // Each line is the figure from the gas and how far it is from the calculated one.
    const against = sim ? simulatedAgainst(sim, r) : null;
    set('thrustSim', sim && against ? `Thrust ${simulatedLine(fmtThrust(sim.thrust), sim.thrust, against.thrust)}` : `No figures yet: ${simulatedNote || 'nothing to measure'}`);
    set('ispSim', sim && against ? `Efficiency ${simulatedLine(fmtSeconds(sim.isp), sim.isp, against.isp)}` : '');
    set('flowSim', sim && simulatedFlowShown(energy) ? `Flow ${simulatedLine(fmtFlow(sim.massFlow), sim.massFlow, r.massFlow)}` : '');
    set('flowSub', stock ? delta(r.massFlow, stock.massFlow) : `chamber at ${(r.pc / 1e5).toFixed(r.pc < 1e6 ? 1 : 0)} bar`);
    set('temp', `${fmtKelvin(r.tc)} / ${(r.exitVelocity / 1000).toFixed(2)} km/s`);
    set('tempSub', `Mach ${r.exitMach.toFixed(1)} at the exit`);
    set('press', `${fmtPressure(r.pe)} vs ${fmtPressure(r.pa)}`);
    const state = get('state');
    set('state', STATE_COPY[r.state].label);
    state.dataset.state = r.state;
    set('stateText', expansionText(r, exhaustId));
    // Held in by the air outside, the nozzle is doing nothing to name.
    if (r.failure === 'backpressure') {
      set('state', 'No flow');
      state.dataset.state = 'separated';
      set('stateText', limitNote(r));
    }
    if (beam) {
      for (const name of ['run', 'power', 'temp', 'tempLabel', 'tempSub', 'flowSub'] as const) set(name, beam[name]);
      // An example that has been changed still says how far its flow is from stock.
      if (stock) set('flowSub', delta(r.massFlow, stock.massFlow));
    }
    set('volts', beam ? beam.volts : mag ? mag.igniter : '');
    if (mag) {
      for (const name of ['run', 'pulse', 'temp', 'tempLabel', 'tempSub', 'exhaust', 'colour'] as const) set(name, mag[name]);
      set('pulseSub', '');
      exhaustRow.hidden = false;
      set('flowSub', stock ? delta(r.massFlow, stock.massFlow) : mag.flowSub);
    }
    if (pulse) {
      for (const name of ['pulse', 'pulseSub', 'temp', 'tempLabel', 'tempSub', 'exhaust', 'colour'] as const) set(name, pulse[name]);
      exhaustRow.hidden = false;
      if (!stock) set('flowSub', pulse.flowSub);
    }
    if (frozen) set('run', FROZEN_RUN_LINE);
    // A figure the physics cannot stand behind is not shown as one (see realFigures).
    const real = realFigures(r);
    if (real !== 'all') {
      set('isp', dash);
      set('ispSub', real === 'thrust' ? 'Past onset: no arc could reach the speed worked out' : '');
      set('temp', dash);
      set('tempSub', '');
    }
    if (real === 'none') {
      for (const name of ['thrust', 'flow', 'press']) set(name, dash);
      // Here it does not run; in vacuum it would.
      set('ispBoth', `${dash} / ${fmtSeconds(r.ispVacuum)}`);
      for (const name of ['thrustUnit', 'thrustSub', 'flowSub', 'ispBothSub', 'thrustSim', 'ispSim', 'flowSim']) set(name, '');
    }

    for (const key of Object.keys(meterEls) as (keyof Limits)[]) {
      const v = r.limits[key];
      const m = meterEls[key];
      const { label, tip } = limitCopy(key, energy);
      if (m.box.title !== tip) m.box.title = tip;
      if (m.label.textContent !== label) {
        m.label.textContent = label;
        m.box.setAttribute('aria-label', label);
      }
      m.fill.style.width = `${Math.min(100, v * 100)}%`;
      m.value.textContent = fmtGauge(v);
      m.box.setAttribute('aria-valuenow', String(Math.round(Math.min(1, v) * 100)));
      m.box.dataset.level = v >= 1 ? 'red' : v >= REDLINE ? 'amber' : 'ok';
    }
    const msgs: string[] = [];
    // Held at the moment of failure, the line says what the figures are; otherwise it warns ahead.
    if (r.failure) msgs.push(frozen ? 'Past its limit: this is what broke it.' : limitNote(r));
    if (pulse?.note && !r.failure) msgs.push(pulse.note);
    if (r.shudder > 0 && !r.failure) msgs.push('The chamber is shuddering, close to combustion instability.');
    if (r.rough) msgs.push('Running rough: the mixture is at the edge of what will burn.');
    if (r.combustionEff < 0.95 && r.shudder === 0 && !r.rough) {
      msgs.push('Chamber too small: propellant is leaving before it finishes burning.');
    }
    const text = msgs.join(' ');
    if (notes.textContent !== text) notes.textContent = text;
  }
}
