import { describe, expect, it } from 'vitest';
import { BLAST_CFL, BLAST_FRAG, blastStep } from './blastSim';

describe('the blast program', () => {
  it('takes the largest step the fastest gas allows, with a quarter over', () => {
    expect(blastStep(0.02, 1.6)).toBeCloseTo((BLAST_CFL * 0.02) / (1.25 * 1.6), 12);
  });

  it('has no housekeeping for open air and no nozzle', () => {
    for (const word of ['uRelax', 'uFire', 'inNozzle', 'uInlet', 'uSpike']) expect(BLAST_FRAG).not.toContain(word);
  });
});
