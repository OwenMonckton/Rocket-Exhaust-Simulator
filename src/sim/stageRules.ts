// What the stage does differently for an electric engine. Kept apart from the frame loop so the
// rules can be tested without a canvas.
import { isBeam, isElectric } from '../physics/parts';
import type { EngineConfig } from '../physics/types';
import { WORLDS, type World } from '../physics/worlds';

/**
 * True for a beam thruster: there is no hot gas, so the plume layer draws only the sky behind it,
 * and the thruster and its beam are drawn over that.
 */
export function skyOnly(cfg: EngineConfig): boolean {
  return isBeam(cfg.energy);
}

/** False for a beam thruster: a beam of charged atoms is not a gas the simulation can follow. */
export function simulationOffered(cfg: EngineConfig): boolean {
  return !isBeam(cfg.energy);
}

/** Why the gas simulation is not on offer, for the menus that would switch it on. */
export const NO_SIMULATION_NOTE = 'A beam of charged atoms is not a gas the simulation can follow.';

/**
 * True when picking a thruster has just taken the altitude up to a vacuum: a beam thruster is on
 * the stand and the altitude jumped to the top from below where one can run.
 */
export function movedToVacuum(
  before: { beam: boolean; altitude: number },
  now: { beam: boolean; altitude: number },
  world: Pick<World, 'maxAltitudeKm' | 'vacuumKm'> = WORLDS.earth,
): boolean {
  return now.beam && now.altitude >= world.maxAltitudeKm && before.altitude < world.vacuumKm && now.altitude - before.altitude > 1;
}

/** The log's line when a beam thruster has been taken to the top of a world's range. */
export function vacuumLine(world: Pick<World, 'maxAltitudeKm'>): string {
  return `Altitude set to ${world.maxAltitudeKm} km: this thruster only runs in a vacuum.`;
}

/** Seconds an altitude sweep takes to cover a world's whole range. */
export const SWEEP_S = 30;

/**
 * One step of an altitude sweep: `direction` 1 climbing, -1 descending, over `dt` seconds on a
 * world whose range tops out at `maxKm`. It covers the whole range in the same time on every
 * world, and is done when it reaches either end.
 */
export function sweepStep(altitudeKm: number, direction: 1 | -1, dt: number, maxKm: number): { altitudeKm: number; done: boolean } {
  const next = altitudeKm + (direction * dt * maxKm) / SWEEP_S;
  const held = Math.min(maxKm, Math.max(0, next));
  // Rounded to a metre, so a step lands on a round figure rather than a hair off it.
  return { altitudeKm: Math.round(held * 1000) / 1000, done: next >= maxKm || next <= 0 };
}

/**
 * How well the air carries the engine's rumble, 0 to 1: with its pressure, up to what Earth's is
 * at sea level. Thicker air than that (Venus) is no louder here.
 */
export function rumbleAir(pa: number): number {
  return Math.min(1, Math.max(0, pa / 101325));
}

/**
 * The share of an ordinary engine's rumble this one makes: none from a beam thruster, which is
 * silent, and little from a heated-gas electric engine, whose push is a fraction of a newton.
 */
export function rumbleShare(cfg: EngineConfig): number {
  if (isBeam(cfg.energy)) return 0;
  return isElectric(cfg.energy) ? 0.15 : 1;
}
