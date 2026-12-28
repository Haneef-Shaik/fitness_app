import { screen } from '@testing-library/react-native';
import { AppText } from '@/ui';
import { flat, renderKit } from '@/ui/__tests__/kit-harness';
import { DayWorkoutCard } from '../parts/DayWorkoutCard';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 360, height: 800, scale: 3, fontScale: 1 })),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));

const sizeOf = (text: string) => flat(screen.getByText(text).props.style).fontSize as number;

test.each([
  [1, 'as large as'],
  [2, 'smaller than'],
])(
  'at %s x text the title is %s a headline: at 200%% "shoulders" ran over a small phone’s line',
  async (fontScale, compared) => {
    await renderKit(
      <>
        <AppText variant="headline">A headline</AppText>
        <DayWorkoutCard when="Today" name="Push day" title="Chest, shoulders and arms" />
      </>,
      { fontScale },
    );
    const title = sizeOf('Chest, shoulders and arms');
    if (compared === 'smaller than') expect(title).toBeLessThan(sizeOf('A headline'));
    else expect(title).toBe(sizeOf('A headline'));
  },
);
