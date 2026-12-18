#!/usr/bin/env python3
"""SC-1.perf box 2: reads a probe run's evidence file and reports what the JS thread was doing around each press.

usage: python3 -I stall-report.py <probe evidence .md>

Input lines (all from the benchmark build with EXPO_PUBLIC_TAP_PROBE=1):
  FITLOG_SC1_TAP {...}            one per Log set press, with touchAtMs / handlerAtMs / durableAtMs
  FITLOG_SC1_TAP_STALL <s> <e>    the JS thread did not run a timer for >= 20 ms (an 8 ms timer, 4 ms tolerance)
  FITLOG_SC1_TAP_MARK <label> <t> a point on the same clock (a logger render, End rest press, onDurable start/end)
"""
import json
import re
import sys

taps, stalls, marks = [], [], []
for line in open(sys.argv[1], encoding='utf-8'):
    if m := re.search(r'FITLOG_SC1_TAP (\{.*\})', line):
        taps.append(json.loads(m.group(1)))
    elif m := re.search(r'FITLOG_SC1_TAP_STALL ([\d.]+) ([\d.]+)', line):
        stalls.append((float(m.group(1)), float(m.group(2))))
    elif m := re.search(r'FITLOG_SC1_TAP_MARK (\S+) ([\d.]+)', line):
        marks.append((float(m.group(2)), m.group(1)))
marks.sort()


def overlap(window, stall):
    return max(0.0, min(window[1], stall[1]) - max(window[0], stall[0]))


def pct(values, p):
    values = sorted(values)
    return values[max(1, -(-p * len(values) // 100)) - 1]


print(f'{len(taps)} Log set presses, {len(stalls)} stalls of 20 ms or more in the whole run')
# A press is delayed by a stall that overlaps [touch, handler start]; its write by one that overlaps [handler, durable].
to_handler = [(t['touchAtMs'], t['handlerAtMs']) for t in taps]
to_durable = [(t['handlerAtMs'], t['durableAtMs']) for t in taps]
hit_h = [(w, s) for w in to_handler for s in stalls if overlap(w, s) > 0]
hit_d = [(w, s) for w in to_durable for s in stalls if overlap(w, s) > 0]
print(f'stalls of 20 ms or more overlapping touch -> handler: {len(hit_h)} (presses affected: {len({w for w, _ in hit_h})})')
print(f'stalls of 20 ms or more overlapping handler -> durable: {len(hit_d)} (presses affected: {len({w for w, _ in hit_d})})')
blocked = [t['blockedBeforeHandlerMs'] for t in taps]
print(f'JS thread blocked inside touch -> handler (any length): p50 {pct(blocked, 50):.1f} ms, p95 {pct(blocked, 95):.1f} ms, max {max(blocked):.1f} ms')
print(f'touch -> handler: p50 {pct([t["touchToHandlerMs"] for t in taps], 50):.1f} ms, p95 {pct([t["touchToHandlerMs"] for t in taps], 95):.1f} ms')
print(f'longest stall in the run: {max(e - s for s, e in stalls):.0f} ms' if stalls else 'no stalls')


def last_mark(t):
    before = [(m, label) for m, label in marks if m <= t and label != 'render.logger']
    return before[-1] if before else (t, 'none')


def where(stall):
    t0, label = last_mark(stall[0])
    return f'{stall[1] - stall[0]:4.0f} ms, last mark before it: {label} ({stall[0] - t0:+.0f} ms)'


print('\nStalls of 20 ms or more that overlap a touch -> handler span (what the logger did last before each):')
for w, st in hit_h:
    print(f'  {overlap(w, st):4.0f} ms of the {w[1] - w[0]:.0f} ms wait; stall {where(st)}')
print('\nThe 10 longest stalls of the run:')
for st in sorted(stalls, key=lambda x: x[0] - x[1])[:10]:
    near = min(max(0.0, max(w[0] - st[1], st[0] - w[1])) for w in to_durable)
    print(f'  {where(st)}; {near:.0f} ms from the nearest Log set press')
