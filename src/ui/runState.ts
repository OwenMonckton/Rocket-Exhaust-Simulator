// The rules that keep the clock, the log and the readings telling the truth about a test run.
// Kept apart from main.ts so they can be tested without a page.
import { destroys } from '../physics/limits';
import { isBeam } from '../physics/parts';
import type { EnergyId, Failure, SimResult } from '../physics/types';
import type { World } from '../physics/worlds';
import { NEVER_STARTS } from '../sim/rebuild';
import { STAND_GONE_KM } from './stand';

/** A frame of a lit engine: what it read, and how far it had run up. */
export interface LiveFrame {
  result: SimResult;
  fire: number;
  /** True once a failure has come and this frame is held for it */
  held: boolean;
}

/**
 * The frame to keep, frame by frame. While the engine runs it is the latest. When a failure comes
 * it becomes the failing engine's figures at the power the run had reached, so the numbers that
 * broke it show (a setting pushed past a limit in one move breaks the engine on the first frame
 * it runs with it, so the last safe frame would show the old setting). It is then held, whatever
 * is changed while the notice shows, and let go once the failure is cleared.
 */
export function nextLive(
  prev: LiveFrame | null,
  now: { result: SimResult; fire: number; firing: boolean; failure: Failure },
): LiveFrame | null {
  if (now.failure) {
    // An engine that never started, or that the air or a lack of power stopped, has no moment of
    // failure worth holding: its figures are nothing. The forecast as it stands says more.
    if (!prev || NEVER_STARTS.includes(now.failure)) return null;
    return prev.held ? prev : { result: now.result, fire: prev.fire, held: true };
  }
  return now.firing ? { result: now.result, fire: now.fire, held: false } : null;
}

/** What the readings column says it is showing while it holds the moment of a failure. */
export const FROZEN_RUN_LINE = 'Readings at the moment of failure';

/**
 * What the readings column shows. While a failure is showing it holds the last frame the engine
 * was lit, at the power it had reached, so the number that broke it stays in view; an engine that
 * never lit has no such frame, and shows the engine as it stands.
 */
export function readingsFor(
  now: { result: SimResult; fire: number; failure: Failure },
  lastLive: LiveFrame | null,
): { result: SimResult; fire: number; frozen: boolean } {
  if (now.failure && lastLive) return { result: lastLive.result, fire: lastLive.fire, frozen: true };
  return { result: now.result, fire: now.fire, frozen: false };
}

/**
 * The log line written when an engine is put right after a failure: rebuilt if the failure
 * destroyed it, and back on the stand only below the height where the stand has fallen away.
 */
export function restoreLine(failure: Exclude<Failure, null>, altitudeKm: number, energy: EnergyId): string {
  if (destroys(failure)) return altitudeKm < STAND_GONE_KM ? 'Engine rebuilt and back on the stand.' : 'Engine rebuilt.';
  return isBeam(energy) ? 'Ready to switch on again.' : 'Ready to fire again.';
}

/**
 * The words on the button, the clock and the lamp beside it. A beam thruster burns nothing: it
 * is switched on and runs, as its log lines say.
 */
export function standWords(beam: boolean): { start: string; stop: string; clock: string; ready: string; running: string } {
  return beam
    ? { start: 'Switch on', stop: 'Switch off', clock: 'Running', ready: 'Ready', running: 'Running' }
    : { start: 'Fire', stop: 'Shut down', clock: 'Hot-fire', ready: 'Armed', running: 'Firing' };
}

/** The controls that use Space for themselves; anywhere else, Space fires or shuts down the engine. */
const OWN_SPACE = new Set(['INPUT', 'TEXTAREA', 'BUTTON', 'SELECT', 'SUMMARY']);
export function spaceFires(tag: string): boolean {
  return !OWN_SPACE.has(tag);
}

/** The log's line when the world changes: its name, and the pressure at its surface. */
export function worldLine(w: World): string {
  const bar = w.pressure(0) / 1e5;
  const pressure = bar >= 10 ? `${bar.toFixed(0)} bar` : bar >= 0.1 ? `${bar.toFixed(2)} bar` : `${(bar * 1000).toFixed(1)} mbar`;
  return `World: ${w.name}. ${pressure} at ${w.surfaceName === 'Sea level' ? 'sea level' : 'the surface'}.`;
}

/** The name of the efficiency pair: at this world's surface, and in vacuum. */
export function pairLabel(w: World): string {
  return `${w.surfaceName} / vacuum`;
}

/** The lines the log writes on the way up and down a world's air, each at the height it belongs to. */
export function climbLines(w: World): { km: number; up: string; down: string }[] {
  return [
    { km: w.thinningKm, up: `Passing ${w.thinningKm} km. The air is thinning.`, down: `Below ${w.thinningKm} km.` },
    { km: w.vacuumKm, up: 'Vacuum.', down: 'Back in the air.' },
  ];
}
