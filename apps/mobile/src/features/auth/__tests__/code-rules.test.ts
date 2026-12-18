import {
  CODE_LENGTH,
  CODE_LIFE_SECONDS,
  MAX_CODE_ATTEMPTS,
  afterWrongCode,
  attemptsLeft,
  codeDigits,
  codeProblem,
  codeStatus,
  maskPhone,
  newChallenge,
  phoneProblem,
  toE164,
} from '../code-rules';
import { authFailureKey } from '../auth-rules';

describe('phone numbers (PRD 5.1: stored as E.164, default country India)', () => {
  it.each([
    ['98765 43210', '+919876543210'],
    ['9876543210', '+919876543210'],
    ['098765 43210', '+919876543210'],
    ['+91 98765 43210', '+919876543210'],
    ['91 9876543210', '+919876543210'],
    ['(98765) 43-210', '+919876543210'],
    ['  98765.43210 ', '+919876543210'],
  ])('reads %s as %s', (typed, expected) => {
    expect(toE164(typed)).toBe(expected);
    expect(phoneProblem(typed)).toBeNull();
  });

  it.each([
    '',
    '12345',
    '98765 4321',
    '98765 432101',
    '+44 7700 900123',
    'abcdefghij',
    '+91 98765',
    '++919876543210',
  ])('refuses %p', (typed) => {
    expect(toE164(typed)).toBeNull();
    expect(phoneProblem(typed)).toBe('authErrInvalidPhone');
  });

  it('does not judge the first digit: the carrier ranges are the SMS provider’s business', () => {
    expect(toE164('5550100001')).toBe('+915550100001');
  });

  it('shows only the last four digits of a number', () => {
    expect(maskPhone('+919876543210')).toBe('+91 ••••••3210');
    expect(maskPhone('+919876543210')).not.toContain('98765');
  });
});

describe('the one-time code (PRD 5.1: six digits, five minutes, five attempts)', () => {
  it('uses the specified defaults', () => {
    expect([CODE_LENGTH, CODE_LIFE_SECONDS, MAX_CODE_ATTEMPTS]).toEqual([6, 300, 5]);
  });

  it('keeps only digits, at most six, so a pasted "123 456" or an autofilled code works', () => {
    expect(codeDigits('123 456')).toBe('123456');
    expect(codeDigits('12-34')).toBe('1234');
    expect(codeDigits('1234567890')).toBe('123456');
    expect(codeDigits('abc')).toBe('');
  });

  it('asks for exactly six digits', () => {
    expect(codeProblem('123456')).toBeNull();
    expect(codeProblem('12345')).toBe('authErrCodeFormat');
    expect(codeProblem('')).toBe('authErrCodeFormat');
    expect(codeProblem('12345a')).toBe('authErrCodeFormat');
  });

  it('counts wrong codes without changing the challenge it started from, and locks at five', () => {
    const start = newChallenge(1_000);
    let challenge = start;
    for (let wrong = 1; wrong <= MAX_CODE_ATTEMPTS; wrong++) {
      expect(codeStatus(challenge, 1_000)).toBe('ready');
      challenge = afterWrongCode(challenge);
      expect(attemptsLeft(challenge)).toBe(MAX_CODE_ATTEMPTS - wrong);
    }
    expect(start.wrong).toBe(0);
    expect(codeStatus(challenge, 1_000)).toBe('locked');
    expect(attemptsLeft(afterWrongCode(challenge))).toBe(0);
  });

  it('expires five minutes after it was issued, to the second, and a fresh challenge starts clean', () => {
    const challenge = newChallenge(10_000);
    expect(codeStatus(challenge, 10_000 + CODE_LIFE_SECONDS * 1000 - 1)).toBe('ready');
    expect(codeStatus(challenge, 10_000 + CODE_LIFE_SECONDS * 1000)).toBe('expired');
    expect(
      codeStatus(
        newChallenge(10_000 + CODE_LIFE_SECONDS * 1000),
        10_000 + CODE_LIFE_SECONDS * 1000,
      ),
    ).toBe('ready');
  });

  it('reports a locked challenge as locked even when it is also expired (the member needs a new code either way)', () => {
    let challenge = newChallenge(0);
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) challenge = afterWrongCode(challenge);
    expect(codeStatus(challenge, CODE_LIFE_SECONDS * 1000 + 1)).toBe('locked');
  });
});

describe('what Auth says when a code or a phone goes wrong', () => {
  const failure = (code: string, status = 400) => ({
    code,
    status,
    message: 'raw server text must never show',
  });
  it.each([
    ['otp_expired', 403, 'authErrCodeWrong'],
    ['sms_send_failed', 422, 'authErrSmsFailed'],
    ['phone_not_confirmed', 400, 'authErrPhoneNotVerified'],
    ['over_sms_send_rate_limit', 429, 'authErrRateLimited'],
    ['over_email_send_rate_limit', 429, 'authErrRateLimited'],
    ['phone_provider_disabled', 400, 'authErrPhoneOff'],
    ['sms_provider_disabled', 400, 'authErrPhoneOff'],
    ['weak_password', 422, 'authErrWeakPassword'],
  ])('maps %s to %s', (code, status, key) => {
    expect(authFailureKey(failure(code, status))).toBe(key);
  });

  it('words a wrong password for a phone account as a number, not an email', () => {
    expect(authFailureKey(failure('invalid_credentials'))).toBe('authErrBadLogin');
    expect(authFailureKey(failure('invalid_credentials'), 'phone')).toBe('authErrBadPhoneLogin');
  });
});
