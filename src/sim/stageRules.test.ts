import { describe, expect, it } from 'vitest';
import { getPreset } from '../physics/presets';
import { withExhaust } from '../physics/reshape';
import { pictureZoom, NO_DISK_MAGNET_NOTE, SPECK_CALM_NOTE, SPECK_MENU_TIP, speckPicture, speckPlumeOffered, NO_INSIDE_NOTE, NO_SIMULATION_NOTE, PLASMA_CAPTION, PLASMA_MENU_TIP, plasmaPicture, plasmaPlumeOffered, BLAST_CALM_NOTE, BLAST_MENU_TIP, BLAST_UNAFFORDABLE_NOTE, WALL_MENU_TIP, ownBlast, wallOffered, blastOffered, blastPicture, gasIdentity, lightsWithFlash, noSimulationNote, plumeMenu, simulationOffered } from './stageRules';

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

describe('the Display menu\'s first choice', () => {
  const orion = getPreset('orion-10m')!.config;
  const merlin = getPreset('merlin-1d')!.config;
  const base = { hasSim: true, blastFallback: false, calm: false, plumeTip: 'plume tip', noSimTitle: 'no sim' };
  const never = () => {
    throw new Error('hasBlast read for an engine with no blast');
  };
  it('is the plume for an ordinary engine, and never builds the blast solver for one', () => {
    expect(plumeMenu(merlin, { ...base, hasBlast: never })).toEqual({ label: 'Plume', disabled: false, title: '', tip: 'plume tip' });
    expect(plumeMenu(merlin, { ...base, hasSim: false, hasBlast: never })).toEqual({ label: 'Plume', disabled: true, title: 'no sim', tip: 'plume tip' });
    expect(plumeMenu(merlin, { ...base, calm: true, blastFallback: true, hasBlast: never }).tip).toBe('plume tip');
    // A beam thruster has no gas: the menu says why, and no blast solver is built for it either.
    const nstar = getPreset('nstar')!.config;
    expect(plumeMenu(nstar, { ...base, hasBlast: never })).toEqual({ label: 'Plume', disabled: true, title: noSimulationNote(nstar.energy), tip: 'plume tip' });
  });
  it('is the blast for a plate engine, with why it is drawn when it is', () => {
    const blast = (o: Partial<typeof base> & { hasBlast?: () => boolean }) => plumeMenu(orion, { ...base, hasBlast: () => true, ...o });
    expect(blast({})).toEqual({ label: 'Blast', disabled: false, title: '', tip: BLAST_MENU_TIP });
    expect(blast({ blastFallback: true }).tip).toBe(`${BLAST_MENU_TIP} ${BLAST_UNAFFORDABLE_NOTE}`);
    expect(blast({ calm: true }).tip).toBe(`${BLAST_MENU_TIP} ${BLAST_CALM_NOTE}`);
    // Reduced motion is the reason while it is on, whatever happened before it.
    expect(blast({ calm: true, blastFallback: true }).tip).toBe(`${BLAST_MENU_TIP} ${BLAST_CALM_NOTE}`);
    expect(BLAST_CALM_NOTE).toBe('Your device asks for reduced motion, so the blast is drawn.');
    const none = blast({ hasBlast: () => false, calm: true });
    expect(none.disabled).toBe(true);
    expect(none.title).toBe("This browser can't run the gas simulation, so the blast is drawn instead.");
    expect(none.tip).toBe(BLAST_MENU_TIP);
  });
});

describe('a magnetic pulse engine’s blast, with its field shown as a wall', () => {
  const mmo = getPreset('mini-mag-orion')!.config;
  const orion = getPreset('orion-10m')!.config;
  const merlin = getPreset('merlin-1d')!.config;
  const base = { hasSim: true, hasBlast: () => true, blastFallback: false, calm: false, plumeTip: 'plume tip', noSimTitle: 'no sim' };

  it('is offered for a magnetic pulse engine and no other', () => {
    expect(wallOffered(mmo)).toBe(true);
    expect(wallOffered(orion)).toBe(false);
    expect(wallOffered(merlin)).toBe(false);
    // A plate engine's blast is still only a plate engine's.
    expect(blastOffered(mmo)).toBe(false);
  });

  it('counts with the plate engine’s as a blast of the engine’s own', () => {
    expect(ownBlast(mmo)).toBe(true);
    expect(ownBlast(orion)).toBe(true);
    expect(ownBlast(merlin)).toBe(false);
  });

  it('has the Blast menu, whose tooltip says the field is shown as a solid wall', () => {
    expect(plumeMenu(mmo, base)).toEqual({ label: 'Blast', disabled: false, title: '', tip: WALL_MENU_TIP });
    expect(WALL_MENU_TIP).toContain('solid wall');
    expect(plumeMenu(mmo, { ...base, calm: true }).tip).toBe(`${WALL_MENU_TIP} ${BLAST_CALM_NOTE}`);
    expect(plumeMenu(mmo, { ...base, blastFallback: true }).tip).toBe(`${WALL_MENU_TIP} ${BLAST_UNAFFORDABLE_NOTE}`);
    expect(plumeMenu(mmo, { ...base, hasBlast: () => false }).disabled).toBe(true);
  });
});

describe('the plasma thrusters\u2019 simulated plume', () => {
  const mpd = getPreset('princeton-mpd')!.config;
  const vasimr = getPreset('vx-200')!.config;
  const nstar = getPreset('nstar')!.config;
  const merlin = getPreset('merlin-1d')!.config;
  const base = { hasSim: true, hasBlast: () => { throw new Error('asked for a blast solver'); }, blastFallback: false, calm: false, plumeTip: 'plume tip', noSimTitle: 'no sim' };

  it('is offered for the MPD thruster and VASIMR and for nothing else', () => {
    expect(plasmaPlumeOffered(mpd)).toBe(true);
    expect(plasmaPlumeOffered(vasimr)).toBe(true);
    expect(plasmaPlumeOffered(nstar)).toBe(false);
    expect(plasmaPlumeOffered(merlin)).toBe(false);
  });

  it('leaves the gas simulation of the engine\u2019s inside off for them: they have none', () => {
    expect(simulationOffered(mpd)).toBe(false);
    expect(simulationOffered(vasimr)).toBe(false);
  });

  it('brings the Plume choice alive for them, with a tooltip that says the plasma is shown as a hot gas and comes out too wide', () => {
    const menu = plumeMenu(mpd, base);
    expect(menu).toEqual({ label: 'Plume', disabled: false, title: '', tip: PLASMA_MENU_TIP.mpd });
    expect(plumeMenu(vasimr, base).tip).toBe(PLASMA_MENU_TIP.vasimr);
    for (const tip of [PLASMA_MENU_TIP.mpd, PLASMA_MENU_TIP.vasimr]) {
      expect(tip).toContain('hot gas');
      expect(tip).toContain('narrower');
    }
    expect(PLASMA_MENU_TIP.vasimr).toContain('magnetic nozzle');
  });

  it('greys the Plume choice out for them where the browser cannot run the solver, and says so', () => {
    expect(plumeMenu(mpd, { ...base, hasSim: false })).toEqual({ label: 'Plume', disabled: true, title: 'no sim', tip: PLASMA_MENU_TIP.mpd });
  });

  it('tells the other two menus why they are off: these thrusters have no inside, the other beam thrusters no gas', () => {
    expect(noSimulationNote('mpd')).toBe(NO_INSIDE_NOTE);
    expect(noSimulationNote('vasimr')).toBe(NO_INSIDE_NOTE);
    expect(noSimulationNote('ion')).toBe(NO_SIMULATION_NOTE);
    expect(noSimulationNote('fragment')).toBe(NO_SIMULATION_NOTE);
  });

  it('is simulated only when it is chosen, there is a solver, and the thruster is running', () => {
    expect(plasmaPicture({ mode: 'sim', available: true, running: true })).toBe('sim');
    expect(plasmaPicture({ mode: 'drawn', available: true, running: true })).toBe('drawn');
    expect(plasmaPicture({ mode: 'sim', available: false, running: true })).toBe('drawn');
    expect(plasmaPicture({ mode: 'sim', available: true, running: false })).toBe('drawn');
  });

  it('says under the picture that the plasma is shown as a hot gas and the real plume is narrower', () => {
    expect(PLASMA_CAPTION.mpd).toBe('Plasma shown as a hot gas. The real plume, where measured, was about half as wide.');
    expect(PLASMA_CAPTION.vasimr).toBe('Plasma shown as a hot gas. The real plume is narrower, and the magnetic nozzle is drawn.');
  });
});

describe('the fission fragment rocket\u2019s followed fragments', () => {
  const dust = getPreset('ffre')!.config;
  const disks = getPreset('ffre-disks')!.config;
  const nstar = getPreset('nstar')!.config;
  const base = { hasSim: true, hasBlast: () => { throw new Error('asked for a blast solver'); }, blastFallback: false, calm: false, plumeTip: 'plume tip', noSimTitle: 'no sim' };

  it('are offered for the dust engine, whose magnets the study describes, and for nothing else', () => {
    expect(speckPlumeOffered(dust)).toBe(true);
    expect(speckPlumeOffered(disks)).toBe(false);
    expect(speckPlumeOffered(nstar)).toBe(false);
  });

  it('bring the Plume choice alive for it in any browser: following fragments needs no graphics-card solver', () => {
    expect(plumeMenu(dust, base)).toEqual({ label: 'Plume', disabled: false, title: '', tip: SPECK_MENU_TIP });
    expect(plumeMenu(dust, { ...base, hasSim: false }).disabled).toBe(false);
  });

  it('say in the tooltip what is followed, what is assumed, and that the study\u2019s authors dropped this shape', () => {
    expect(SPECK_MENU_TIP).toContain('real paths');
    expect(SPECK_MENU_TIP).toContain('assumed');
    expect(SPECK_MENU_TIP).toContain('3 in 100');
    expect(SPECK_MENU_TIP).toContain('dropped');
    expect(SPECK_MENU_TIP).toContain('Drawn:');
  });

  it('leave the fuel-disk engine\u2019s Plume choice off, and say why', () => {
    expect(plumeMenu(disks, base)).toMatchObject({ disabled: true, title: NO_DISK_MAGNET_NOTE });
    expect(NO_DISK_MAGNET_NOTE).toContain('no published magnet');
  });

  it('are shown only when chosen, and drawn where the device asks for less motion, which the tooltip then says', () => {
    expect(speckPicture({ mode: 'sim', calm: false })).toBe('sim');
    expect(speckPicture({ mode: 'drawn', calm: false })).toBe('drawn');
    expect(speckPicture({ mode: 'sim', calm: true })).toBe('drawn');
    expect(plumeMenu(dust, { ...base, calm: true }).tip).toBe(`${SPECK_MENU_TIP} ${SPECK_CALM_NOTE}`);
  });

  it('are framed closer than a plume: they are small things inside the engine, and a simulated plume\u2019s wide view would lose them', () => {
    expect(pictureZoom(0.5, true)).toBeCloseTo(0.8, 9);
    expect(pictureZoom(0.5, false)).toBe(0.5);
    expect(pictureZoom(1, true)).toBeCloseTo(1.6, 9);
  });

  it('are framed a little less close where the picture is short, as on a phone, to leave room under the engine for the words', () => {
    expect(pictureZoom(0.5, true, true)).toBeCloseTo(0.625, 9);
    expect(pictureZoom(0.5, false, true)).toBe(0.5);
  });

  it('leave the gas simulation of the inside off: the reactor has none', () => {
    expect(simulationOffered(dust)).toBe(false);
  });
});
