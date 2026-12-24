/**
 * Text on a filled card reads in that card's ink without each screen asking for it: a lime (`accent`) or
 * olive (`tonal`) card with the default near-white surface ink is unreadable (the gym card shipped that way).
 */
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { StyleSheet } from 'react-native';
import { createTheme } from '@/theme/theme';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { momentum } from '@/theme/themes/momentum';
import { AppButton } from '../AppButton';
import { AppText } from '../AppText';
import { Card } from '../Card';
import { Figure } from '@/features/progress/Figure';
import { ListRow } from '../ListRow';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(() => 'dark'),
}));
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);

const { colors } = createTheme(momentum, 'dark', 'ios');

async function renderCard(element: ReactElement) {
  const store = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await store.hydrate();
  render(<ThemeProvider store={store}>{element}</ThemeProvider>);
}
const inkOf = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style).color;

describe('text on a filled card', () => {
  it.each(['default', 'muted', 'accent', 'error'] as const)(
    'reads in the accent ink on an accent card (%s tone)',
    async (tone) => {
      await renderCard(
        <Card tone="accent">
          <AppText tone={tone}>words</AppText>
        </Card>,
      );
      expect(inkOf('words')).toBe(colors.onPrimaryContainer);
    },
  );

  it.each(['default', 'muted', 'accent'] as const)(
    'reads in the tonal ink on a tonal card (%s tone)',
    async (tone) => {
      await renderCard(
        <Card tone="tonal">
          <AppText tone={tone}>words</AppText>
        </Card>,
      );
      expect(inkOf('words')).toBe(colors.onSecondaryContainer);
    },
  );

  it('writes an error in the tonal ink, because red fails contrast on that fill', async () => {
    await renderCard(
      <Card tone="tonal">
        <AppText tone="error">words</AppText>
      </Card>,
    );
    expect(inkOf('words')).toBe(colors.onSecondaryContainer);
  });

  it('writes a measured figure unit in the card ink', async () => {
    await renderCard(
      <Card tone="tonal">
        <Figure value={78} unit="kg" />
      </Card>,
    );
    expect(inkOf('kg')).toBe(colors.onSecondaryContainer);
  });

  it('keeps the surface inks on a plain card', async () => {
    await renderCard(
      <Card>
        <AppText>words</AppText>
        <AppText tone="muted">quiet</AppText>
      </Card>,
    );
    expect(inkOf('words')).toBe(colors.onSurface);
    expect(inkOf('quiet')).toBe(colors.onSurfaceVariant);
  });

  it('returns to the surface ink on a plain card nested in an accent card', async () => {
    await renderCard(
      <Card tone="accent">
        <Card>
          <AppText>words</AppText>
        </Card>
      </Card>,
    );
    expect(inkOf('words')).toBe(colors.onSurface);
  });

  it('leaves a list row, which has its own surface, in the surface inks', async () => {
    await renderCard(
      <Card tone="accent">
        <ListRow title="Row" supporting="More" />
      </Card>,
    );
    expect(inkOf('Row')).toBe(colors.onSurface);
    expect(inkOf('More')).toBe(colors.onSurfaceVariant);
  });

  it('lets a colour the screen asks for win', async () => {
    await renderCard(
      <Card tone="accent">
        <AppText style={{ color: colors.error }}>words</AppText>
      </Card>,
    );
    expect(inkOf('words')).toBe(colors.error);
  });

  const fillOf = (name: string) => {
    const style = screen.getByRole('button', { name }).props.style;
    return StyleSheet.flatten(style).backgroundColor;
  };

  const borderOf = (name: string) =>
    StyleSheet.flatten(screen.getByRole('button', { name }).props.style).borderColor;

  // A screen's "secondary" button is often the only one on its hero card ("Start workout"), so it stays loud.
  it.each(['primary', 'secondary'] as const)(
    'inverts a %s button on an accent card so it is the loudest thing on it',
    async (variant) => {
      await renderCard(
        <Card tone="accent">
          <AppButton label="Go" variant={variant} onPress={() => {}} />
        </Card>,
      );
      expect(fillOf('Go')).toBe(colors.onPrimaryContainer);
      expect(inkOf('Go')).toBe(colors.primaryContainer);
    },
  );

  it.each([
    ['accent', 'outline', colors.onPrimaryContainer],
    ['tonal', 'secondary', colors.onSecondaryContainer],
    ['tonal', 'outline', colors.onSecondaryContainer],
  ] as const)(
    'draws an %s card’s %s button as an outline, so it never competes with the primary one',
    async (tone, variant, ink) => {
      await renderCard(
        <Card tone={tone}>
          <AppButton label="Discard" variant={variant} onPress={() => {}} />
        </Card>,
      );
      expect(fillOf('Discard')).toBeUndefined();
      expect(inkOf('Discard')).toBe(ink);
      expect(borderOf('Discard')).toBe(ink);
    },
  );

  it.each([
    ['accent', colors.onPrimaryContainer, colors.primaryContainer],
    ['tonal', colors.onSecondaryContainer, colors.secondaryContainer],
  ] as const)(
    'shows focus on an outlined button on an %s card by filling it',
    async (tone, ink, card) => {
      await renderCard(
        <Card tone={tone}>
          <AppButton label="How" variant="outline" onPress={() => {}} />
        </Card>,
      );
      fireEvent(screen.getByRole('button', { name: 'How' }), 'focus');
      expect(fillOf('How')).toBe(ink);
      expect(inkOf('How')).toBe(card);
    },
  );

  it('draws an outline button on an accent card in the card ink', async () => {
    await renderCard(
      <Card tone="accent">
        <AppButton label="How" variant="outline" onPress={() => {}} />
      </Card>,
    );
    expect(inkOf('How')).toBe(colors.onPrimaryContainer);
  });

  it('leaves buttons off a filled card as they were', async () => {
    await renderCard(
      <Card>
        <AppButton label="Go" onPress={() => {}} />
      </Card>,
    );
    expect(fillOf('Go')).toBe(colors.primaryContainer);
    expect(inkOf('Go')).toBe(colors.onPrimaryContainer);
  });
});
