import { fireEvent, screen, within } from '@testing-library/react-native';
import { Text } from 'react-native';
import { ListRow } from '../ListRow';
import { flat, iconNames, renderKit, schemes } from './kit-harness';

// Reanimated needs its native worklets runtime, which Jest lacks; DS-3's deterministic fake stands in.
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

describe('ListRow display', () => {
  it.each(schemes)(
    'shows its title and supporting text, with nothing to press (%s)',
    async (scheme) => {
      await renderKit(<ListRow title="Bench press" supporting="3 sets · last 80 kg" />, { scheme });
      expect(screen.getByText('Bench press')).toBeVisible();
      expect(screen.getByText('3 sets · last 80 kg')).toBeVisible();
      expect(screen.queryAllByRole('button')).toHaveLength(0);
    },
  );

  it('puts the leading mark and the trailing words around the text', async () => {
    await renderKit(
      <ListRow title="Bench press" leading={<Text>MARK</Text>} trailingText="80 kg" />,
    );
    expect(screen.getByText('MARK')).toBeOnTheScreen();
    expect(screen.getByText('80 kg')).toBeVisible();
  });

  it('sits on the list corner token, and grows with its text', async () => {
    await renderKit(<ListRow title="Bench press" testID="row" />, { fontScale: 2 });
    const style = flat(screen.getByTestId('row').props.style);
    expect(style.borderRadius).toBe(20);
    expect(style.height).toBeUndefined();
  });

  it('puts its figure and trailing words under the text at large text, so a name is never split', async () => {
    const row = (
      <ListRow title="Barbell bench press" figure="101.3 kg" trailingText="Cash" testID="row" />
    );
    const under = () =>
      within(screen.getByTestId('list-row-text')).queryAllByText(/101\.3 kg|Cash/).length;
    await renderKit(row);
    expect(under()).toBe(0);
    screen.unmount();
    await renderKit(row, { fontScale: 2 });
    expect(under()).toBe(2);
    expect(screen.getAllByText(/101\.3 kg|Cash/)).toHaveLength(2);
  });
});

describe('ListRow as a control', () => {
  it('is one button naming its title, supporting text and trailing words', async () => {
    const press = jest.fn();
    await renderKit(
      <ListRow
        title="Bench press"
        supporting="3 sets"
        trailingText="80 kg"
        onPress={press}
        testID="row"
      />,
    );
    const row = screen.getByRole('button', { name: 'Bench press, 3 sets, 80 kg' });
    fireEvent.press(row);
    expect(press).toHaveBeenCalledTimes(1);
  });

  it('is at least 56 dp tall to touch, and shows a chevron that it opens something', async () => {
    await renderKit(<ListRow title="Bench press" onPress={jest.fn()} />);
    const row = screen.getByRole('button', { name: 'Bench press' });
    expect(Number(flat(row.props.style).minHeight)).toBeGreaterThanOrEqual(56);
    expect(iconNames()).toEqual(['chevron_right']);
  });

  it('keeps a disabled row unavailable', async () => {
    const press = jest.fn();
    await renderKit(<ListRow title="Bench press" onPress={press} disabled />);
    fireEvent.press(screen.getByRole('button', { name: 'Bench press' }));
    expect(press).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Bench press' })).toBeDisabled();
  });

  it('moves nothing with Reduce Motion, even pressed', async () => {
    const { scheduled } = jest.requireActual('@/motion/__tests__/reanimated-fake');
    await renderKit(<ListRow title="Bench press" onPress={jest.fn()} />, { reduced: true });
    const row = screen.getByRole('button', { name: 'Bench press' });
    fireEvent(row, 'pressIn');
    fireEvent(row, 'pressOut');
    expect(scheduled).toEqual([]);
  });
});

describe('ListRow press motion', () => {
  it('dips on press-in when motion is allowed, which Reduce Motion then withholds', async () => {
    const { scheduled } = jest.requireActual('@/motion/__tests__/reanimated-fake');
    await renderKit(<ListRow title="Bench press" onPress={jest.fn()} />);
    fireEvent(screen.getByRole('button', { name: 'Bench press' }), 'pressIn');
    expect(scheduled.length).toBeGreaterThan(0);
  });
});
