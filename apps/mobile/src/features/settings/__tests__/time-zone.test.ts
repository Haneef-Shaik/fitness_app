import { sameTimeZone } from '../time-zone';

const NOW = new Date('2026-12-25T06:00:00Z');

it.each([
  ['Asia/Calcutta', 'Asia/Kolkata', true],
  ['Asia/Kolkata', 'Asia/Kolkata', true],
  ['Asia/Kolkata', 'Asia/Colombo', true],
  ['Asia/Kolkata', 'Asia/Dubai', false],
  // The same time in December, an hour apart in July.
  ['Europe/London', 'Africa/Abidjan', false],
  ['Asia/Kolkata', 'Not/AZone', false],
])('%s and %s: %s', (a, b, same) => {
  expect(sameTimeZone(a, b, NOW)).toBe(same);
});
