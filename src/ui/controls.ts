import { RANGES, altitudeRange, rangesFor } from '../physics/engine';
import { WORLDS, WORLD_IDS, worldOf } from '../physics/worlds';
import { mixRange } from '../physics/gasSource';
import { fixedExitLimits } from '../physics/exhausts';
import { ENERGY_IDS, ENERGY_SOURCES, EXHAUSTS, EXHAUST_IDS, isBeam, isBodiless, isElectric, isMagPulse, isPulse, propellantsFor } from '../physics/parts';
import { KT_J } from '../physics/pulse';
import { PROPELLANTS } from '../physics/propellants';
import type { EngineConfig, EnergyId, ExhaustId, FlightState, PropellantId, WorldId } from '../physics/types';
import { FUELS, FUEL_IDS, NO_OXIDISER, OXIDISERS, OXIDISER_IDS, type Ingredient } from '../physics/chem/ingredients';
import { simulate } from '../physics/engine';
import type { AppState, Store } from '../state/store';
import { AEROSPIKE_DIMS, COOLING_TIPS, COUNT_COPY, TIPS } from './copy';
import { partDescription, partEffect } from './partEffect';

interface SliderSpec {
  id: string;
  label: string;
  tip: string;
  /** Spread the slider's range evenly by ratio rather than by difference */
  log?: boolean | ((s: AppState) => boolean);
  /**
   * The size of one step of the setting. The slider then runs over the range itself in steps of
   * this size, so an arrow key always moves it; without one (or where it returns null) it runs
   * over a thousand positions.
   */
  step?(s: AppState): number | null;
  range(s: AppState): { min: number; max: number };
  get(s: AppState): number;
  set(v: number): void;
  format(v: number, s: AppState): string;
  disabled?(s: AppState): boolean;
  /** Label and tooltip that depend on the engine (overrides `label` and `tip`) */
  describe?(s: AppState): { label: string; tip: string };
  /** Hide the slider, and take it out of the layout, for engines it does not apply to */
  hidden?(s: AppState): boolean;
  /**
   * Spread the track by a power of its position, so the low end of the range gets most of the
   * travel. Altitude uses it: nearly all the air is in the first tens of its hundred kilometres.
   */
  curve?: number;
  /** Marks under the track, each at a value of the setting; they may change with the engine or where it is */
  ticks?(s: AppState): { at: number; label: string }[];
  /** The setting a typed figure stands for, where the reading is not simply in proportion to it */
  parse?(typed: number, s: AppState): number;
}

/** How far along its track (0 to 1) a curved slider sits at a value. */
export function curvePosition(v: number, range: { min: number; max: number }, curve: number): number {
  const f = (v - range.min) / (range.max - range.min);
  return Math.pow(Math.min(1, Math.max(0, f)), 1 / curve);
}

/** The value a curved slider stands for at a position along its track (0 to 1). */
export function curveValue(f: number, range: { min: number; max: number }, curve: number): number {
  return range.min + (range.max - range.min) * Math.pow(Math.min(1, Math.max(0, f)), curve);
}

/** The sliders that shape the nozzle, which each exhaust type shows or leaves out. */
const SHAPE_SLIDERS = ['exitDia', 'extFixedDia', 'nozzleLenPct', 'coneAngleDeg', 'innerExitDia', 'plugShare'] as const;
type ShapeSlider = (typeof SHAPE_SLIDERS)[number];

/** The shape sliders this engine's exhaust type shows, in panel order. */
export function shapeSlidersShown(config: EngineConfig): ShapeSlider[] {
  const type = EXHAUSTS[config.exhaust];
  // The fixed nozzle's size goes with an extension rather than with a shape of wall.
  return SHAPE_SLIDERS.filter((id) => (id === 'extFixedDia' ? type.extension : type.sliders[id]));
}

/** The rule that hides a shape slider from the panel: the one `shapeSlidersShown` states. */
export const shapeHidden = (id: ShapeSlider) => (s: AppState) => !shapeSlidersShown(s.config).includes(id);

/** Where a deployable bell's fixed nozzle may end, as `sanitize` keeps it. */
export function fixedExitRange(config: EngineConfig): { min: number; max: number } {
  const { min, max } = fixedExitLimits(config.throatDia, config.exitDia);
  return { min, max: Math.max(max, min * (1 + 1e-6)) };
}

/** Where the dual bell's kink may sit: between the throat and the exit, as `sanitize` keeps it. */
export function innerExitRange(config: EngineConfig): { min: number; max: number } {
  const min = 1.1 * config.throatDia;
  return { min, max: Math.max(0.95 * config.exitDia, min * (1 + 1e-6)) };
}

/** A menu that picks one of the engine's parts. */
interface SelectSpec {
  id: string;
  label: string;
  tip: string;
  /** Options with a `group` are listed under that heading */
  options(s: AppState): { value: string; label: string; tip?: string; group?: string }[];
  get(s: AppState): string;
  set(v: string): void;
  /** The physics' warnings about the part, always shown under the menu */
  warnings?(s: AppState): string;
  /** Hide the menu, and its note, for engines it does not apply to */
  hidden?(s: AppState): boolean;
}

/** A fuel or oxidiser as a menu option, under its group's heading. */
const ingredientOption = (i: Ingredient) => ({ value: i.id, label: i.name, tip: i.tip, group: i.group });

/** True when the gas comes from a fuel and an oxidiser picked by name (or an example's pair of them). */
const burnsPair = (s: AppState) => s.config.energy === 'combustion';
/** True when the solver works the gas out from the picked fuel and oxidiser. */
const calculatedBurn = (s: AppState) => burnsPair(s) && s.config.propellant === 'calculated';
/** True when a calculated engine has no oxidiser, so there is no mixture to set. */
const noOxidiser = (s: AppState) => calculatedBurn(s) && s.config.oxidiser === NO_OXIDISER;
/** The mixture slider is spread by ratio for a calculated pair whose range starts above zero. */
const mixLog = (s: AppState) => calculatedBurn(s) && mixRange(s.config).ofMin > 0;

/**
 * The warnings under the Propellant picker: for an engine with no oxidiser picker (a reactor, an
 * electric engine), the physics' warnings about its fluid. Cached, so cheap.
 */
export function propellantNote(s: AppState): string {
  return burnsPair(s) ? '' : simulate(s.config, s.flight).notes.join(' ');
}

/** True for an engine that runs on electrical power, which has a Power setting. */
export const powerShown = (s: AppState) => isElectric(s.config.energy);
/** False for an electric engine: nothing is mixed in one. */
export const mixtureShown = (s: AppState) => !isElectric(s.config.energy);
/** True for an engine that can be regeneratively cooled to some purpose: one with an arc. */
export const coolingShown = (s: AppState) => ENERGY_SOURCES[s.config.energy].regenRecovers !== undefined;
/** True for a beam thruster, which throws its atoms out with a voltage. */
export const voltageShown = (s: AppState) => isBeam(s.config.energy) && s.config.energy !== 'fragment';

/** The controls a beam thruster has no use for: it has no chamber, throat or nozzle, and one size, its diameter. */
const BEAM_HIDES = new Set(['exhaust', 'scale', 'chambers', 'chamberDia', 'chamberLen', 'throatDia', 'extFixedDia', 'nozzleLenPct', 'coneAngleDeg', 'innerExitDia', 'plugShare', 'chamberPressureBar', 'mixtureRatio']);
export const hiddenForBeam = (id: string) => BEAM_HIDES.has(id);
/** The controls a nuclear pulse engine has no use for: it has no chamber, throat or nozzle either, and nothing to pressurise or mix. */
const PULSE_HIDES = new Set([...BEAM_HIDES, 'cooling', 'fuel', 'oxidiser', 'powerKW', 'voltage']);
/** The controls only a pulse engine has: its charge, its timing, its plate's thickness and its absorbers. */
const PULSE_ONLY = new Set(['pulseYieldKt', 'pulseMassKg', 'pulseStandoffM', 'pulseRate', 'wall', 'absorberTravelM']);
/** True for a control an engine built round `energy` has no use for, whatever else may hide it. */
/** The controls a magnetic pulse engine has no use for: all those, and the plate engine's standoff, plate and absorbers. */
const MAGPULSE_HIDES = new Set([...PULSE_HIDES, 'pulseStandoffM', 'wall', 'absorberTravelM']);
export function hiddenFor(energy: EnergyId, id: string): boolean {
  if (isMagPulse(energy)) return MAGPULSE_HIDES.has(id);
  // Only a magnetic pulse engine has coils.
  if (id === 'coilCurrentMA') return true;
  if (isPulse(energy)) return PULSE_HIDES.has(id);
  return PULSE_ONLY.has(id) || (isBeam(energy) && BEAM_HIDES.has(id));
}

/** A charge's yield, in kilotons of TNT. */
export function formatYield(kt: number): string {
  return `${kt < 10 ? kt.toFixed(2) : kt.toFixed(1)} kt`;
}
/** How often the charges go off, both ways round. */
export function formatRate(perSecond: number): string {
  return `${perSecond.toFixed(2)} a second, one every ${(1 / perSecond).toFixed(2)} s`;
}
/** A steel pusher plate's thickness, and what a plate that thick and `diaM` across weighs. */
export function plateThicknessText(thicknessM: number, diaM: number): string {
  const tonnes = (7850 * (Math.PI / 4) * diaM ** 2 * thicknessM) / 1000;
  return `${(thicknessM * 100).toFixed(1)} cm, ${tonnes >= 10 ? Math.round(tonnes).toLocaleString('en-US') : tonnes.toFixed(1)} tonnes`;
}

const three = (v: number) => Number(v.toPrecision(3)).toLocaleString('en-US');
/** The energy of a magnetic pulse engine's pulse, which is kept in kilotons, in gigajoules. */
export function formatPulseEnergy(kt: number): string {
  const gj = (kt * KT_J) / 1e9;
  return gj < 1 ? `${three(gj * 1000)} MJ` : `${three(gj)} GJ`;
}
/** That energy as the slider sets it: a round figure of gigajoules, kept in kilotons. */
export function roundPulseEnergy(kt: number): number {
  return (Number(((kt * KT_J) / 1e9).toPrecision(3)) * 1e9) / KT_J;
}
/** What one pulse throws out, in the unit that suits it. */
export function formatPelletMass(kg: number): string {
  if (kg >= 1) return `${three(kg)} kg`;
  return kg >= 0.001 ? `${three(kg * 1000)} g` : `${three(kg * 1e6)} mg`;
}
/** How many pellets go off a second. */
export function formatPulseRate(perSecond: number): string {
  return `${three(perSecond)} a second`;
}
/** The current in a magnetic nozzle's coils. */
export function formatCoilCurrent(ma: number): string {
  return `${three(ma)} MA`;
}

/** A voltage, with a comma in the thousands. */
export function formatVoltage(v: number): string {
  return `${Math.round(v).toLocaleString('en-US')} V`;
}

/** True where the chamber pressure is spread by ratio: the small electric engines run at a few bar of a range that reaches 400. */
export const pressureLog = (s: AppState) => ENERGY_SOURCES[s.config.energy].kind === 'thermal';
/** A chamber pressure as the slider sets it: whole bars, or tenths below ten bar on a small electric engine. */
export function roundPressure(v: number, s: AppState): number {
  const step = pressureLog(s) && v < 10 ? 0.1 : 1;
  return Math.round(v / step) * step;
}

/** A nozzle width and its area ratio to the throat, in plain words. */
export function withRatio(dia: number, throatDia: number): string {
  return `${formatLength(dia)}, ratio ${((dia / throatDia) ** 2).toFixed(1)}`;
}

/** The altitude, saying so where it is above the air of the world the flight is on. */
export function formatAltitude(km: number, flight: Pick<FlightState, 'world'> = {}): string {
  return km >= worldOf(flight).vacuumKm ? `${km.toFixed(0)} km, vacuum` : `${km.toFixed(1)} km`;
}

/** Electrical power, in watts below a kilowatt. */
export function formatPower(kW: number): string {
  if (kW < 1) return `${Math.round(kW * 1000)} W`;
  if (kW >= 100000) return `${Math.round(kW / 1000).toLocaleString('en-US')} MW`;
  if (kW >= 1000) return `${(kW / 1000).toFixed(2)} MW`;
  if (kW >= 100) return `${Math.round(kW)} kW`;
  return kW < 10 ? `${kW.toFixed(2)} kW` : `${kW.toFixed(1)} kW`;
}

/** What the voltage slider is called on each beam thruster: an arc's volts and a VASIMR's ion energy are not a grid's. */
export function voltageCopy(energy: EnergyId): { label: string; tip: string } {
  if (energy === 'vasimr') return { label: 'Ion energy', tip: TIPS.ionEnergy };
  return energy === 'mpd' ? { label: 'Arc voltage', tip: TIPS.arcVoltage } : { label: 'Voltage', tip: TIPS.voltage };
}

/** The power slider's tip: only a resistojet or an arcjet has a heater or an arc to overheat. */
export function powerTip(energy: EnergyId): string {
  if (energy === 'mpd') return TIPS.powerMpd;
  if (energy === 'vasimr') return TIPS.powerVasimr;
  if (energy === 'fragment') return TIPS.powerFragment;
  return isBeam(energy) ? TIPS.powerBeam : TIPS.powerKW;
}

/** The throttle's tip: a beam thruster has no chamber pressure to lower. */
export function throttleTip(energy: EnergyId): string {
  if (isPulse(energy)) return TIPS.throttlePulse;
  if (isMagPulse(energy)) return TIPS.throttleMagPulse;
  if (energy === 'fragment') return TIPS.throttleFragment;
  return isBeam(energy) ? TIPS.throttleBeam : TIPS.throttle;
}

/** The family an energy source is listed under, as the engine picker groups its examples. */
export function energyGroup(id: EnergyId): string {
  if (id === 'combustion' || id === 'solid') return 'Chemical';
  // A fission fragment rocket is laid out like a beam thruster, but its power is a reactor's.
  if (id === 'fragment') return 'Nuclear';
  return isElectric(id) ? 'Electric' : 'Nuclear';
}

/**
 * The setting a typed figure stands for, taken in the unit the slider is showing: `shown` is the
 * slider's reading for `value`, so a figure typed beside "44.8 cm" is centimetres. Null when the
 * figure is not a number above zero, or the reading has no number to go by.
 */
export function scaleEntry(shown: string, typed: string, value: number): number | null {
  const first = (text: string) => {
    const m = text.replace(/,/g, '').match(/-?\d+(\.\d+)?/);
    return m ? Number(m[0]) : NaN;
  };
  const was = first(shown);
  const now = first(typed);
  if (!Number.isFinite(now) || now <= 0 || !Number.isFinite(was) || was <= 0 || !(value > 0)) return null;
  return (value * now) / was;
}

/** The heading over the sliders that size the engine: a beam thruster has no pressure to set. */
export function tuneTitle(energy: EnergyId): string {
  if (isPulse(energy)) return 'Charge and plate';
  if (isMagPulse(energy)) return 'Pellet and nozzle';
  return isBeam(energy) ? 'Size and power' : 'Size and pressure';
}

/** The voltage slider's step, V: an arc runs at tens of volts, so it is set to the volt. */
export function voltageStep(energy: EnergyId): number {
  return rangesFor(energy).voltage.min < 50 ? 1 : 10;
}

type MixKind = 'ratio' | 'temperature' | 'none' | 'power';

/**
 * The mixture setting a slider position stands for, in round numbers. Temperatures step by an amount
 * suited to their range: 10 K for a reactor core, 10,000 K for a fission plasma. A log-scaled ratio
 * keeps three significant figures, so its small fuel-rich end does not collapse onto a few values;
 * a linear one keeps hundredths.
 */
export function roundMixture(v: number, kind: MixKind, log: boolean, range: { ofMin: number; ofMax: number }): number {
  if (kind === 'temperature') {
    const step = Math.pow(10, Math.floor(Math.log10(range.ofMax - range.ofMin)) - 2);
    return Math.round(v / step) * step;
  }
  if (log && v > 0) return Number(v.toPrecision(3));
  return Math.round(v * 100) / 100;
}

/** The mixture slider's readout. Small ratios keep three significant figures. */
export function formatMixture(v: number, kind: MixKind, noOxidiser: boolean): string {
  if (kind === 'ratio') {
    if (noOxidiser) return 'nothing to mix with';
    return `${v >= 1 || v === 0 ? v.toFixed(2) : v.toPrecision(3)} : 1`;
  }
  return kind === 'temperature' ? `${Math.round(v).toLocaleString('en-US')} K` : 'fixed in the grain';
}

const STEPS = 1000;

export function formatLength(m: number): string {
  if (m >= 1) return `${m.toFixed(2)} m`;
  if (m >= 0.1) return `${(m * 100).toFixed(1)} cm`;
  if (m >= 0.01) return `${(m * 100).toFixed(2)} cm`;
  return `${(m * 1000).toFixed(2)} mm`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Builds the controls: the parts and the tuning sliders into the Build panel, and altitude and
 * throttle into the console under the picture. Returns a function that syncs them to the latest state.
 */
export function createControls(root: HTMLElement, flightRoot: HTMLElement, store: Store): (s: AppState) => void {
  const magPulse = () => isMagPulse(store.get().config.energy);
  const dim = (key: 'chamberDia' | 'chamberLen' | 'throatDia' | 'exitDia', label: string): SliderSpec => ({
    id: key,
    label,
    tip: TIPS[key],
    log: true,
    range: (s) => rangesFor(s.config.energy)[key],
    get: (s) => s.config[key],
    set: (v) => store.set({ config: { [key]: v } }),
    format: (v, s) => {
      // An aerospike's sliders size one thrust cell; its exit is the whole ring of cells.
      const shown = key === 'exitDia' && s.config.exhaust === 'aerospike' ? v * Math.sqrt(s.config.chambers) : v;
      if (isBodiless(s.config.energy)) return formatLength(v);
      return key === 'exitDia'
        ? withRatio(shown, s.config.throatDia * (shown / v))
        : formatLength(v);
    },
    describe: (s) =>
      key === 'exitDia' && isPulse(s.config.energy)
        ? { label: 'Plate diameter', tip: TIPS.plateDia }
        : key === 'exitDia' && isMagPulse(s.config.energy)
        ? { label: 'Nozzle diameter', tip: TIPS.nozzleDia }
        : key === 'exitDia' && s.config.energy === 'fragment'
        ? { label: 'Reactor diameter', tip: TIPS.fragmentDia }
        : key === 'exitDia' && isBeam(s.config.energy)
        ? { label: 'Thruster diameter', tip: TIPS.beamDia }
        : s.config.exhaust === 'aerospike' ? AEROSPIKE_DIMS[key] : { label, tip: TIPS[key] },
    // A beam thruster's diameter is kept in the exit diameter, and is its one size.
    hidden: key === 'exitDia' ? (s) => !isBodiless(s.config.energy) && shapeHidden('exitDia')(s) : undefined,
  });

  /**
   * One step of the mixture setting: a hundredth for a mixture ratio; for a temperature a round
   * number suited to its range, 10 K for a reactor core and 1,000 K for a fission reaction.
   */
  const mixStep = (s: AppState) => {
    const p = mixRange(s.config);
    const span = p.ofMax - p.ofMin;
    return ENERGY_SOURCES[s.config.energy].mixKind === 'temperature' && span > 0
      ? Math.pow(10, Math.floor(Math.log10(span)) - 2)
      : 0.01;
  };

  const groups: { title: string; titleFor?: (s: AppState) => string; place: 'parts' | 'tune' | 'flight'; selects?: SelectSpec[]; sliders: SliderSpec[] }[] = [
    {
      title: 'Parts',
      place: 'parts',
      selects: [
        {
          id: 'energy',
          label: 'Energy source',
          tip: TIPS.energy,
          options: () => ENERGY_IDS.map((id) => ({ value: id, label: ENERGY_SOURCES[id].name, tip: ENERGY_SOURCES[id].tip, group: energyGroup(id) })),
          get: (s) => s.config.energy,
          set: (v) => store.setEnergy(v as EnergyId),
        },
        {
          id: 'exhaust',
          label: 'Exhaust',
          tip: TIPS.exhaust,
          options: () => EXHAUST_IDS.map((id) => ({ value: id, label: EXHAUSTS[id].name, tip: EXHAUSTS[id].tip })),
          get: (s) => s.config.exhaust,
          set: (v) => store.setExhaust(v as ExhaustId),
        },
        {
          id: 'propellant',
          label: 'Propellant',
          tip: TIPS.propellant,
          // Only what this energy source can use.
          options: (s) => propellantsFor(s.config.energy).map((id) => ({ value: id, label: PROPELLANTS[id].name, tip: PROPELLANTS[id].tip })),
          get: (s) => s.config.propellant,
          set: (v) => store.set({ config: { propellant: v as PropellantId } }),
          warnings: propellantNote,
          // A combustion chamber picks its fuel and oxidiser separately instead.
          hidden: burnsPair,
        },
        {
          id: 'fuel',
          label: 'Fuel',
          tip: TIPS.fuel,
          options: () => FUEL_IDS.map((id) => ingredientOption(FUELS[id])),
          get: (s) => s.config.fuel,
          set: (v) => store.setFuel(v),
          hidden: (s) => !burnsPair(s),
        },
        {
          id: 'oxidiser',
          label: 'Oxidiser',
          tip: TIPS.oxidiser,
          options: () => OXIDISER_IDS.map((id) => ingredientOption(OXIDISERS[id])),
          get: (s) => s.config.oxidiser,
          set: (v) => store.setOxidiser(v),
          // The physics' warnings about this pair. The result is cached, so this costs nothing new.
          warnings: (s) => simulate(s.config, s.flight).notes.join(' '),
          hidden: (s) => !burnsPair(s),
        },
        {
          id: 'cooling',
          label: 'Cooling',
          tip: TIPS.cooling,
          options: () => [
            { value: 'radiation', label: 'Radiation', tip: COOLING_TIPS.radiation },
            { value: 'regenerative', label: 'Regenerative', tip: COOLING_TIPS.regenerative },
          ],
          get: (s) => (s.config.regenCooled ? 'regenerative' : 'radiation'),
          set: (v) => store.set({ config: { regenCooled: v === 'regenerative' } }),
          hidden: (s) => !coolingShown(s),
        },
      ],
      sliders: [],
    },
    {
      title: 'Size and pressure',
      titleFor: (s) => tuneTitle(s.config.energy),
      place: 'tune',
      sliders: [
        {
          id: 'scale',
          label: 'Engine scale',
          tip: TIPS.scale,
          log: true,
          range: () => RANGES.scale,
          get: (s) => s.config.scale,
          set: (v) => store.setScale(v),
          format: (v) => `× ${v.toFixed(2)}`,
        },
        {
          id: 'chambers',
          label: COUNT_COPY.chambers.label,
          tip: COUNT_COPY.chambers.tip,
          step: () => 1,
          range: (s) => (EXHAUSTS[s.config.exhaust].counts === 'cells' ? RANGES.cells : RANGES.chambers),
          get: (s) => s.config.chambers,
          set: (v) => store.set({ config: { chambers: Math.round(v) } }),
          format: (v) => String(Math.round(v)),
          describe: (s) => COUNT_COPY[EXHAUSTS[s.config.exhaust].counts],
        },
        dim('chamberDia', 'Chamber diameter'),
        dim('chamberLen', 'Chamber length'),
        dim('throatDia', 'Throat diameter'),
        // A nuclear pulse engine's charge and timing; its plate's diameter is the exit diameter below.
        {
          id: 'pulseYieldKt',
          label: 'Charge yield',
          tip: TIPS.pulseYieldKt,
          log: true,
          range: (s) => rangesFor(s.config.energy).pulseYieldKt,
          get: (s) => s.config.pulseYieldKt,
          set: (v) => store.set({ config: { pulseYieldKt: magPulse() ? roundPulseEnergy(v) : Number(v.toPrecision(3)) } }),
          format: (v, s) => (isMagPulse(s.config.energy) ? formatPulseEnergy(v) : formatYield(v)),
          describe: (s) => (isMagPulse(s.config.energy) ? { label: 'Energy per pulse', tip: TIPS.pulseEnergy } : { label: 'Charge yield', tip: TIPS.pulseYieldKt }),
        },
        {
          id: 'pulseMassKg',
          label: 'Charge mass',
          tip: TIPS.pulseMassKg,
          log: true,
          range: (s) => rangesFor(s.config.energy).pulseMassKg,
          get: (s) => s.config.pulseMassKg,
          set: (v) => store.set({ config: { pulseMassKg: magPulse() ? Number(v.toPrecision(3)) : Math.round(v) } }),
          format: (v, s) => (isMagPulse(s.config.energy) ? formatPelletMass(v) : `${Math.round(v).toLocaleString('en-US')} kg`),
          describe: (s) => (isMagPulse(s.config.energy) ? { label: 'Mass per pulse', tip: TIPS.pelletMass } : { label: 'Charge mass', tip: TIPS.pulseMassKg }),
        },
        {
          id: 'pulseStandoffM',
          label: 'Standoff',
          tip: TIPS.pulseStandoffM,
          log: true,
          range: () => RANGES.pulseStandoffM,
          get: (s) => s.config.pulseStandoffM,
          set: (v) => store.set({ config: { pulseStandoffM: Math.round(v * 10) / 10 } }),
          format: (v) => `${v.toFixed(1)} m`,
        },
        {
          id: 'pulseRate',
          label: 'Pulses a second',
          tip: TIPS.pulseRate,
          // A magnetic pulse engine's runs from one every ten seconds to hundreds a second.
          log: (s) => isMagPulse(s.config.energy),
          range: (s) => rangesFor(s.config.energy).pulseRate,
          get: (s) => s.config.pulseRate,
          set: (v) => store.set({ config: { pulseRate: magPulse() ? Number(v.toPrecision(3)) : Math.round(v * 1000) / 1000 } }),
          format: (v, s) => (isMagPulse(s.config.energy) ? formatPulseRate(v) : formatRate(v)),
          describe: (s) => ({ label: 'Pulses a second', tip: isMagPulse(s.config.energy) ? TIPS.magPulseRate : TIPS.pulseRate }),
        },
        dim('exitDia', 'Exit diameter'),
        {
          id: 'coilCurrentMA',
          label: 'Coil current',
          tip: TIPS.coilCurrentMA,
          log: true,
          range: () => RANGES.coilCurrentMA,
          get: (s) => s.config.coilCurrentMA,
          set: (v) => store.set({ config: { coilCurrentMA: Number(v.toPrecision(3)) } }),
          format: (v) => formatCoilCurrent(v),
        },
        {
          id: 'wall',
          label: 'Plate thickness',
          tip: TIPS.plateThickness,
          log: true,
          range: (s) => rangesFor(s.config.energy).wall,
          get: (s) => s.config.wall,
          set: (v) => store.set({ config: { wall: Math.round(v * 1000) / 1000 } }),
          format: (v, s) => plateThicknessText(v, s.config.exitDia),
        },
        {
          id: 'absorberTravelM',
          label: 'Shock absorber travel',
          tip: TIPS.absorberTravelM,
          step: () => 0.1,
          range: () => RANGES.absorberTravelM,
          get: (s) => s.config.absorberTravelM,
          set: (v) => store.set({ config: { absorberTravelM: Math.round(v * 10) / 10 } }),
          format: (v) => `${v.toFixed(1)} m`,
        },
        {
          id: 'extFixedDia',
          label: 'Fixed nozzle exit',
          tip: TIPS.extFixedDia,
          log: true,
          range: (s) => fixedExitRange(s.config),
          get: (s) => s.config.extFixedDia,
          set: (v) => store.set({ config: { extFixedDia: v } }),
          format: (v, s) => withRatio(v, s.config.throatDia),
          hidden: shapeHidden('extFixedDia'),
        },
        {
          id: 'nozzleLenPct',
          label: 'Nozzle length',
          tip: TIPS.nozzleLenPct,
          step: () => 1,
          range: () => RANGES.nozzleLenPct,
          get: (s) => s.config.nozzleLenPct,
          set: (v) => store.set({ config: { nozzleLenPct: Math.round(v) } }),
          format: (v, s) =>
            s.config.exhaust === 'aerospike' ? `${Math.round(20 + (80 * (v - 60)) / 40)} % of a full spike` : `${Math.round(v)} %`,
          describe: (s) =>
            s.config.exhaust === 'aerospike'
              ? AEROSPIKE_DIMS.nozzleLenPct
              : { label: 'Nozzle length', tip: TIPS.nozzleLenPct },
          hidden: shapeHidden('nozzleLenPct'),
        },
        {
          id: 'coneAngleDeg',
          label: 'Cone half-angle',
          tip: TIPS.coneAngleDeg,
          step: () => 1,
          range: () => RANGES.coneAngleDeg,
          get: (s) => s.config.coneAngleDeg,
          set: (v) => store.set({ config: { coneAngleDeg: Math.round(v) } }),
          format: (v) => `${Math.round(v)}°`,
          hidden: shapeHidden('coneAngleDeg'),
        },
        {
          id: 'innerExitDia',
          label: 'Inner bell exit',
          tip: TIPS.innerExitDia,
          log: true,
          range: (s) => innerExitRange(s.config),
          get: (s) => s.config.innerExitDia,
          set: (v) => store.set({ config: { innerExitDia: v } }),
          format: (v, s) => withRatio(v, s.config.throatDia),
          hidden: shapeHidden('innerExitDia'),
        },
        {
          id: 'plugShare',
          label: 'Plug size',
          tip: TIPS.plugShare,
          step: () => 0.01,
          range: () => RANGES.plugShare,
          get: (s) => s.config.plugShare,
          set: (v) => store.set({ config: { plugShare: Math.round(v * 100) / 100 } }),
          format: (v) => `${Math.round(v * 100)} % of the wall's width`,
          hidden: shapeHidden('plugShare'),
        },
        {
          id: 'chamberPressureBar',
          label: 'Chamber pressure',
          tip: TIPS.chamberPressureBar,
          // Whole bars for an ordinary engine; spread by ratio over a thousand positions for a small
          // electric one, whose few bar would otherwise be a sliver at the end of the track.
          log: pressureLog,
          step: (s) => (pressureLog(s) ? null : 1),
          range: (s) => rangesFor(s.config.energy).chamberPressureBar,
          get: (s) => s.config.chamberPressureBar,
          set: (v) => store.set({ config: { chamberPressureBar: Number(roundPressure(v, store.get()).toFixed(1)) } }),
          format: (v, s) => (pressureLog(s) && v < 10 ? `${v.toFixed(1)} bar` : `${Math.round(v)} bar`),
        },
        {
          id: 'powerKW',
          label: 'Power',
          tip: TIPS.powerKW,
          log: true,
          range: (s) => rangesFor(s.config.energy).powerKW,
          get: (s) => s.config.powerKW,
          set: (v) => store.set({ config: { powerKW: Number(v.toPrecision(3)) } }),
          format: (v) => formatPower(v),
          describe: (s) => ({ label: 'Power', tip: powerTip(s.config.energy) }),
          hidden: (s) => !powerShown(s),
        },
        {
          id: 'voltage',
          label: 'Voltage',
          tip: TIPS.voltage,
          log: true,
          range: (s) => rangesFor(s.config.energy).voltage,
          get: (s) => s.config.voltage,
          set: (v) => {
            const step = voltageStep(store.get().config.energy);
            store.set({ config: { voltage: Math.round(v / step) * step } });
          },
          format: (v, s) => (s.config.energy === 'vasimr' ? `${Math.round(v).toLocaleString('en-US')} eV` : formatVoltage(v)),
          describe: (s) => voltageCopy(s.config.energy),
          hidden: (s) => !voltageShown(s),
        },
      ],
    },
    {
      title: 'Mixture',
      place: 'tune',
      sliders: [
        {
          id: 'mixtureRatio',
          label: 'Mixture ratio',
          tip: TIPS.mixtureRatio,
          // A burning pair's ratio can span a hundredfold, so it is spread by ratio over a thousand
          // positions; a tabled propellant or a temperature steps by its own size.
          log: mixLog,
          step: (s) => (mixLog(s) ? null : mixStep(s)),
          range: (s) => {
            const p = mixRange(s.config);
            return { min: p.ofMin, max: Math.max(p.ofMax, p.ofMin + 1e-6) };
          },
          get: (s) => s.config.mixtureRatio,
          set: (v) => {
            const s = store.get();
            const kind = ENERGY_SOURCES[s.config.energy].mixKind;
            store.set({ config: { mixtureRatio: roundMixture(v, kind, mixLog(s), mixRange(s.config)) } });
          },
          format: (v, s) => formatMixture(v, ENERGY_SOURCES[s.config.energy].mixKind, noOxidiser(s)),
          disabled: (s) => ENERGY_SOURCES[s.config.energy].mixKind === 'none' || noOxidiser(s),
          hidden: (s) => !mixtureShown(s),
          describe: (s) =>
            ENERGY_SOURCES[s.config.energy].mixLabel ??
            { label: 'Mixture ratio', tip: noOxidiser(s) ? TIPS.noMixture : TIPS.mixtureRatio },
        },
      ],
    },
    {
      title: 'Flight',
      place: 'flight',
      sliders: [
        {
          id: 'altitudeKm',
          label: 'Altitude',
          tip: TIPS.altitudeKm,
          range: (s) => altitudeRange(s.flight.world),
          get: (s) => s.flight.altitudeKm,
          set: (v) => store.set({ flight: { altitudeKm: Math.round(v * 10) / 10 } }),
          format: (v, s) => formatAltitude(v, s.flight),
          parse: (km) => km,
          curve: 2,
          ticks: (s) => worldOf(s.flight).marks,
        },
        {
          id: 'throttle',
          label: 'Throttle',
          tip: TIPS.throttle,
          step: () => 0.01,
          range: () => RANGES.throttle,
          get: (s) => s.flight.throttle,
          set: (v) => store.set({ flight: { throttle: Math.round(v * 100) / 100 } }),
          format: (v, s) =>
            ENERGY_SOURCES[s.config.energy].throttleable ? `${Math.round(v * 100)} %` : 'solids cannot throttle',
          disabled: (s) => !ENERGY_SOURCES[s.config.energy].throttleable,
          describe: (s) => ({ label: 'Throttle', tip: throttleTip(s.config.energy) }),
        },
      ],
    },
  ];

  const syncers: ((s: AppState) => void)[] = [];

  // The sliders that size and tune the engine sit folded away until asked for.
  const tune = el('details', 'tune');
  tune.append(el('summary', undefined, 'Tune the engine'));
  try {
    tune.open = localStorage.getItem('tune-open') === '1';
  } catch {
    // Storage can be blocked; the panel just starts folded.
  }
  tune.addEventListener('toggle', () => {
    try {
      localStorage.setItem('tune-open', tune.open ? '1' : '0');
    } catch {
      // Not remembered, then.
    }
  });

  for (const group of groups) {
    const box = el('section', `group ${group.place}`);
    const heading = el('h2', undefined, group.title);
    box.append(heading);
    const titleFor = group.titleFor;
    if (titleFor) {
      syncers.push((s) => {
        const title = titleFor(s);
        if (heading.textContent !== title) heading.textContent = title;
      });
    }
    for (const spec of group.selects ?? []) {
      const row = el('label', 'row');
      row.title = spec.tip;
      const head = el('span', 'row-head');
      head.append(el('span', 'name', spec.label));
      const select = el('select');
      select.id = spec.id;
      // Under each part: what it is doing to this engine now, always; what it is, only while it
      // is being picked (the row's tooltip carries it otherwise); and any warning, always.
      const effect = el('p', 'effect');
      const note = el('p', 'note');
      const warn = el('p', 'note warn');
      row.append(head, select, effect, note, warn);
      box.append(row);
      select.addEventListener('change', () => spec.set(select.value));
      // The menu is only rebuilt when what it offers changes, so it stays open while in use.
      let offered = '';
      syncers.push((s) => {
        const hide = (spec.hidden?.(s) ?? false) || hiddenFor(s.config.energy, spec.id);
        row.hidden = hide;
        if (hide) return;
        const options = spec.options(s);
        const key = options.map((o) => `${o.group ?? ''}:${o.value}`).join('|');
        if (key !== offered) {
          offered = key;
          // Options with a group go under its heading, the headings in the order they first appear.
          const loose: HTMLOptionElement[] = [];
          const headings = new Map<string, HTMLOptGroupElement>();
          for (const o of options) {
            const opt = el('option', undefined, o.label);
            opt.value = o.value;
            if (o.tip) opt.title = o.tip;
            if (!o.group) {
              loose.push(opt);
              continue;
            }
            let heading = headings.get(o.group);
            if (!heading) {
              heading = el('optgroup');
              heading.label = o.group;
              headings.set(o.group, heading);
            }
            heading.append(opt);
          }
          select.replaceChildren(...loose, ...headings.values());
        }
        if (select.value !== spec.get(s)) select.value = spec.get(s);
        const description = partDescription(spec.id, s);
        if (note.textContent !== description) note.textContent = description;
        const doing = partEffect(spec.id, s, simulate(s.config, s.flight));
        if (effect.textContent !== doing) effect.textContent = doing;
        const warning = spec.warnings?.(s) ?? '';
        if (warn.textContent !== warning) warn.textContent = warning;
      });
    }
    for (const spec of group.sliders) {
      const row = el('label', 'row');
      row.title = spec.tip;
      const head = el('span', 'row-head');
      const value = el('output');
      const name = el('span', 'name', spec.label);
      head.append(name, value);
      const input = el('input');
      input.type = 'range';
      input.id = spec.id;
      input.min = '0';
      input.max = String(STEPS);
      input.step = '1';
      row.append(head, input);
      if (spec.ticks && spec.curve) {
        const curve = spec.curve;
        const ticks = spec.ticks;
        const marks = el('span', 'ticks');
        marks.setAttribute('aria-hidden', 'true');
        row.append(marks);
        // Redrawn only when the marks or the range they sit on change (a different world).
        let drawn = '';
        syncers.push((s) => {
          const list = ticks(s);
          const range = spec.range(s);
          const key = `${range.max}|${list.map((t) => `${t.at}:${t.label}`).join('|')}`;
          if (key === drawn) return;
          drawn = key;
          marks.replaceChildren(
            ...list.map((t) => {
              const mark = el('span', 'tick', t.label);
              mark.style.setProperty('--at', String(curvePosition(t.at, range, curve)));
              return mark;
            }),
          );
        });
      }
      // The world the engine is on is picked beside the altitude it gives meaning to.
      if (spec.id === 'altitudeKm') {
        const world = el('select', 'world');
        world.id = 'world';
        world.title = TIPS.world;
        world.setAttribute('aria-label', 'World');
        for (const id of WORLD_IDS) {
          const opt = el('option', undefined, WORLDS[id].name);
          opt.value = id;
          opt.title = WORLDS[id].tip;
          world.append(opt);
        }
        world.addEventListener('change', () => store.set({ flight: { world: world.value as WorldId } }));
        // After the reading in the document, so that clicking the row does not land on the menu
        // (a label acts on the first control inside it); the stylesheet shows it between the two.
        value.after(world);
        syncers.push((s) => {
          const id = worldOf(s.flight).id;
          if (world.value !== id) world.value = id;
        });
      }
      box.append(row);

      const isLog = (s: AppState) => (typeof spec.log === 'function' ? spec.log(s) : (spec.log ?? false));
      const stepOf = (s: AppState) => spec.step?.(s) ?? null;
      const toValue = (pos: number, s: AppState) => {
        if (stepOf(s) !== null) return pos;
        const { min, max } = spec.range(s);
        const f = pos / STEPS;
        if (spec.curve) return curveValue(f, { min, max }, spec.curve);
        return isLog(s) ? min * Math.pow(max / min, f) : min + (max - min) * f;
      };
      const toPos = (v: number, s: AppState) => {
        if (stepOf(s) !== null) return v;
        const { min, max } = spec.range(s);
        if (spec.curve) return Math.round(curvePosition(v, { min, max }, spec.curve) * STEPS);
        const f = isLog(s) ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min);
        return Math.round(Math.min(1, Math.max(0, f)) * STEPS);
      };
      input.addEventListener('input', () => spec.set(toValue(Number(input.value), store.get())));

      // The figure can be typed: click it, type one in the unit shown, and press Enter.
      value.classList.add('typed');
      value.dataset.tip = 'Click to type a figure in.';
      value.addEventListener('click', (e) => {
        // Inside a label, a click would otherwise go to the slider.
        e.preventDefault();
        const s = store.get();
        if (spec.disabled?.(s) || row.querySelector('.entry')) return;
        const shown = value.textContent ?? '';
        const entry = el('input', 'entry');
        entry.type = 'text';
        entry.inputMode = 'decimal';
        entry.setAttribute('aria-label', `${name.textContent ?? spec.label}: type a figure`);
        entry.value = shown.replace(/,/g, '').match(/\d+(\.\d+)?/)?.[0] ?? '';
        entry.style.font = getComputedStyle(value).font;
        value.hidden = true;
        value.after(entry);
        entry.focus();
        entry.select();
        let done = false;
        const close = (commit: boolean) => {
          if (done) return;
          done = true;
          if (commit) {
            const now = store.get();
            const n = Number(entry.value.replace(/,/g, '').match(/\d+(\.\d+)?/)?.[0] ?? NaN);
            const v = spec.parse && Number.isFinite(n) ? spec.parse(n, now) : scaleEntry(shown, entry.value, spec.get(now));
            const { min, max } = spec.range(now);
            if (v !== null && Number.isFinite(v)) spec.set(Math.min(max, Math.max(min, v)));
          }
          entry.remove();
          value.hidden = false;
        };
        entry.addEventListener('keydown', (k) => {
          // Space is this box's own, and Escape leaves the setting as it was.
          k.stopPropagation();
          if (k.key === 'Enter') {
            close(true);
            input.focus();
          } else if (k.key === 'Escape') {
            close(false);
            input.focus();
          }
        });
        entry.addEventListener('click', (c) => c.stopPropagation());
        entry.addEventListener('blur', () => close(true));
      });
      syncers.push((s) => {
        const hide = (spec.hidden?.(s) ?? false) || hiddenFor(s.config.energy, spec.id);
        row.hidden = hide;
        if (hide) return;
        const v = spec.get(s);
        if (spec.step) {
          // The slider's own ends and step are the setting's, which change with the engine's parts;
          // where the setting has no step of its own, the slider is a thousand positions.
          const own = stepOf(s);
          const { min, max } = own !== null ? spec.range(s) : { min: 0, max: STEPS };
          const step = String(own ?? 1);
          if (input.min !== String(min)) input.min = String(min);
          if (input.max !== String(max)) input.max = String(max);
          if (input.step !== step) input.step = step;
        }
        const pos = String(toPos(v, s));
        if (Number(input.value) !== Number(pos)) input.value = pos;
        value.textContent = spec.format(v, s);
        const text = spec.describe?.(s);
        if (text) {
          name.textContent = text.label;
          row.title = text.tip;
        }
        // A slider is named by its label and read out in its own units, not as a bare number.
        if (input.getAttribute('aria-label') !== name.textContent) input.setAttribute('aria-label', name.textContent ?? spec.label);
        if (input.getAttribute('aria-valuetext') !== value.textContent) input.setAttribute('aria-valuetext', value.textContent ?? '');
        const off = spec.disabled?.(s) ?? false;
        input.disabled = off;
        row.classList.toggle('disabled', off);
      });
    }
    // A group with nothing to show (an electric engine has no mixture) is not shown at all.
    // Pushed after its rows' own syncers, so it reads what they have just decided.
    const rows = [...box.querySelectorAll<HTMLElement>('.row')];
    syncers.push(() => {
      box.hidden = rows.every((row) => row.hidden);
    });
    if (group.place === 'flight') flightRoot.append(box);
    else if (group.place === 'tune') tune.append(box);
    else root.append(box);
  }
  root.append(tune);

  const sync = (s: AppState) => syncers.forEach((fn) => fn(s));
  store.subscribe(sync);
  sync(store.get());
  return sync;
}
