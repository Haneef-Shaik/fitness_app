import { sameTimeZone, zoneNameFrom } from '../time-zone';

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

describe('zoneNameFrom', () => {
  // Links are in here on purpose: an engine answers with another name for some of them.
  const NAMES = [
    ...Intl.supportedValuesOf('timeZone'),
    'Asia/Kolkata',
    'Asia/Calcutta',
    'Africa/Dar_es_Salaam',
    'America/Port-au-Prince',
    'America/Argentina/ComodRivadavia',
    'America/Knox_IN',
    'Antarctica/DumontDUrville',
    'Australia/ACT',
    'Brazil/DeNoronha',
    'Europe/Isle_of_Man',
    'Etc/GMT+10',
    'GB-Eire',
    'NZ-CHAT',
    'US/Eastern',
    'UTC',
  ];
  it('gives each name as it is written, whatever case it was typed in', () => {
    const wrong = NAMES.filter(
      (name) =>
        zoneNameFrom(name) !== name ||
        zoneNameFrom(name.toLowerCase()) !== name ||
        zoneNameFrom(` ${name.toUpperCase()} `) !== name,
    );
    expect(wrong).toEqual([]);
  });

  it.each(['', ' ', 'Mars/Olympus', 'Asia/Kol', '+05:30'])('%j is not a zone name', (text) => {
    expect(zoneNameFrom(text)).toBeNull();
  });
});
