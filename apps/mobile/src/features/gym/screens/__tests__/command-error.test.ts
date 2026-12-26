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

  test('an operation the server already holds is said as saved before, not as bad details', () => {
    expect(commandErrorKey(coded('22023', 'Command ID reused'))).toBe('deskErrSavedBefore');
  });

  test('a network failure says it may not be saved', () => {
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

  // Found on the Android emulator in airplane mode: the real failure did not read as "no connection", so the offline
  // payment path never started. The native fetch can word its failure any way, so an empty code (what postgrest-js
  // gives when no usable answer came back) counts on its own, and so do the platforms' own words.
  test.each([
    {
      code: '',
      message: 'FetchError: java.net.ConnectException: Failed to connect to /10.0.2.2:59021',
    },
    { code: '', message: 'TypeError: a wording nobody has seen before' },
    { code: '', message: '' },
    { message: 'Failed to connect to /10.0.2.2:59021' },
    { message: 'Unable to resolve host "api.example.test": No address associated with hostname' },
    { message: 'The Internet connection appears to be offline.' },
    { message: 'The network connection was lost.' },
    { message: 'Network is unreachable' },
    { message: 'Software caused connection abort' },
    { message: 'Connection refused' },
  ])(
    'whatever the platform words it, no answer from the server is a connection problem: %j',
    (shape) => {
      const error = Object.assign(new Error(shape.message), shape);
      expect(isConnectionProblem(error)).toBe(true);
      expect(commandErrorKey(error)).toBe('ownErrOffline');
    },
  );

  test('our own errors, which carry no code, are not read as a connection problem', () => {
    expect(isConnectionProblem(new Error('Invalid gym account response'))).toBe(false);
    expect(isConnectionProblem({ message: 'Sign-in is temporarily unavailable.' })).toBe(false);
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
