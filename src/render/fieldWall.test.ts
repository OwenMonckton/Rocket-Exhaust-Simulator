import { describe, expect, it } from 'vitest';
import { NO_WALL, WALL_SHRINK_MIN, wallPush, wallRows, wallShrink } from './fieldWall';

describe('how far the wall is shrunk toward the pellet', () => {
  it('stands at the coils when the blast is all the field can hold', () => {
    expect(wallShrink(1)).toBe(1);
  });

  it('goes as the cube root of the blast’s energy over what the field holds', () => {
    expect(wallShrink(0.125)).toBeCloseTo(0.5, 12);
    expect(wallShrink(0.512)).toBeCloseTo(0.8, 12);
  });

  it('is never less than a quarter, however strong the field', () => {
    expect(WALL_SHRINK_MIN).toBe(0.25);
    expect(wallShrink(0.001)).toBe(0.25);
    expect(wallShrink(0)).toBe(0.25);
    expect(wallShrink(NaN)).toBe(0.25);
  });

  it('is never past the coils: over one the field is broken, which is the caller’s to say', () => {
    expect(wallShrink(3)).toBe(1);
  });
});

/** A nozzle line over columns 10 to 29 of 40, cells of 0.1 from x = 0. */
function line(radius: (x: number) => number): Float32Array {
  const l = new Float32Array(40);
  for (let i = 10; i < 30; i++) l[i] = radius((i + 0.5) * 0.1);
  return l;
}

describe('the wall’s open rows in each column', () => {
  it('at full size follows the nozzle’s line, is shut forward of it and absent aft of it', () => {
    const rows = wallRows(line(() => 1), 0.1, 0, 2, 1);
    for (let i = 0; i < 10; i++) expect(rows[i]).toBe(0);
    for (let i = 10; i < 30; i++) expect(rows[i]).toBe(10);
    for (let i = 30; i < 40; i++) expect(rows[i]).toBe(NO_WALL);
  });

  it('shrunk by half is half as wide and half as long, about the point the pellet goes off at', () => {
    // The line runs from x = 1.05 to 2.95; about x = 2 at a half that is 1.525 to 2.475.
    const rows = wallRows(line(() => 1), 0.1, 0, 2, 0.5);
    for (let i = 0; i < 15; i++) expect(rows[i]).toBe(0);
    for (let i = 15; i < 25; i++) expect(rows[i]).toBe(5);
    for (let i = 25; i < 40; i++) expect(rows[i]).toBe(NO_WALL);
  });

  it('keeps the nozzle’s shape as it shrinks', () => {
    // A cone whose radius is x. At a half about x = 2, the wall at x = 2.05 is the line's
    // point at 2.1 brought in: radius 1.05, so 11 rows have their centres inside it.
    const rows = wallRows(line((x) => x), 0.1, 0, 2, 0.5);
    expect(rows[20]).toBe(11);
  });

  it('counts the grid’s forward margin', () => {
    const rows = wallRows(line(() => 1), 0.1, 0.5, 1.5, 1);
    expect(rows[9]).toBe(0);
    expect(rows[10]).toBe(10);
  });

  it('is no wall anywhere when the nozzle has no line', () => {
    const rows = wallRows(new Float32Array(40), 0.1, 0, 2, 1);
    for (let i = 0; i < 40; i++) expect(rows[i]).toBe(NO_WALL);
  });
});

describe('the push on the wall from the pressure on its faces', () => {
  const grid = (rows: number[], ny: number) => ({ rows: Float32Array.from(rows), total: new Float32Array(rows.length * ny).fill(1), ny });

  it('is the pressure on the shut front, over its whole disc, pushing forward', () => {
    const g = grid([0, 3, 3, 3, 3, 3], 6);
    expect(wallPush(g.total, g.rows, 6, g.ny, 0.1)).toBeCloseTo(Math.PI * 0.3 * 0.3, 10);
  });

  it('takes off the pressure on a face that looks forward', () => {
    // A bowl that narrows aft from 3 rows to 1: the step faces forward and is pushed aft.
    const g = grid([0, 3, 3, 1, 1, 1], 6);
    expect(wallPush(g.total, g.rows, 6, g.ny, 0.1)).toBeCloseTo(Math.PI * 0.1 * 0.1, 10);
  });

  it('adds the pressure on a face that looks aft where the bowl widens', () => {
    const g = grid([0, 1, 1, 3, 3, 3], 6);
    expect(wallPush(g.total, g.rows, 6, g.ny, 0.1)).toBeCloseTo(Math.PI * 0.3 * 0.3, 10);
  });

  it('weighs each cell’s pressure by its own ring of the face', () => {
    const g = grid([0, 2, 2], 4);
    g.total[0 * 3 + 1] = 5;
    g.total[1 * 3 + 1] = 2;
    expect(wallPush(g.total, g.rows, 3, g.ny, 0.1)).toBeCloseTo(Math.PI * 0.01 * (5 * 1 + 2 * 3), 10);
  });

  it('counts the rim where the wall ends, which looks aft: the gas does press on it', () => {
    // Three open rows, then no wall: rows 3 to 5 of the column after are against the wall's end.
    const g = grid([0, 3, 3, NO_WALL], 6);
    expect(wallPush(g.total, g.rows, 4, g.ny, 0.1)).toBeCloseTo(Math.PI * 0.6 * 0.6, 10);
  });

  it('counts nothing for the grid’s own edge or for open space', () => {
    const g = grid([NO_WALL, NO_WALL, NO_WALL], 4);
    expect(wallPush(g.total, g.rows, 3, g.ny, 0.1)).toBe(0);
  });
});
