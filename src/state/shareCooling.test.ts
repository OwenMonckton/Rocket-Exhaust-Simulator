import { describe, expect, it } from 'vitest';
import { getPreset } from '../physics/presets';
import { decodeState, encodeState } from './share';
import { isModified } from './store';

const flight = { altitudeKm: 100, throttle: 1 };

describe('regenerative cooling in a shared link', () => {
  const config = { ...getPreset('mr-510')!.config, regenCooled: true };

  it('survives the trip through a link', () => {
    const link = encodeState({ config, flight });
    expect(link.startsWith('v10.')).toBe(true);
    expect(decodeState(link)!.config.regenCooled).toBe(true);
    expect(decodeState(encodeState({ config: { ...config, regenCooled: false }, flight }))!.config.regenCooled).toBe(false);
  });

  it('is off in a link made before the setting existed', () => {
    const packed = JSON.parse(atob(encodeState({ config, flight }).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as unknown[];
    expect(packed).toHaveLength(33);
    // A v7 link is the same without the cooling, which sits just before the world.
    const old = [...packed.slice(0, 25), packed[26]];
    const v7 = `v7.${btoa(JSON.stringify(old)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
    const opened = decodeState(v7)!;
    expect(opened.config.regenCooled).toBe(false);
    expect(opened.config.powerKW).toBe(config.powerKW);
  });

  it('counts as a change to an example', () => {
    expect(isModified(getPreset('mr-510')!.config)).toBe(false);
    expect(isModified(config)).toBe(true);
  });
});
