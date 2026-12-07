import { describe, expect, it } from 'vitest';
import { getPreset } from '../physics/presets';
import { withExhaust } from '../physics/reshape';
import { blastOffered, blastPicture, gasIdentity, lightsWithFlash, simulationOffered } from './stageRules';

describe('when the simulated gas has to start afresh', () => {
  const nerva = getPreset('nerva')!.config;

  // The plume's grid holds its gas in units of the state it leaves the engine in. Take the nozzle
  // off a NERVA and that state is the throat's, at hundreds of times the pressure: gas left over
  // from the bell, read in the new units, is an explosion (seen in a vacuum, 2 December 2026).
  it('is a different engine with a different exhaust', () => {
    expect(gasIdentity(withExhaust(nerva, 'none'))).not.toBe(gasIdentity(nerva));
    expect(gasIdentity(withExhaust(nerva, 'aerospike'))).not.toBe(gasIdentity(nerva));
  });

  it('is a different engine with a different energy source, propellant or example', () => {
    expect(gasIdentity({ ...nerva, energy: 'saltwater' })).not.toBe(gasIdentity(nerva));
    expect(gasIdentity({ ...nerva, propellant: 'x' as typeof nerva.propellant })).not.toBe(gasIdentity(nerva));
    expect(gasIdentity(getPreset('merlin-1d')!.config)).not.toBe(gasIdentity(nerva));
  });

  it('is the same engine while only its sizes and settings are tuned', () => {
    expect(gasIdentity({ ...nerva, throatDia: nerva.throatDia * 1.1, exitDia: nerva.exitDia * 0.9, chamberPressureBar: nerva.chamberPressureBar * 0.8 })).toBe(gasIdentity(nerva));
  });
});

describe('the flash and the shake as an engine lights', () => {
  it('are for engines that light a flame, not ones that are switched on or set off pulse by pulse', () => {
    for (const energy of ['combustion', 'solid', 'reactor', 'saltwater', 'resistojet', 'arcjet'] as const) expect(lightsWithFlash(energy), energy).toBe(true);
    // A pulsed engine's first flash is its first charge or pellet, drawn in its own picture.
    for (const energy of ['pulse', 'magpulse', 'ion', 'hall', 'mpd', 'vasimr'] as const) expect(lightsWithFlash(energy), energy).toBe(false);
  });
});

describe('the blast of a pulse charge', () => {
  it('offers a blast to the plate engines only', () => {
    expect(blastOffered(getPreset('orion-10m')!.config)).toBe(true);
    expect(blastOffered(getPreset('orion-20m')!.config)).toBe(true);
    for (const id of ['mini-mag-orion', 'merlin-1d', 'nstar']) {
      const cfg = getPreset(id)!.config;
      expect(blastOffered(cfg), id).toBe(false);
    }
    expect(simulationOffered(getPreset('orion-10m')!.config)).toBe(false);
    expect(simulationOffered(getPreset('mini-mag-orion')!.config)).toBe(false);
    expect(simulationOffered(getPreset('merlin-1d')!.config)).toBe(true);
    expect(simulationOffered(getPreset('nstar')!.config)).toBe(false);
  });
  it('draws the blast for reduced motion, a failure, no solver, Drawn chosen, or a blast it cannot afford', () => {
    const ok = { offered: true, mode: 'sim' as const, available: true, calm: false, failed: false, unaffordable: false };
    expect(blastPicture(ok)).toBe('sim');
    expect(blastPicture({ ...ok, offered: false })).toBe('drawn');
    expect(blastPicture({ ...ok, mode: 'drawn' })).toBe('drawn');
    expect(blastPicture({ ...ok, available: false })).toBe('drawn');
    expect(blastPicture({ ...ok, calm: true })).toBe('drawn');
    expect(blastPicture({ ...ok, failed: true })).toBe('drawn');
    expect(blastPicture({ ...ok, unaffordable: true })).toBe('drawn');
  });
});
