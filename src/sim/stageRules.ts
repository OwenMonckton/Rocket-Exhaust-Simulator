// What the stage does differently for an electric engine. Kept apart from the frame loop so the
// rules can be tested without a canvas.
import { isBeam, isElectric, isBodiless, isMagPulse, isPulse } from '../physics/parts';
import { simulate } from '../physics/engine';
import { beamGasOffered } from '../physics/beamGas';
import type { EngineConfig, EnergyId, FlightState } from '../physics/types';
import { WORLDS, worldOf, type World } from '../physics/worlds';
import type { PlumeMode } from './runtime';

/**
 * True where the stage flashes and shakes as the engine lights. Not a beam thruster, which is
 * switched on, nor a pulsed engine, whose first flash is its first charge or pellet going off in
 * its own picture: a flash before that would be of nothing.
 */
export function lightsWithFlash(energy: EnergyId): boolean {
  return !isBeam(energy) && !isPulse(energy) && !isMagPulse(energy);
}

/**
 * True for a beam thruster: there is no hot gas, so the plume layer draws only the sky behind it,
 * and the thruster and its beam are drawn over that.
 */
export function skyOnly(cfg: EngineConfig): boolean {
  return isBodiless(cfg.energy);
}

/** False for a beam thruster: a beam of charged atoms is not a gas the simulation can follow. */
export function simulationOffered(cfg: EngineConfig): boolean {
  return !isBodiless(cfg.energy);
}

/**
 * True for an MPD thruster or a VASIMR: it has no inside for the gas simulation, but its plume is
 * a plasma thick enough to run through the plume solver as a hot gas (src/physics/beamGas.ts).
 */
export function plasmaPlumeOffered(cfg: EngineConfig): boolean {
  return beamGasOffered(cfg);
}

/**
 * Which picture such a thruster's plume gets: the solver's only when it is chosen, there is a
 * solver to run it and the thruster is running. Otherwise the drawn beam.
 */
export function plasmaPicture(o: { mode: PlumeMode; available: boolean; running: boolean }): 'sim' | 'drawn' {
  return o.mode === 'sim' && o.available && o.running ? 'sim' : 'drawn';
}

/** The line under a simulated plasma plume: what it is shown as, and how it differs from the real one. */
export const PLASMA_CAPTION: Record<'mpd' | 'vasimr', string> = {
  mpd: 'Plasma shown as a hot gas. The real plume, where measured, was about half as wide.',
  vasimr: 'Plasma shown as a hot gas. The real plume is narrower, and the magnetic nozzle is drawn.',
};

/** Tooltip of the Plume choice for each of them. */
export const PLASMA_MENU_TIP: Record<'mpd' | 'vasimr', string> = {
  mpd: 'Simulated: the gas solver works out the plume, with the plasma shown as a hot gas. A real plasma is not quite one, and the real plume is narrower: about half as wide where Princeton measured theirs. Drawn: the plume is shaped by formulas, which is lighter on your graphics card.',
  vasimr:
    'Simulated: the gas solver works out the plume, with the plasma shown as a hot gas from where the magnetic nozzle lets it go. The magnetic nozzle itself is drawn, and where the real plume was measured it was narrower than this. Drawn: the plume is shaped by formulas, which is lighter on your graphics card.',
};

/** True for a nuclear pulse engine (the plate Orion engines): its blast can be simulated. Not a magnetic pulse engine's. */
export function blastOffered(cfg: EngineConfig): boolean {
  return isPulse(cfg.energy);
}

/**
 * True for a magnetic pulse engine: its blast can be simulated on the same solver with the field
 * stood in for by a solid wall (src/render/wallInputs.ts), and the picture says so.
 */
export function wallOffered(cfg: EngineConfig): boolean {
  return isMagPulse(cfg.energy);
}

/** True for either: an engine whose blast has its own solver and its own choice under Blast. */
export function ownBlast(cfg: EngineConfig): boolean {
  return blastOffered(cfg) || wallOffered(cfg);
}

/**
 * Which picture a pulse engine gets: the gas simulation's only when it is offered, chosen, there
 * is a solver to run it, the person has not asked for less motion, nothing has failed and the
 * machine can keep up. Otherwise the drawn one.
 */
export function blastPicture(o: { offered: boolean; mode: PlumeMode; available: boolean; calm: boolean; failed: boolean; unaffordable: boolean }): 'sim' | 'drawn' {
  return o.offered && o.mode === 'sim' && o.available && !o.calm && !o.failed && !o.unaffordable ? 'sim' : 'drawn';
}

/**
 * What makes the simulated gas a different engine's, so that it has to start afresh. Both grids
 * hold their gas in units of the engine's own gas (the plume's, in units of the state it leaves
 * the engine in), so gas left over from another engine means nothing in the new one's units: a
 * bell's thin exhaust read as gas at a throat's pressure is an explosion. Tuning an engine's
 * sizes moves those units a little at a time, and the gas follows.
 */
export function gasIdentity(cfg: EngineConfig): string {
  return `${cfg.presetId}|${cfg.energy}|${cfg.exhaust}|${cfg.propellant}|${cfg.fuel}|${cfg.oxidiser}`;
}

/** Why the gas simulation is not on offer, for the menus that would switch it on. */
/**
 * True for the fission fragment rocket on uranium dust: its exhaust is no gas, but the study it
 * comes from describes its magnets, so sample fragments can be followed through their field one
 * at a time (src/physics/fragmentPaths.ts). The fuel-disk engine's paper gives no such layout.
 */
export function speckPlumeOffered(cfg: EngineConfig): boolean {
  return cfg.energy === 'fragment' && cfg.propellant === 'fission-dust';
}

/** Which picture its exhaust gets: the followed fragments when chosen, unless the device asks for less motion. */
export function speckPicture(o: { mode: PlumeMode; calm: boolean }): 'sim' | 'drawn' {
  return o.mode === 'sim' && !o.calm ? 'sim' : 'drawn';
}

/**
 * The zoom the picture is framed at. The followed fragments are small things inside the engine,
 * and the wide view a simulated plume is given would lose them, so they are framed closer: a
 * little less so where the picture is short, as on a phone, and the words under it need the room.
 */
export function pictureZoom(zoom: number, specks: boolean, short = false): number {
  return specks ? (short ? 1.25 : 1.6) * zoom : zoom;
}

/** Tooltip of the Plume choice for it. */
export const SPECK_MENU_TIP =
  'Simulated: sample fission fragments are followed one at a time through the magnets\u2019 field, on their real paths, shown slowed a few million times. Most strike a wall: with the magnets as drawn and at the study\u2019s size, about 3 in 100 get out, before any drag from the dust. Where each magnet sits is assumed, since NASA\u2019s study describes them but does not give their layout. The thrust shown is the study\u2019s first figure, which assumed far more get out; its authors later dropped this shape of engine. Drawn: the exhaust is drawn as a plain beam.';
/** Added to that tooltip while the fragments are drawn because the person has asked for less motion. */
export const SPECK_CALM_NOTE = 'Your device asks for reduced motion, so the exhaust is drawn.';
/** Why the fuel-disk engine's Plume choice is off. */
export const NO_DISK_MAGNET_NOTE = 'The fuel-disk engine has no published magnet layout to follow fragments through, so its exhaust is drawn.';

export const NO_SIMULATION_NOTE = 'A beam of charged atoms is not a gas the simulation can follow.';
/** The same for a nuclear pulse engine, whose blast has its own choice under Blast. */
export const NO_PULSE_SIMULATION_NOTE = 'A pulse engine has no inside: its blast is simulated under Blast.';
/** The same for a magnetic pulse engine. */
export const NO_MAGPULSE_SIMULATION_NOTE = 'A magnetic pulse engine has no inside: its blast is simulated under Blast, with the magnetic field shown as a solid wall.';
/** The same for an MPD thruster or a VASIMR, whose plume is simulated under Plume. */
export const NO_INSIDE_NOTE = 'This thruster has no chamber or nozzle to look inside: only its plume is simulated.';
/** Why an engine built round `energy` is offered no gas simulation. */
export const noSimulationNote = (energy: EnergyId) =>
  isPulse(energy)
    ? NO_PULSE_SIMULATION_NOTE
    : isMagPulse(energy)
      ? NO_MAGPULSE_SIMULATION_NOTE
      : energy === 'mpd' || energy === 'vasimr'
        ? NO_INSIDE_NOTE
        : NO_SIMULATION_NOTE;

/** The label of the Display menu's first choice: "Blast" for a nuclear pulse engine, "Plume" otherwise. */
export function plumeMenuLabel(cfg: EngineConfig): string {
  return ownBlast(cfg) ? 'Blast' : 'Plume';
}
/** Tooltip of that choice for a magnetic pulse engine. */
export const WALL_MENU_TIP =
  'Simulated: the gas solver works out each blast, with the magnetic field shown as a solid wall that moves with the coil current. A real field gives way and leaks, so this is a simplification, and on some engines its push comes out above what the formula gives. Drawn: the blast is shaped by formulas, which is lighter on your graphics card.';
/** Tooltip of that choice for a nuclear pulse engine. */
export const BLAST_MENU_TIP =
  'Simulated: the gas solver works out each blast, from the charge to the plate and round it. Drawn: the blast is shaped by formulas, which is lighter on your graphics card.';
/** Added to that tooltip while a blast is drawn because it cannot be afforded. */
export const BLAST_UNAFFORDABLE_NOTE = 'This blast needs more steps than there is time for between charges, so it is drawn.';
/** Added to that tooltip while a blast is drawn because the person has asked for less motion. */
export const BLAST_CALM_NOTE = 'Your device asks for reduced motion, so the blast is drawn.';
/** The menu's title for a plate engine when this browser cannot run the blast solver. */
const NO_BLAST_SOLVER_TITLE = "This browser can't run the gas simulation, so the blast is drawn instead.";

/** What the Display menu's first choice (the plume, or a plate engine's blast) shows. */
export interface PlumeMenu {
  label: string;
  disabled: boolean;
  /** The menu's own title: why it cannot be used, or nothing */
  title: string;
  /** The tooltip of the field round it */
  tip: string;
}

/**
 * The Display menu's first choice for `cfg`. `hasBlast` builds the blast solver the first time it
 * is asked, so it is only asked for an engine that has a blast. `plumeTip` and `noSimTitle` are
 * the page's own words for an ordinary engine's plume, and for a browser that cannot simulate one.
 */
export function plumeMenu(
  cfg: EngineConfig,
  o: { hasSim: boolean; hasBlast: () => boolean; blastFallback: boolean; calm: boolean; plumeTip: string; noSimTitle: string },
): PlumeMenu {
  // A plasma thruster's plume runs on the plume solver, though it has no inside to simulate.
  const plasma = plasmaPlumeOffered(cfg) ? PLASMA_MENU_TIP[cfg.energy as 'mpd' | 'vasimr'] : null;
  const offered = simulationOffered(cfg) || plasma !== null;
  // The fragment rocket's fragments are followed by ordinary sums, so any browser can show them.
  if (speckPlumeOffered(cfg)) return { label: 'Plume', disabled: false, title: '', tip: o.calm ? `${SPECK_MENU_TIP} ${SPECK_CALM_NOTE}` : SPECK_MENU_TIP };
  const blast = ownBlast(cfg);
  const able = blast ? o.hasBlast() : offered && o.hasSim;
  const none = cfg.energy === 'fragment' ? NO_DISK_MAGNET_NOTE : noSimulationNote(cfg.energy);
  const title = able ? '' : blast ? NO_BLAST_SOLVER_TITLE : offered ? o.noSimTitle : none;
  // Why a blast that could be simulated is drawn: reduced motion while it is asked for, else the cost.
  const why = !able ? '' : o.calm ? ` ${BLAST_CALM_NOTE}` : o.blastFallback ? ` ${BLAST_UNAFFORDABLE_NOTE}` : '';
  return { label: plumeMenuLabel(cfg), disabled: !able, title, tip: blast ? (wallOffered(cfg) ? WALL_MENU_TIP : BLAST_MENU_TIP) + why : (plasma ?? o.plumeTip) };
}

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

/** The log's line when a pulse engine has been taken to the top of a world's range. */
export function spaceEngineLine(world: Pick<World, 'maxAltitudeKm'>): string {
  return `Altitude set to ${world.maxAltitudeKm} km: this engine was built to be started in space.`;
}

/** The log's line when a magnetic pulse engine has been taken to the top of a world's range. */
export function vacuumEngineLine(world: Pick<World, 'maxAltitudeKm'>): string {
  return `Altitude set to ${world.maxAltitudeKm} km: this engine only runs in a vacuum.`;
}

/**
 * The height a climb starts from: the surface, unless the air there presses back too hard for
 * this engine to start, and then the lowest height (to a tenth of a kilometre) at which it can.
 */
export function sweepStartKm(config: EngineConfig, flight: FlightState): number {
  const held = (km: number) => simulate(config, { ...flight, altitudeKm: km }).failure === 'backpressure';
  if (!held(0)) return 0;
  const top = worldOf(flight).maxAltitudeKm;
  if (held(top)) return 0;
  // The air only thins with height, so the lowest height it lets go is found by halving.
  let lo = 0;
  let hi = top;
  while (hi - lo > 0.05) {
    const mid = (lo + hi) / 2;
    if (held(mid)) lo = mid;
    else hi = mid;
  }
  return Math.ceil(hi * 10) / 10;
}

/** The log's line when a climb starts above the surface. */
export function climbStartLine(km: number): string {
  return `Starting the climb at ${km.toFixed(1)} km: the air below is too thick for this engine.`;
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
  // Nor is there any sound from a magnetic pulse engine: it only runs where there is no air to carry one.
  if (isBeam(cfg.energy) || isMagPulse(cfg.energy)) return 0;
  // A pulse engine's thumps are its own (pulseView.ts): this is how loud each is at its height.
  if (isPulse(cfg.energy)) return 1.6;
  return isElectric(cfg.energy) ? 0.15 : 1;
}
