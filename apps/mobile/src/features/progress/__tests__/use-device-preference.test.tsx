/** A saved device preference reaches every mounted screen at once (SC-3 review: Customise Today → Today). */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { useDevicePreference } from '../use-device-preference';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => {
    mockStore.set(k, v);
  }),
}));

const parse = (raw: unknown) => (typeof raw === 'string' ? raw : 'default');
function Reader({ id, prefKey }: { id: string; prefKey: string }) {
  const pref = useDevicePreference(prefKey, parse, 'default');
  return (
    <Text testID={id} onPress={() => void pref.save('compact')}>
      {pref.value}
    </Text>
  );
}

it('updates a second mounted reader when the first saves', async () => {
  render(
    <>
      <Reader id="writer" prefKey="k1" />
      <Reader id="reader" prefKey="k1" />
    </>,
  );
  await act(async () => {});
  expect(screen.getByTestId('reader')).toHaveTextContent('default');
  await act(async () => fireEvent.press(screen.getByTestId('writer')));
  expect(screen.getByTestId('reader')).toHaveTextContent('compact');
});

it('reads each key on its own, so another member never sees this one’s value', async () => {
  mockStore.set('k2', JSON.stringify('mine'));
  render(
    <>
      <Reader id="writer" prefKey="k2" />
      <Reader id="reader" prefKey="k3" />
    </>,
  );
  await act(async () => {});
  expect(screen.getByTestId('writer')).toHaveTextContent('mine');
  expect(screen.getByTestId('reader')).toHaveTextContent('default');
});
