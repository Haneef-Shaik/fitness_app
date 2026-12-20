import { createStartupTrace } from '../startup-trace';

describe('startup trace', () => {
  it('writes nothing when it is off', () => {
    const lines: string[] = [];
    const trace = createStartupTrace(
      false,
      (line) => lines.push(line),
      () => 1000,
    );
    trace.mark('fonts');
    expect(lines).toEqual([]);
  });

  it('writes one FLTRACE line per mark with the name, the milliseconds since the first mark and the wall clock', () => {
    const lines: string[] = [];
    let clock = 5000;
    const trace = createStartupTrace(
      true,
      (line) => lines.push(line),
      () => clock,
    );
    trace.mark('layout');
    clock = 5250;
    trace.mark('fonts');
    expect(lines).toEqual(['FLTRACE layout 0 5000', 'FLTRACE fonts 250 5250']);
  });

  it('marks each name once, so a re-render does not repeat a stage', () => {
    const lines: string[] = [];
    const trace = createStartupTrace(
      true,
      (line) => lines.push(line),
      () => 1,
    );
    trace.mark('today');
    trace.mark('today');
    expect(lines).toHaveLength(1);
  });
});
