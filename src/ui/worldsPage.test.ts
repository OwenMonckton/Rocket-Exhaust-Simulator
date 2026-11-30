import { describe, expect, it } from 'vitest';
import { WORLDS, WORLD_IDS } from '../physics/worlds';
import { climbStartLine, sweepStartKm, sweepStep } from '../sim/stageRules';
import { cardFigure } from './picker';
import { fmtPush } from './readouts';
import { formatAltitude } from './controls';
import { TIPS, failureCopy } from './copy';
import { simulate } from '../physics/engine';
import { getPreset } from '../physics/presets';
import { partEffect } from './partEffect';
import { climbLines, nextLive, pairLabel, worldLine } from './runState';
import { altitudeY } from './stand';

describe('the line the log writes for a world', () => {
  it('names it and gives the pressure at its surface in a unit that suits', () => {
    expect(worldLine(WORLDS.earth)).toBe('World: Earth. 1.01 bar at sea level.');
    expect(worldLine(WORLDS.venus)).toBe('World: Venus. 93 bar at the surface.');
    expect(worldLine(WORLDS.mars)).toBe('World: Mars. 7.0 mbar at the surface.');
    expect(worldLine(WORLDS.titan)).toBe('World: Titan. 1.47 bar at the surface.');
  });
});

describe('altitude on each world', () => {
  it('says "vacuum" from the top of that world’s air', () => {
    expect(formatAltitude(100)).toBe('100 km, vacuum');
    expect(formatAltitude(86, {})).toBe('86 km, vacuum');
    expect(formatAltitude(100, { world: 'titan' })).toBe('100.0 km');
    expect(formatAltitude(450, { world: 'titan' })).toBe('450 km, vacuum');
    expect(formatAltitude(80, { world: 'mars' })).toBe('80 km, vacuum');
    expect(formatAltitude(85, { world: 'venus' })).toBe('85.0 km');
  });

  it('spreads the picture’s scale over that world’s range', () => {
    expect(altitudeY(100, 72, 472)).toBe(72);
    expect(altitudeY(500, 72, 472, 500)).toBe(72);
    expect(altitudeY(0, 72, 472, 500)).toBe(472);
    expect(altitudeY(125, 72, 472, 500)).toBeCloseTo(272, 9);
    // Every world has four marks, which the scale and the slider both lay out.
    for (const id of WORLD_IDS) expect(WORLDS[id].marks, id).toHaveLength(4);
  });

  it('sweeps the whole of a world’s range in the same time, and stops at its ends', () => {
    // A hundredth of the sweep's time moves a hundredth of the range.
    expect(sweepStep(0, 1, 0.3, 100)).toEqual({ altitudeKm: 1, done: false });
    expect(sweepStep(0, 1, 0.3, 500)).toEqual({ altitudeKm: 5, done: false });
    expect(sweepStep(499, 1, 0.3, 500)).toEqual({ altitudeKm: 500, done: true });
    expect(sweepStep(2, -1, 0.3, 500)).toEqual({ altitudeKm: 0, done: true });
    expect(sweepStep(50, -1, 0.3, 100)).toEqual({ altitudeKm: 49, done: false });
  });
});

describe('words that follow the world', () => {
  it('names the efficiency pair after that world’s surface', () => {
    expect(pairLabel(WORLDS.earth)).toBe('Sea level / vacuum');
    expect(pairLabel(WORLDS.mars)).toBe('Surface / vacuum');
  });

  it('writes the climb’s log lines at heights that suit the world', () => {
    expect(climbLines(WORLDS.earth)).toEqual([
      { km: 10, up: 'Passing 10 km. The air is thinning.', down: 'Below 10 km.' },
      { km: 86, up: 'Vacuum.', down: 'Back in the air.' },
    ]);
    expect(climbLines(WORLDS.titan)).toEqual([
      { km: 50, up: 'Passing 50 km. The air is thinning.', down: 'Below 50 km.' },
      { km: 450, up: 'Vacuum.', down: 'Back in the air.' },
    ]);
  });

  it('has a tip for the picker, and none that still speaks only of Earth', () => {
    expect(TIPS.world.length).toBeGreaterThan(30);
    expect(TIPS.altitudeKm).not.toMatch(/86 km/);
    expect(TIPS.exitDia).not.toMatch(/sea level/);
  });
});

describe('an engine the air will not let start', () => {
  const merlin = getPreset('merlin-1d')!.config;
  const venus = { altitudeKm: 0, throttle: 1, world: 'venus' as const };
  const blocked = simulate(merlin, venus);
  const running = simulate(merlin, { altitudeKm: 0, throttle: 1 });

  it('holds no "moment of failure": nothing ran, so the readings are the forecast as it stands', () => {
    expect(blocked.failure).toBe('backpressure');
    const live = nextLive(null, { result: running, fire: 1, firing: true, failure: null });
    expect(nextLive(live, { result: blocked, fire: 0, firing: false, failure: 'backpressure' })).toBeNull();
    expect(nextLive(live, { result: blocked, fire: 0, firing: false, failure: 'noVacuum' })).toBeNull();
    expect(nextLive(live, { result: blocked, fire: 0, firing: false, failure: 'underpowered' })).toBeNull();
    // A failure that broke a running engine is still held.
    expect(nextLive(live, { result: running, fire: 0, firing: false, failure: 'burst' })).toMatchObject({ held: true });
  });

  it('says nothing under the parts about gas that is not flowing', () => {
    for (const id of ['energy', 'exhaust', 'fuel', 'oxidiser']) expect(partEffect(id, { config: merlin, flight: venus }, blocked), id).toBe('');
  });
});

describe('wording that must be true on every world (final review)', () => {
  it('does not send a beam thruster to a height that is only vacuum on Earth', () => {
    expect(failureCopy('noVacuum', 'ion').text).not.toMatch(/80 km/);
    expect(failureCopy('noVacuum', 'ion').text).toMatch(/vacuum/);
  });

  it('says the air holds the gas back from getting up to speed, not that none gets out', () => {
    const text = failureCopy('backpressure', 'combustion').text;
    expect(text).not.toMatch(/cannot get out/);
    expect(text).toMatch(/speed/);
  });
});

describe('what is next, items 4 and 9', () => {
  const merlin = getPreset('merlin-1d')!;
  const raptor = getPreset('raptor-2')!;

  it('gives each card the engine\u2019s figures on the world you are on', () => {
    expect(cardFigure(merlin)).toMatch(/^845 kN, 283 s at sea level$/);
    expect(cardFigure(merlin, 'earth')).toBe(cardFigure(merlin));
    expect(cardFigure(merlin, 'mars')).toBe('933 kN, 313 s at the surface');
    expect(cardFigure(raptor, 'venus')).toBe('931 kN, 135 s at the surface');
    // An engine the air there will not let start says so, not a row of noughts.
    expect(cardFigure(merlin, 'venus')).toBe('Will not start at the surface');
    // A vacuum engine is the same in every vacuum.
    expect(cardFigure(getPreset('merlin-vac')!, 'titan')).toBe(cardFigure(getPreset('merlin-vac')!));
    for (const id of WORLD_IDS) for (const p of [merlin, raptor, getPreset('nstar')!]) expect(cardFigure(p, id)).not.toMatch(/NaN|undefined/);
  });

  it('starts a climb from the lowest height the engine can start at', () => {
    expect(sweepStartKm(merlin.config, { altitudeKm: 0, throttle: 1 })).toBe(0);
    expect(sweepStartKm(raptor.config, { altitudeKm: 0, throttle: 1, world: 'venus' })).toBe(0);
    const km = sweepStartKm(merlin.config, { altitudeKm: 0, throttle: 1, world: 'venus' });
    expect(km).toBeGreaterThan(5);
    expect(km).toBeLessThan(12);
    expect(simulate(merlin.config, { altitudeKm: km, throttle: 1, world: 'venus' }).failure).toBeNull();
    expect(simulate(merlin.config, { altitudeKm: km - 0.7, throttle: 1, world: 'venus' }).failure).toBe('backpressure');
    // Throttled down, it has to start higher still.
    expect(sweepStartKm(merlin.config, { altitudeKm: 0, throttle: 0.5, world: 'venus' })).toBeGreaterThan(km);
    // A thruster that needs a vacuum is not this rule's business: it starts at the foot, as before.
    expect(sweepStartKm(getPreset('nstar')!.config, { altitudeKm: 0, throttle: 1, world: 'mars' })).toBe(0);
    expect(climbStartLine(8.4)).toBe('Starting the climb at 8.4 km: the air below is too thick for this engine.');
  });
});

describe('what a thrust holds up, where it is (what is next, item 2)', () => {
  it('is in Earth tonnes on Earth, worded as it always was', () => {
    expect(fmtPush(845000)).toBe('86 tonnes of push');
    expect(fmtPush(845000, WORLDS.earth)).toBe('86 tonnes of push');
    expect(fmtPush(0.225, WORLDS.earth)).toBe('23 grams of push');
  });

  it('is the mass that thrust would hold up against the gravity of the world it is on', () => {
    // The same 845 kN holds up far more where things weigh less.
    expect(fmtPush(845000, WORLDS.mars)).toBe('holds up 228 tonnes on Mars');
    expect(fmtPush(845000, WORLDS.venus)).toBe('holds up 95 tonnes on Venus');
    expect(fmtPush(845000, WORLDS.titan)).toBe('holds up 625 tonnes on Titan');
    expect(fmtPush(20000, WORLDS.mars)).toBe('holds up 5.4 tonnes on Mars');
    expect(fmtPush(0.0929, WORLDS.titan)).toBe('holds up 69 grams on Titan');
    expect(fmtPush(0, WORLDS.venus)).toBe('holds up nothing on Venus');
  });

  it('uses each world\u2019s gravity at its surface', () => {
    expect(WORLDS.earth.gravity).toBe(9.80665);
    expect(WORLDS.venus.gravity).toBeCloseTo(8.87, 2);
    expect(WORLDS.mars.gravity).toBeCloseTo(3.71, 2);
    expect(WORLDS.titan.gravity).toBeCloseTo(1.352, 3);
  });
});
