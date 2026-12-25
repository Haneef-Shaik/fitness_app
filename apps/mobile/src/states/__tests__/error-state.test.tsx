/** L-03: the error state, with a support reference that carries no stack trace or secret (PRD §19.3). */
import { fireEvent, screen } from '@testing-library/react-native';
import { renderKit, schemes, words } from '@/ui/__tests__/kit-harness';
import { ErrorState } from '../ErrorState';
import { supportReference } from '../support-reference';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));

describe('supportReference', () => {
  it('is FL- and eight capital hex digits', () => {
    expect(supportReference('7f3c2b1a-0d4e-4c55-9a10-b2c3d4e5f607')).toMatch(/^FL-[0-9A-F]{8}$/);
  });

  it('is the same for the same id and differs between ids', () => {
    expect(supportReference('op-1')).toBe(supportReference('op-1'));
    expect(supportReference('op-1')).not.toBe(supportReference('op-2'));
  });

  it('never repeats its input, even when the input is a secret or a stack trace', () => {
    const hostile = 'password=hunter2 at Object.<anonymous> (/app/src/pay.ts:12:3)';
    const reference = supportReference(hostile);
    expect(reference).toMatch(/^FL-[0-9A-F]{8}$/);
    expect(reference).not.toContain('hunter2');
    expect(reference).not.toContain('pay.ts');
  });

  it('gives an empty id a reference rather than throwing', () => {
    expect(supportReference('')).toMatch(/^FL-[0-9A-F]{8}$/);
  });
});

describe('ErrorState', () => {
  it.each(schemes)(
    'says what happened, offers a retry and shows the reference in %s',
    async (scheme) => {
      const retry = jest.fn();
      await renderKit(<ErrorState referenceId="op-1" onRetry={retry} />, { scheme });
      expect(screen.getByRole('header', { name: 'Couldn’t load this' })).toBeOnTheScreen();
      expect(screen.getByRole('alert')).toBeOnTheScreen();
      fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      expect(retry).toHaveBeenCalledTimes(1);
      const reference = screen.getByText(`Support reference: ${supportReference('op-1')}`);
      expect(reference.props.selectable).toBe(true);
    },
  );

  it('shows no stack trace and no raw error message, whatever the failure said', async () => {
    const failure = Object.assign(new Error('select * from members where token = sk_live_abc123'), {
      stack: 'Error: boom\n    at run (/srv/app/node_modules/pg/lib/client.js:531:17)',
    });
    await renderKit(<ErrorState referenceId="op-9" error={failure} onRetry={() => {}} />);
    const drawn = words().join(' | ');
    expect(drawn).not.toContain(failure.message);
    expect(drawn).not.toContain('sk_live');
    expect(drawn).not.toContain('select *');
    expect(drawn).not.toContain('client.js');
    expect(drawn).not.toContain('at run');
  });

  it('reads a lost connection the way the database client reports one: an object with an empty code', async () => {
    await renderKit(
      <ErrorState
        referenceId="op-1"
        error={{ message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' }}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText('Check your connection and try again.')).toBeOnTheScreen();
  });

  it('uses the error only to choose between a connection hint and the general words', async () => {
    const offline = await renderKit(
      <ErrorState
        referenceId="a"
        error={new TypeError('Network request failed')}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText('Check your connection and try again.')).toBeOnTheScreen();
    offline.unmount();
    await renderKit(
      <ErrorState referenceId="a" error={new Error('constraint violated')} onRetry={() => {}} />,
    );
    expect(
      screen.getByText('Something went wrong on our side. Try again in a moment.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText('constraint violated')).toBeNull();
  });

  it.each([
    ['a thrown string', 'boom: at x.js:1'],
    ['a plain object', { message: 'Network request failed', code: '57P01' }],
    [
      'a server message that only mentions a connection',
      new Error('database connection pool exhausted'),
    ],
    ['nothing', undefined],
  ])('gives %s the general words and shows none of it', async (_name, error) => {
    await renderKit(<ErrorState referenceId="a" error={error} onRetry={() => {}} />);
    expect(
      screen.getByText('Something went wrong on our side. Try again in a moment.'),
    ).toBeOnTheScreen();
    const drawn = words().join(' | ');
    expect(drawn).not.toContain('x.js');
    expect(drawn).not.toContain('57P01');
    expect(drawn).not.toContain('pool exhausted');
  });

  it('can explain a different failure and still keep the reference', async () => {
    await renderKit(
      <ErrorState
        referenceId="op-3"
        title="kitStateError"
        body="kitStateErrorBody"
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText('Couldn’t load')).toBeOnTheScreen();
    expect(screen.getByText('Check your connection and try again.')).toBeOnTheScreen();
    expect(screen.getByText(`Support reference: ${supportReference('op-3')}`)).toBeOnTheScreen();
  });
});
