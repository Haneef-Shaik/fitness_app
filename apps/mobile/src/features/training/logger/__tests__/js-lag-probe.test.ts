import { TAP_PROBE, createLagProbe, lagProbe } from '../js-lag-probe';

const probe = () => createLagProbe({ periodMs: 8, thresholdMs: 4, startMs: 0 });

describe('JS-thread stall probe (SC-1.perf box 2)', () => {
  it('is off in every build made without the probe flag', () => {
    expect(TAP_PROBE).toBe(false);
    expect(lagProbe()).toBeNull();
  });

  it('records nothing while the timer keeps its period', () => {
    const p = probe();
    for (let t = 8; t <= 80; t += 8) p.tick(t + 2);
    expect(p.stalls()).toEqual([]);
    expect(p.blockedWithin(0, 100)).toBe(0);
  });

  it('records a late tick as a stall that starts when the timer should have run', () => {
    const p = probe();
    p.tick(8);
    p.tick(16);
    p.tick(66); // the thread was busy from 24 to 66
    expect(p.stalls()).toEqual([{ startMs: 24, endMs: 66 }]);
  });

  it('sums only the part of a stall inside the span asked for', () => {
    const p = probe();
    p.tick(8);
    p.tick(58); // blocked 16..58
    expect(p.blockedWithin(0, 10)).toBe(0);
    expect(p.blockedWithin(30, 40)).toBe(10);
    expect(p.blockedWithin(50, 200)).toBe(8);
    expect(p.blockedWithin(0, 200)).toBe(42);
  });

  it('ignores a gap within the tolerance', () => {
    const p = probe();
    p.tick(8);
    p.tick(19); // 11 ms gap: period 8 + 3, under the 4 ms threshold
    expect(p.stalls()).toEqual([]);
  });

  it('keeps the newest stalls only', () => {
    const p = probe();
    let t = 0;
    for (let i = 0; i < 600; i++) {
      t += 100;
      p.tick(t);
    }
    expect(p.stalls().length).toBe(512);
    expect(p.stalls().at(-1)?.endMs).toBe(60000);
  });
});
