// The lines under each part picker in the Build column: one saying what the part is doing to this
// engine now, from the physics, and the part's description, shown while it is being picked.
import { ENERGY_SOURCES, EXHAUSTS } from '../physics/parts';
import { FUELS } from '../physics/chem/ingredients';
import { PROPELLANTS } from '../physics/propellants';
import type { EngineConfig, FlightState, SimResult } from '../physics/types';
import { COOLING_TIPS, STATE_COPY, realFigures, showsFigures } from './copy';
import { formatPulseEnergy, formatPulseRate, formatYield } from './controls';

interface PartState {
  config: EngineConfig;
  flight: FlightState;
}

const kelvin = (t: number) => `${Math.round(t).toLocaleString('en-US')} K`;
const kilowatts = (w: number) =>
  w < 1000 ? `${Math.round(w)} W`
  : w < 10000 ? `${(w / 1000).toFixed(2)} kW`
  : w < 1e5 ? `${(w / 1000).toFixed(1)} kW`
  : w < 1e6 ? `${Math.round(w / 1000)} kW`
  : w < 1e8 ? `${(w / 1e6).toFixed(2)} MW`
  : `${Math.round(w / 1e6).toLocaleString('en-US')} MW`;

/**
 * What the part picked as `id` is doing to this engine now, in a few words from the physics:
 * how hot it runs, what the nozzle is doing here, how fast the exhaust leaves, at what mixture.
 * Empty where no figure would be real.
 */
export function partEffect(id: string, s: PartState, r: SimResult): string {
  // Nothing to say about gas that is not flowing: the air outside is holding it in.
  if (!showsFigures(r) || r.failure === 'backpressure') return '';
  const kind = ENERGY_SOURCES[s.config.energy].kind;
  switch (id) {
    case 'energy':
      if (r.magPulse) return `${formatPulseEnergy(s.config.pulseYieldKt)}, ${formatPulseRate(1 / r.magPulse.periodS)}`;
      if (r.pulse) return `${formatYield(s.config.pulseYieldKt)} every ${r.pulse.periodS.toFixed(2)} s`;
      if (s.config.energy === 'fragment') return `${kilowatts(r.electric!.power)} of fission`;
      if (s.config.energy === 'vasimr') return `${kilowatts(r.electric!.power)}, ${Math.round(s.config.voltage).toLocaleString('en-US')} eV for each ion`;
      if (kind === 'beam') return `${kilowatts(r.electric!.power)} at ${Math.round(s.config.voltage).toLocaleString('en-US')} V`;
      if (kind === 'thermal') return `${kilowatts(r.electric!.power)} heating the gas to ${kelvin(r.tc)}`;
      if (s.config.energy === 'reactor') return `Gas heated to ${kelvin(r.tc)}`;
      if (s.config.energy === 'saltwater') return `Reaction at ${kelvin(r.tc)}`;
      return `Flame at ${kelvin(r.tc)}`;
    case 'exhaust':
      return r.state === 'separated' ? 'Flow has separated here' : `${STATE_COPY[r.state].label} here`;
    case 'fuel':
      return `Exhaust leaving at ${(r.exitVelocity / 1000).toFixed(2)} km/s`;
    case 'propellant':
      // Past onset the speed worked out is one no arc could reach.
      if (realFigures(r) !== 'all') return '';
      if (r.failure === 'pelletOverdrawn') return 'No such pellet';
      if (r.magPulse) return `Jet leaving at ${Number((r.exitVelocity / 1000).toPrecision(3)).toLocaleString('en-US')} km/s`;
      if (s.config.energy === 'fragment') return `Fragments leaving at ${Math.round(r.exitVelocity / 1000).toLocaleString('en-US')} km/s`;
      if (r.pulse) return `Debris leaving at ${Math.round(r.exitVelocity / 1000).toLocaleString('en-US')} km/s`;
      return kind === 'beam'
        ? `${s.config.energy === 'mpd' || s.config.energy === 'vasimr' ? 'Plasma' : 'Atoms'} leaving at ${(r.exitVelocity / 1000).toFixed(1)} km/s`
        : `Exhaust leaving at ${(r.exitVelocity / 1000).toFixed(2)} km/s`;
    case 'oxidiser': {
      const of = s.config.mixtureRatio;
      return of > 0 ? `Mixture ${of >= 1 ? of.toFixed(2) : of.toPrecision(3)} : 1` : '';
    }
    case 'cooling': {
      const source = ENERGY_SOURCES[s.config.energy];
      if (!s.config.regenCooled || !source.regenRecovers || !r.electric) return '';
      const plain = PROPELLANTS[s.config.propellant].heatingShare ?? source.heatingShare ?? 1;
      return `${kilowatts(source.regenRecovers * (1 - plain) * r.electric.power)} carried back into the arc`;
    }
    default:
      return '';
  }
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The part's description, as a sentence: shown under its picker while it is being picked. */
export function partDescription(id: string, s: PartState): string {
  const c = s.config;
  switch (id) {
    case 'energy':
      return ENERGY_SOURCES[c.energy].tip;
    case 'exhaust':
      return EXHAUSTS[c.exhaust].tip;
    case 'propellant': {
      if (c.propellant === 'calculated') return '';
      const p = PROPELLANTS[c.propellant];
      return `${sentence(p.fuel)}, with ${p.oxidiser}.`;
    }
    case 'cooling':
      return COOLING_TIPS[c.regenCooled ? 'regenerative' : 'radiation'];
    case 'fuel':
      // An example on its hand-tuned table says so; a tabled engine with no example (an old link) says nothing.
      return c.propellant === 'calculated' ? (FUELS[c.fuel]?.tip ?? '') : c.presetId ? "Tuned to the real engine's published figures." : '';
    default:
      return '';
  }
}
