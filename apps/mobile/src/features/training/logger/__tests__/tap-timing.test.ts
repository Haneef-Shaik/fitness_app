import { TAP_BENCHMARK, TAP_LINE, tapLine } from '../tap-timing';

describe('tap timing line (SC-1 box 3)', () => {
  it('is off in every build made without the benchmark flag', () => {
    expect(TAP_BENCHMARK).toBe(false);
  });

  it('reports touch to the durable acknowledgement, and the parts around it', () => {
    const line = tapLine(
      { touchMs: 1000, handlerMs: 1012, durableMs: 1040, resumedMs: 1090 },
      's1',
      3,
    );
    expect(line.startsWith(`${TAP_LINE} `)).toBe(true);
    expect(JSON.parse(line.slice(TAP_LINE.length + 1))).toEqual({
      session: 's1',
      index: 3,
      touchToDurableMs: 40,
      touchToHandlerMs: 12,
      handlerToDurableMs: 28,
      touchToResumeMs: 90,
    });
  });

  it('adds the JS stall figures only when a probe build supplies them', () => {
    const line = tapLine(
      {
        touchMs: 0,
        handlerMs: 30,
        durableMs: 60,
        resumedMs: 90,
        blockedBeforeHandlerMs: 12,
        blockedHandlerToDurableMs: 5,
      },
      's1',
      0,
    );
    expect(JSON.parse(line.slice(TAP_LINE.length + 1))).toMatchObject({
      blockedBeforeHandlerMs: 12,
      blockedHandlerToDurableMs: 5,
    });
  });
});
