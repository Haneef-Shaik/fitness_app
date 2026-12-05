import { commandErrorKey } from '../command-error';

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

  test('anything else is the general message', () => {
    expect(commandErrorKey(new Error('boom'))).toBe('ownErrGeneral');
    expect(commandErrorKey(null)).toBe('ownErrGeneral');
    expect(commandErrorKey('text')).toBe('ownErrGeneral');
  });
});
