import { describe, expect, it } from 'vitest';
import { GLSL_FLUX, GLSL_STATE, PLUME_FRAG, PLUME_LEAN_FRAG } from './fluidSim';
import { BLAST_FRAG } from './blastSim';

// The project has no node types, so the hash comes from the web's own crypto, which node also has.
const sha256 = async (text: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
};

describe('the gas solver core shared as text', () => {
  // Taken from the two shaders as they stood before the core was lifted out of them, so any change
  // at all to what the plume programs compile shows up here.
  it('compiles the plume programs from the same text as before the core was shared', async () => {
    expect(await sha256(PLUME_FRAG)).toBe('191d678f89502e72443fbf3dbee70f3a7ff44a6c71910e13ba3ddfc8e95fcab7');
    expect(await sha256(PLUME_LEAN_FRAG)).toBe('3ab42a1da34874d01321e97b94a12ece6824951ad8ecd09f030556d8f98a690f');
  });

  it('shares one core', () => {
    for (const piece of [GLSL_STATE, GLSL_FLUX]) {
      expect(PLUME_FRAG).toContain(piece);
      expect(BLAST_FRAG).toContain(piece);
    }
  });
});
