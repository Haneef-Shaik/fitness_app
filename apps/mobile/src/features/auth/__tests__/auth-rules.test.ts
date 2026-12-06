import {
  PASSWORD_MIN_LENGTH,
  adultCutoff,
  ageCheck,
  ageOn,
  authFailureKey,
  isNetworkFailure,
  emailProblem,
  passwordMeter,
  passwordProblem,
} from '../auth-rules';

describe('email and password rules (PRD 5.1)', () => {
  it('accepts a plain address and refuses blanks and malformed text', () => {
    expect(emailProblem('arjun@example.com')).toBeNull();
    expect(emailProblem('  arjun@example.com  ')).toBeNull();
    expect(emailProblem('')).toBe('authErrInvalidEmail');
    expect(emailProblem('arjun@')).toBe('authErrInvalidEmail');
    expect(emailProblem('not an address')).toBe('authErrInvalidEmail');
  });

  it('requires twelve characters and counts a pasted phrase with spaces', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(12);
    expect(passwordProblem('a'.repeat(11))).toBe('authErrPasswordShort');
    expect(passwordProblem('a'.repeat(12))).toBeNull();
    expect(passwordProblem('correct horse battery')).toBeNull();
  });

  it('fills the strength meter by length and variety, never to full for a short password', () => {
    expect(passwordMeter('')).toBe(0);
    expect(passwordMeter('short')).toBe(1);
    expect(passwordMeter('onlylowercaseletters')).toBe(3);
    expect(passwordMeter('Mixed case with 1 number')).toBe(4);
    expect(passwordMeter('A1!a1!a1!')).toBeLessThan(4);
  });
});

describe('adult check on the member local date (PRD 5.2)', () => {
  // 2026-12-06 12:00 UTC is already 2026-12-07 in Kolkata (17:30 +05:30 is the same day) and 2026-12-06 in New York.
  const now = new Date('2026-12-06T12:00:00Z');

  it('computes the cutoff as the same calendar day eighteen years earlier', () => {
    expect(adultCutoff('2026-12-06')).toBe('2008-12-06');
    expect(adultCutoff('2028-02-29')).toBe('2010-02-28'); // the server clamps a 29 February to the 28th
    expect(adultCutoff('2026-03-01')).toBe('2008-03-01');
  });

  it('allows exactly eighteen today and refuses one day short', () => {
    expect(ageCheck('2008-12-06', 'Asia/Kolkata', now)).toEqual({ ok: true });
    expect(ageCheck('2008-12-07', 'Asia/Kolkata', now)).toEqual({ ok: false, reason: 'under_18' });
  });

  it('uses the member zone: the same instant is a different local day on each side of the date line', () => {
    const instant = new Date('2026-12-06T23:00:00Z'); // 2026-12-07 in Kolkata, 2026-12-06 in New York
    expect(ageCheck('2008-12-07', 'Asia/Kolkata', instant)).toEqual({ ok: true });
    expect(ageCheck('2008-12-07', 'America/New_York', instant)).toEqual({
      ok: false,
      reason: 'under_18',
    });
  });

  it('refuses dates that do not exist, are in the future, or precede 1900', () => {
    expect(ageCheck('2008-02-30', 'Asia/Kolkata', now)).toEqual({ ok: false, reason: 'invalid' });
    expect(ageCheck('08-12-2000', 'Asia/Kolkata', now)).toEqual({ ok: false, reason: 'invalid' });
    expect(ageCheck('1899-12-31', 'Asia/Kolkata', now)).toEqual({ ok: false, reason: 'invalid' });
    expect(ageCheck('2030-01-01', 'Asia/Kolkata', now)).toEqual({ ok: false, reason: 'under_18' });
    expect(ageCheck('', 'Asia/Kolkata', now)).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('age in whole years for the target estimate', () => {
  it('counts a birthday only once it has arrived', () => {
    expect(ageOn('2001-08-12', '2026-08-11')).toBe(24);
    expect(ageOn('2001-08-12', '2026-08-12')).toBe(25);
    expect(ageOn('2000-02-29', '2026-02-28')).toBe(25);
  });
  it('is null for a date that is not real or is ahead of today', () => {
    expect(ageOn('2027-01-01', '2026-12-06')).toBeNull();
    expect(ageOn('2001-13-01', '2026-12-06')).toBeNull();
    expect(ageOn('', '2026-12-06')).toBeNull();
  });
});

describe('sign-in failures map to copy, never to raw server text', () => {
  const cases: readonly [string, { code?: string; status?: number; message?: string }][] = [
    [
      'authErrBadLogin',
      { code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' },
    ],
    [
      'authErrNotVerified',
      { code: 'email_not_confirmed', status: 400, message: 'Email not confirmed' },
    ],
    ['authErrRateLimited', { code: 'over_request_rate_limit', status: 429, message: 'rate' }],
    ['authErrRateLimited', { code: 'over_email_send_rate_limit', status: 429, message: 'rate' }],
    ['authErrWeakPassword', { code: 'weak_password', status: 422, message: 'Password should be' }],
    ['authErrNetwork', { message: 'Network request failed' }],
    [
      'authErrGeneric',
      { code: 'unexpected_failure', status: 500, message: 'database exploded at host x' },
    ],
  ];
  it.each(cases)('%s', (key, failure) => {
    expect(authFailureKey(failure)).toBe(key);
  });

  it('treats anything unknown as the generic failure and never echoes its text', () => {
    expect(authFailureKey(null)).toBe('authErrGeneric');
    expect(authFailureKey('boom')).toBe('authErrGeneric');
    expect(authFailureKey(new Error('secret internal text'))).toBe('authErrGeneric');
  });

  it('maps the server refusal of stale notice versions to its own copy', () => {
    expect(
      authFailureKey({
        code: '22023',
        message: 'Accept the current terms and privacy notice',
      }),
    ).toBe('authErrNoticesChanged');
  });

  it('a network failure is only a failure to reach the server, never an answer from it', () => {
    expect(isNetworkFailure(new TypeError('Network request failed'))).toBe(true);
    expect(isNetworkFailure({ message: 'TypeError: Failed to fetch', code: '' })).toBe(true);
    expect(isNetworkFailure({ message: 'Request timed out' })).toBe(true);
    // the server answered, whatever the text says
    expect(isNetworkFailure({ message: 'Network request failed', status: 502 })).toBe(false);
    expect(isNetworkFailure({ message: 'Network request failed', code: '57014' })).toBe(false);
    expect(isNetworkFailure({ message: 'permission denied', code: '42501' })).toBe(false);
    expect(isNetworkFailure(null)).toBe(false);
    expect(isNetworkFailure('Network request failed')).toBe(false);
  });

  it('maps the server under-18 refusal and a provider account clash', () => {
    expect(authFailureKey({ code: '22023', message: 'You must be at least 18' })).toBe(
      'authErrUnder18',
    );
    expect(authFailureKey({ status: 500, message: 'Error creating identity' })).toBe(
      'authErrProviderExists',
    );
  });
});
