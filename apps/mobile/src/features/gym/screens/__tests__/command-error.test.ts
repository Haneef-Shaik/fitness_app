import { commandErrorKey, isConnectionProblem } from '../command-error';

const coded = (code: string, message = 'Raw server text with table gym_members') =>
  Object.assign(new Error(message), { code });

describe('commandErrorKey: a failed command is shown as plain words, never the server text', () => {
  test.each([
    ['PT409', 'ownErrChanged'],
    ['40001', 'ownErrChanged'],
    ['PT423', 'ownErrReadOnly'],
    ['42501', 'ownErrDenied'],
    ['PT403', 'ownErrDenied'],
    ['PT404', 'ownErrDenied'],
    ['PT422', 'ownErrRejected'],
    ['22023', 'ownErrRejected'],
    ['23505', 'ownErrChanged'],
    ['PGRST301', 'ownErrGeneral'],
  ])('%s is %s', (code, key) => {
    expect(commandErrorKey(coded(code))).toBe(key);
  });

  test('a network failure says nothing was saved', () => {
    expect(commandErrorKey(new Error('Network request failed'))).toBe('ownErrOffline');
  });

  // postgrest-js reports a failed fetch as a PostgrestError: an empty code and the message prefixed with the cause's name.
  test.each([
    { code: '', message: 'TypeError: Network request failed', details: '', hint: '' },
    { code: '', message: 'TypeError: Failed to fetch' },
    { message: 'AbortError: Aborted' },
  ])('a real failed-fetch shape is a connection problem: %j', (shape) => {
    const error = Object.assign(new Error(shape.message), shape);
    expect(isConnectionProblem(error)).toBe(true);
    expect(commandErrorKey(error)).toBe('ownErrOffline');
    expect(isConnectionProblem({ ...shape })).toBe(true);
  });

  test('an answer from the server with a status code is never read as a connection problem, whatever its text says', () => {
    expect(isConnectionProblem(coded('PT422', 'Network request failed'))).toBe(false);
    expect(commandErrorKey(coded('PT409', 'Failed to fetch'))).toBe('ownErrChanged');
  });

  test('anything else is the general message', () => {
    expect(commandErrorKey(new Error('boom'))).toBe('ownErrGeneral');
    expect(commandErrorKey(null)).toBe('ownErrGeneral');
    expect(commandErrorKey('text')).toBe('ownErrGeneral');
  });
});
