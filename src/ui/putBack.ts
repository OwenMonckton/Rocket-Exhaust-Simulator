// The log's line when making an engine ready after a failure put settings back: which, and to what.
import { FUELS, OXIDISERS } from '../physics/chem/ingredients';
import { ENERGY_SOURCES, EXHAUSTS } from '../physics/parts';
import { PROPELLANTS } from '../physics/propellants';
import type { EngineConfig } from '../physics/types';
import type { AppState } from '../state/share';
import { formatAltitude, formatCoilCurrent, formatLength, formatPelletMass, formatPulseEnergy, formatPulseRate, formatMixture, formatPower, formatRate, formatVoltage, formatYield, plateThicknessText, voltageCopy } from './controls';

type Named = [key: keyof EngineConfig, say: (c: EngineConfig) => string];

/** The settings a failure is put right by, most likely first, each as the log names it. */
const SETTINGS: Named[] = [
  ['chamberPressureBar', (c) => `chamber pressure ${c.chamberPressureBar < 10 ? c.chamberPressureBar.toFixed(1) : Math.round(c.chamberPressureBar)} bar`],
  ['powerKW', (c) => `power ${formatPower(c.powerKW)}`],
  ['voltage', (c) => `${voltageCopy(c.energy).label.toLowerCase()} ${c.energy === 'vasimr' ? `${Math.round(c.voltage).toLocaleString('en-US')} eV` : formatVoltage(c.voltage)}`],
  ['pulseYieldKt', (c) => (c.energy === 'magpulse' ? `energy per pulse ${formatPulseEnergy(c.pulseYieldKt)}` : `charge yield ${formatYield(c.pulseYieldKt)}`)],
  ['pulseMassKg', (c) => (c.energy === 'magpulse' ? `mass per pulse ${formatPelletMass(c.pulseMassKg)}` : `charge mass ${Math.round(c.pulseMassKg).toLocaleString('en-US')} kg`)],
  ['pulseStandoffM', (c) => `standoff ${c.pulseStandoffM.toFixed(1)} m`],
  ['pulseRate', (c) => (c.energy === 'magpulse' ? formatPulseRate(c.pulseRate) : `${formatRate(c.pulseRate).split(',')[0]}`)],
  ['absorberTravelM', (c) => `absorber travel ${c.absorberTravelM.toFixed(1)} m`],
  ['coilCurrentMA', (c) => `coil current ${formatCoilCurrent(c.coilCurrentMA)}`],
  ['mixtureRatio', (c) => {
    const kind = ENERGY_SOURCES[c.energy].mixKind;
    return `${kind === 'temperature' ? 'temperature' : 'mixture'} ${formatMixture(c.mixtureRatio, kind, false)}`;
  }],
  ['throatDia', (c) => `throat ${formatLength(c.throatDia)}`],
  ['chamberDia', (c) => `chamber width ${formatLength(c.chamberDia)}`],
  ['chamberLen', (c) => `chamber length ${formatLength(c.chamberLen)}`],
  ['exitDia', (c) => `${c.energy === 'pulse' ? 'plate' : c.energy === 'magpulse' ? 'nozzle' : 'exit'} ${formatLength(c.exitDia)}`],
  ['scale', (c) => `scale × ${c.scale.toFixed(2)}`],
  ['chambers', (c) => `${c.chambers} ${EXHAUSTS[c.exhaust].counts === 'cells' ? 'thrust cells' : c.chambers === 1 ? 'chamber' : 'chambers'}`],
  ['energy', (c) => ENERGY_SOURCES[c.energy].name.toLowerCase()],
  ['exhaust', (c) => EXHAUSTS[c.exhaust].name.toLowerCase()],
  ['fuel', (c) => `fuel ${FUELS[c.fuel]?.name ?? c.fuel}`],
  ['oxidiser', (c) => `oxidiser ${OXIDISERS[c.oxidiser]?.name ?? c.oxidiser}`],
  ['propellant', (c) => `propellant ${PROPELLANTS[c.propellant]?.name ?? c.propellant}`],
];

/** A pulse engine's plate is its wall: named on one, and counted with the rest on any other engine. */
const PLATE: Named = ['wall', (c) => `plate thickness ${plateThicknessText(c.wall, c.exitDia).split(',')[0]}`];

/** How many settings the line names before it says "and N more". */
const LISTED = 3;

/**
 * What going from `before` to `after` put back, as a line for the log: "Put back to the last setup
 * that ran: chamber pressure 97 bar." Empty when nothing changed.
 */
export function putBackLine(before: AppState, after: AppState): string {
  const said = new Set<keyof EngineConfig>();
  // A magnetic pulse engine has no chamber or throat: the dimensions that stand in for them only
  // follow its nozzle's diameter, which is named, so they are neither named nor counted.
  const stoodIn: (keyof EngineConfig)[] = after.config.energy === 'magpulse' ? ['chamberDia', 'chamberLen', 'throatDia'] : [];
  const parts: string[] = [];
  for (const [key, say] of after.config.energy === 'pulse' ? [...SETTINGS, PLATE] : SETTINGS) {
    if (before.config[key] === after.config[key] || stoodIn.includes(key)) continue;
    said.add(key);
    parts.push(say(after.config));
  }
  if (before.flight.throttle !== after.flight.throttle) parts.push(`throttle ${Math.round(after.flight.throttle * 100)} %`);
  if (before.flight.altitudeKm !== after.flight.altitudeKm) parts.push(`altitude ${formatAltitude(after.flight.altitudeKm, after.flight)}`);
  // Anything else that differs (a nozzle's shape, its extension) is counted, not named.
  let others = 0;
  for (const key of Object.keys(after.config) as (keyof EngineConfig)[]) {
    if (!said.has(key) && !stoodIn.includes(key) && key !== 'presetId' && before.config[key] !== after.config[key]) others++;
  }
  if (parts.length === 0 && others === 0) return '';
  const more = Math.max(0, parts.length - LISTED) + others;
  const listed = parts.slice(0, LISTED).join(', ');
  if (listed === '') return 'Put back to the last setup that ran.';
  return `Put back to the last setup that ran: ${listed}${more > 0 ? ` and ${more} more` : ''}.`;
}
