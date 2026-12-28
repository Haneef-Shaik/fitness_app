import { Platform } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { SetPad } from '@/features/training/logger/SetPad';
import { draftFrom } from '@/features/training/logger/set-draft';
import { exercise as bench } from '@/data/__tests__/outbox-world';
import { ThemeProvider, createTheme, momentum } from '@/theme';
import { contrastRatio } from '@/theme/contrast';
import { createPreferenceStore } from '@/theme/preference-store';
import { Field } from '../Field';
import { selectionColor } from '../selection';

/**
 * QA-3.rest, found on the phone: tapping the reps or weight figure selects its text, and the selection highlight was the primary colour.
 * The dark figure on the olive highlight read 2.0:1 in the light theme, and the light figure on lime would read about 1.1:1 in the dark
 * theme. The highlight is now a quiet container colour the figure stays readable on, in both themes.
 */
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

describe('the text selection highlight', () => {
  it.each(['light', 'dark'] as const)(
    'keeps the selected text at 4.5:1 or better on its highlight in the %s theme',
    (scheme) => {
      const { colors } = createTheme(momentum, scheme, 'android');
      const highlight = selectionColor(colors, 'android');
      expect(contrastRatio(colors.onSurface, highlight)).toBeGreaterThanOrEqual(4.5);
      // the old choice: the primary colour fails in both themes, which is what this test is here to stop coming back
      expect(contrastRatio(colors.onSurface, colors.primary)).toBeLessThan(4.5);
      expect(highlight).not.toBe(colors.primary);
    },
  );

  it('keeps the primary colour on iOS, where the same prop tints the caret and the handles', () => {
    const { colors } = createTheme(momentum, 'light', 'ios');
    expect(selectionColor(colors, 'ios')).toBe(colors.primary);
  });

  it.each(['android', 'ios', 'web'] as const)(
    'is the highlight the shared Field and the logger figure actually use on %s',
    async (os) => {
      const themes = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
      await themes.hydrate();
      const expected = selectionColor(createTheme(momentum, 'light', os).colors, os);
      const { colors } = createTheme(momentum, 'light', os);
      const primary = colors.primary;
      const restore = jest.replaceProperty(Platform, 'OS', os);
      try {
        render(
          <ThemeProvider store={themes}>
            <Field label="Notes" value="" onChangeText={() => {}} />
            <SetPad
              instance={{ id: 'i1', exercise: bench, prescription: null, skipped: false }}
              draft={draftFrom(
                { loadKg: 60, reps: 5, durationSeconds: null, distanceMetres: null },
                'kg',
              )}
              onEdit={() => {}}
              unit="kg"
              prior={null}
              today="2026-12-27"
              started={false}
              recordPace={null}
            />
          </ThemeProvider>,
        );
        expect(screen.getByLabelText('Notes').props.selectionColor).toBe(expected);
        expect(screen.getByLabelText('Weight (kg)').props.selectionColor).toBe(expected);
        expect(screen.getByLabelText('Reps').props.selectionColor).toBe(expected);
        // only Android takes the pale highlight; elsewhere the prop also tints the caret, so it stays the primary
        expect(expected).toBe(os === 'android' ? colors.secondaryContainer : primary);
      } finally {
        restore.restore();
      }
    },
  );
});
