import { describe, expect, it } from 'vitest';
import { getPreset } from '../physics/presets';
import { withExhaust } from '../physics/reshape';
import { gasIdentity } from './stageRules';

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
