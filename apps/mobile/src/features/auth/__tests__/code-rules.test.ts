import {
  CODE_LIFE_SECONDS,
  CODE_MAX_LENGTH,
  CODE_MIN_LENGTH,
  MAX_CODE_ATTEMPTS,
  afterWrongCode,
  attemptsLeft,
  codeDigits,
  codeProblem,
  codeStatus,
  newChallenge,
} from '../code-rules';
import { authFailureKey } from '../auth-rules';

// PRD 5.1: six to eight digits. The server decides the length, so the app accepts either and needs no release to follow it.
describe('the one-time code (six to eight digits; PRD 5.1: five minutes, five attempts)', () => {
  it('uses the specified defaults', () => {
    expect([CODE_MIN_LENGTH, CODE_MAX_LENGTH, CODE_LIFE_SECONDS, MAX_CODE_ATTEMPTS]).toEqual([
      6, 8, 300, 5,
    ]);
  });

  it('keeps only digits, at most eight, so a pasted "1234 5678" or an autofilled code works', () => {
    expect(codeDigits('1234 5678')).toBe('12345678');
    expect(codeDigits('12-34')).toBe('1234');
    expect(codeDigits('1234567890')).toBe('12345678');
    expect(codeDigits('abc')).toBe('');
  });

  it('takes a code of six, seven or eight digits and nothing shorter or longer', () => {
    for (const code of ['123456', '1234567', '12345678']) expect(codeProblem(code)).toBeNull();
    expect(codeProblem('12345')).toBe('authErrCodeFormat');
    expect(codeProblem('123456789')).toBe('authErrCodeFormat');
    expect(codeProblem('')).toBe('authErrCodeFormat');
    expect(codeProblem('1234567a')).toBe('authErrCodeFormat');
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

describe('what Auth says when a code goes wrong', () => {
  const failure = (code: string, status = 400) => ({
    code,
    status,
    message: 'raw server text must never show',
  });
  it.each([
    ['otp_expired', 403, 'authErrCodeWrong'],
    ['over_email_send_rate_limit', 429, 'authErrRateLimited'],
    ['weak_password', 422, 'authErrWeakPassword'],
    ['invalid_credentials', 400, 'authErrBadLogin'],
  ])('maps %s to %s', (code, status, key) => {
    expect(authFailureKey(failure(code, status))).toBe(key);
  });
});
