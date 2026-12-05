import { wavyArcPath, wavyLinePath } from '../wave-path';

/** The numbers of a path made of one M and any number of L commands, as [x, y] pairs. */
function points(path: string): [number, number][] {
  return path
    .split(/(?=[ML])/)
    .map((part) => part.slice(1).trim().split(/\s+/).map(Number) as [number, number]);
}

describe('wavyLinePath', () => {
  it('runs from 0 to the length, one wave per wavelength', () => {
    const pts = points(
      wavyLinePath({ length: 96, amplitude: 3, wavelength: 24, baseline: 10, phase: 0 }),
    );
    expect(pts[0]?.[0]).toBe(0);
    expect(pts[pts.length - 1]?.[0]).toBe(96);
    const ys = pts.map(([, y]) => y);
    expect(Math.min(...ys)).toBeCloseTo(7, 1);
    expect(Math.max(...ys)).toBeCloseTo(13, 1);
    // Four wavelengths cross the baseline eight times (twice a wave); a sample on the line is skipped.
    const sides = ys.map((y) => Math.sign(y - 10)).filter((side) => side !== 0);
    const crossings = sides.slice(1).filter((side, i) => side !== sides[i]).length;
    expect(Math.abs(crossings - 8)).toBeLessThanOrEqual(1);
  });

  it('travels: a full phase turn lands on the same shape, a half turn on the opposite one', () => {
    const base = { length: 48, amplitude: 3, wavelength: 24, baseline: 10 } as const;
    expect(wavyLinePath({ ...base, phase: 1 })).toBe(wavyLinePath({ ...base, phase: 0 }));
    expect(wavyLinePath({ ...base, phase: 0.5 })).not.toBe(wavyLinePath({ ...base, phase: 0 }));
  });

  it('is a straight line with no amplitude, and empty for no length', () => {
    const flat = points(
      wavyLinePath({ length: 30, amplitude: 0, wavelength: 24, baseline: 5, phase: 0.3 }),
    );
    expect(new Set(flat.map(([, y]) => y))).toEqual(new Set([5]));
    expect(wavyLinePath({ length: 0, amplitude: 3, wavelength: 24, baseline: 5, phase: 0 })).toBe(
      '',
    );
  });
});

describe('wavyArcPath', () => {
  const arc = {
    cx: 100,
    cy: 100,
    radius: 80,
    amplitude: 3,
    wavelength: 24,
    start: 0,
    sweep: 2 * Math.PI,
    phase: 0,
  };

  it('stays within the wave height of the radius, from the top of the ring', () => {
    const pts = points(wavyArcPath(arc));
    const radii = pts.map(([x, y]) => Math.hypot(x - 100, y - 100));
    expect(Math.min(...radii)).toBeGreaterThanOrEqual(76.9);
    expect(Math.max(...radii)).toBeLessThanOrEqual(83.1);
    expect(pts[0]?.[0]).toBeCloseTo(100, 0);
    expect(pts[0]?.[1]).toBeLessThan(100);
  });

  it('draws a whole number of waves around a full ring, so it closes without a kink', () => {
    const pts = points(wavyArcPath(arc));
    const first = pts[0] ?? [0, 0];
    const last = pts[pts.length - 1] ?? [0, 0];
    expect(Math.hypot(first[0] - last[0], first[1] - last[1])).toBeLessThan(1);
  });

  it('draws only the swept part, and nothing for no sweep', () => {
    const half = points(wavyArcPath({ ...arc, sweep: Math.PI }));
    const last = half[half.length - 1] ?? [0, 0];
    expect(last[0]).toBeCloseTo(100, 0);
    expect(last[1]).toBeGreaterThan(100);
    expect(wavyArcPath({ ...arc, sweep: 0 })).toBe('');
  });
});
