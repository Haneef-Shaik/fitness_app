import type { PerformedSet, SessionInstance } from '@fitlog/domain';
import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { exercise as bench } from '@/data/__tests__/outbox-world';
import { t, tf } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { SetPad } from '../SetPad';
import { StyleSheet } from 'react-native';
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

const instance: SessionInstance = { id: 'i1', exercise: bench, prescription: null, skipped: false };
const NOTHING = { loadKg: null, reps: null, durationSeconds: null, distanceMetres: null };

async function show(
  onEdit: (update: (d: SetDraft) => SetDraft) => void,
  draft: SetDraft,
  of = instance,
) {
  const themes = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await themes.hydrate();
  const view = render(
    <ThemeProvider store={themes}>
      <SetPad
        instance={of}
        draft={draft}
        onEdit={onEdit}
        unit="kg"
        prior={null}
        today="2026-12-27"
        started={false}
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

  it('last time says its year when that was not this one', async () => {
    const themes = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
    await themes.hydrate();
    render(
      <ThemeProvider store={themes}>
        <SetPad
          instance={instance}
          draft={draftFrom(NOTHING, 'kg')}
          onEdit={jest.fn()}
          unit="kg"
          prior={{
            sets: [{ reps: 8, loadKg: 60 } as PerformedSet],
            localDate: '2026-12-28',
          }}
          today="2027-01-04"
          started={false}
          recordPace={null}
        />
      </ThemeProvider>,
    );
    expect(screen.getByText(/28 Dec 2026/)).toBeOnTheScreen();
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
          today="2026-12-27"
          started={false}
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

/** A 112.5 kg squat was drawn as "12.5": the figure was wider than its half of the pad and lost its first digit. */
describe('the figure shrinks to fit its half of the pad', () => {
  const sizeAt = async (loadKg: number) => {
    await show(jest.fn(), draftFrom({ ...NOTHING, loadKg }, 'kg'));
    const full = StyleSheet.flatten(weight().props.style).fontSize as number;
    await act(async () => {
      fireEvent(weight(), 'layout', { nativeEvent: { layout: { width: 171, height: 200 } } });
    });
    const style = StyleSheet.flatten(weight().props.style);
    return { full, size: style.fontSize as number, line: style.lineHeight as number };
  };

  it('keeps the full size for a figure that fits', async () => {
    const { full, size } = await sizeAt(60);
    expect(size).toBe(full);
  });

  it.each([112.5, 1000.5])('draws all of %s kg', async (loadKg) => {
    const { size, line } = await sizeAt(loadKg);
    // A condensed bold digit is about half its size wide, the point about half a digit.
    const room = 171 - 2 * 12 - 24;
    expect((String(loadKg).length - 0.5) * 0.5 * size).toBeLessThanOrEqual(room);
    expect(line).toBeGreaterThanOrEqual(size);
  });

  it('keeps the row its full height, so both tiles’ − and + stay level', async () => {
    await sizeAt(112.5);
    const heights = screen
      .getAllByTestId('figure-row')
      .map((row) => StyleSheet.flatten(row.props.style).minHeight);
    expect(heights).toHaveLength(2);
    expect(new Set(heights).size).toBe(1);
    expect(heights[0]).toBeGreaterThanOrEqual(80);
  });
});

it('names the number on an assisted machine as assistance, never as weight lifted', async () => {
  const assisted = { ...instance, exercise: { ...bench, loadBasis: 'assistance' as const } };
  await show(jest.fn(), draftFrom(NOTHING, 'kg'), assisted);
  expect(screen.getByLabelText('Assistance (kg)')).toBeTruthy();
  expect(screen.queryByLabelText('Weight (kg)')).toBeNull();
});
