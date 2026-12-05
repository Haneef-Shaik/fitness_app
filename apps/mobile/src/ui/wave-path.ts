/**
 * The geometry of M3 Expressive wavy progress (docs/22 §3), as plain functions of a phase so the
 * indicator can redraw on the UI thread: each is a worklet, and uses nothing but arithmetic.
 * `phase` is the travel, in whole waves: 1 draws the shape it drew at 0, so a loop is seamless.
 */

/** Distance between sampled points along the stroke, in dp; fine enough that the polyline reads as a curve. */
const STEP = 2;

export interface WavyLine {
  readonly length: number;
  readonly amplitude: number;
  readonly wavelength: number;
  /** The y of the wave's centre line. */
  readonly baseline: number;
  readonly phase: number;
}

/** A horizontal wave from x = 0 to `length`; '' when there is nothing to draw. */
export function wavyLinePath({ length, amplitude, wavelength, baseline, phase }: WavyLine): string {
  'worklet';
  if (!(length > 0)) return '';
  let path = '';
  for (let x = 0; x < length + STEP; x += STEP) {
    const at = Math.min(x, length);
    const y = baseline + amplitude * Math.sin(2 * Math.PI * (at / wavelength - phase));
    path += `${path ? 'L' : 'M'}${at.toFixed(2)} ${y.toFixed(2)}`;
    if (at === length) break;
  }
  return path;
}

export interface WavyArc {
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly amplitude: number;
  readonly wavelength: number;
  /** Radians clockwise from the top of the ring. */
  readonly start: number;
  /** Radians swept clockwise; a whole turn is 2π. */
  readonly sweep: number;
  readonly phase: number;
}

/** A wave around a ring (or part of it); a whole number of waves fit the full circle. '' for no sweep. */
export function wavyArcPath({
  cx,
  cy,
  radius,
  amplitude,
  wavelength,
  start,
  sweep,
  phase,
}: WavyArc): string {
  'worklet';
  if (!(sweep > 0) || !(radius > 0)) return '';
  const waves = Math.max(1, Math.round((2 * Math.PI * radius) / wavelength));
  const steps = Math.max(2, Math.ceil((sweep * radius) / STEP));
  let path = '';
  for (let i = 0; i <= steps; i += 1) {
    const angle = (sweep * i) / steps;
    const r = radius + amplitude * Math.sin(waves * (start + angle) - 2 * Math.PI * phase);
    const theta = start + angle;
    const x = cx + r * Math.sin(theta);
    const y = cy - r * Math.cos(theta);
    path += `${path ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return path;
}
