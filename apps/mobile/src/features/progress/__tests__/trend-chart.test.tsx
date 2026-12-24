/** The trend chart marks one point loudly: the latest measured one, until the member picks another. */
import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { TrendChart, type ChartPoint } from '../TrendChart';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));

const point = (key: string, value: number | null): ChartPoint => ({
  key,
  value,
  title: key,
  valueText: `${value}`,
  label: `point ${key}`,
});
const fill = (key: string) =>
  StyleSheet.flatten(screen.getByTestId(`trend-dot-${key}`).props.style).backgroundColor;

it('marks the latest measured point, then the one picked', async () => {
  await renderKit(<TrendChart points={[point('a', 80), point('b', 79), point('c', null)]} />);
  const latest = fill('b');
  const quiet = fill('a');
  expect(latest).not.toBe(quiet);
  fireEvent.press(screen.getByLabelText('point a'));
  expect(fill('a')).toBe(latest);
  expect(fill('b')).toBe(quiet);
});
