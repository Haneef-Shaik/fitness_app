import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { exercise as bench } from '@/data/__tests__/outbox-world';
import { t, tf } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { SetPad } from '../SetPad';
import { draftFrom, type SetDraft } from '../set-draft';

/**
 * QA-3 (the first-set weight found by the QA-11 journeys, reproduced on the OnePlus CPH2381): on the phone the typed "60"
 * showed as "0" in the Weight field. Typing in the figure must not depend on how fast the screen around it re-renders: a
 * keystroke that arrives before the parent has handed the last one back is kept in the field.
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

const instance = { id: 'i1', exercise: bench, prescription: null, skipped: false };
const NOTHING = { loadKg: null, reps: null, durationSeconds: null, distanceMetres: null };

async function show(onEdit: (update: (d: SetDraft) => SetDraft) => void, draft: SetDraft) {
  const themes = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await themes.hydrate();
  const view = render(
    <ThemeProvider store={themes}>
      <SetPad
        instance={instance}
        draft={draft}
        onEdit={onEdit}
        unit="kg"
        prior={null}
        recordPace={null}
      />
    </ThemeProvider>,
  );
  return view;
}
const weight = () => screen.getByLabelText('Weight (kg)');

describe('the figure keeps what is typed while the screen around it is slow to re-render', () => {
  it('two keystrokes before the parent has handed the first back both stay in the field', async () => {
    // The parent never re-renders in this test: it is as slow as a screen can be.
    await show(jest.fn(), draftFrom(NOTHING, 'kg'));
    await act(async () => {
      fireEvent.changeText(weight(), '6');
      fireEvent.changeText(weight(), '60');
    });
    expect(weight().props.value).toBe('60');
  });

  it('a value the parent changes (a step, a new prefill) replaces what is shown', async () => {
    const edits: ((d: SetDraft) => SetDraft)[] = [];
    const Host = () => {
      const [draft, setDraft] = useState(draftFrom(NOTHING, 'kg'));
      return (
        <SetPad
          instance={instance}
          draft={draft}
          onEdit={(update) => {
            edits.push(update);
            setDraft((d) => update(d));
          }}
          unit="kg"
          prior={null}
          recordPace={null}
        />
      );
    };
    const themes = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
    await themes.hydrate();
    render(
      <ThemeProvider store={themes}>
        <Host />
      </ThemeProvider>,
    );
    fireEvent.changeText(weight(), '60');
    expect(weight().props.value).toBe('60');
    await act(async () => {
      fireEvent.press(
        screen.getByRole('button', {
          name: tf('loggerIncrease', { field: t('loggerWeight') }),
        }),
      );
    });
    expect(Number(weight().props.value)).toBeGreaterThan(60);
  });
});
