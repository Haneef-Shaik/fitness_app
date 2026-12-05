/**
 * DS-4 box 2: every AI proposal has a visible text label; a tappable proposal has an identifiable text
 * control or a boundary of at least 3:1; and no state rests on colour or the decorative outline. The
 * light-theme outline measures 2.70:1 on the card (contrast.test.ts, a pinned gap), which is why these
 * hold: the outline only decorates.
 */
import { fireEvent, screen } from '@testing-library/react-native';
import type { ComponentProps } from 'react';
import { contrastRatio } from '@/theme/contrast';
import { AiProposalCard } from '../AiProposalCard';
import { flat, iconNames, isText, renderKit, schemes, themeFor, words } from './kit-harness';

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

const noop = () => {};
const base = { label: 'Coach suggests', title: 'Log 80 kg × 8' } as const;

describe('AiProposalCard label', () => {
  it.each(schemes)('shows the label as visible text, in every state (%s)', async (scheme) => {
    for (const state of [
      { state: 'proposed' as const },
      { state: 'accepted' as const, stateText: 'Added to your log' },
      { state: 'dismissed' as const, stateText: 'Not used' },
    ]) {
      const view = await renderKit(<AiProposalCard {...base} {...state} />, { scheme });
      expect(screen.getByText('Coach suggests')).toBeVisible();
      expect(words()).toContain('Log 80 kg × 8');
      view.unmount();
    }
  });

  it('draws the label in the coach ink and the card on the coach container, the outline dashed and decorative', async () => {
    const { theme } = await renderKit(<AiProposalCard {...base} testID="card" />);
    const label = flat(screen.getByText('Coach suggests').props.style);
    expect(label.color).toBe(theme.colors.coachInk);
    const card = flat(screen.getByTestId('card').props.style);
    expect(card.backgroundColor).toBe(theme.colors.coachContainer);
    expect(card.borderStyle).toBe('dashed');
    expect(card.borderColor).toBe(theme.colors.coachOutline);
  });

  it('announces the label with the title, so a screen reader hears what the text says', async () => {
    await renderKit(<AiProposalCard {...base} detail="Last time: 77.5 × 8" />);
    expect(screen.getByRole('text', { name: 'Coach suggests' })).toBeOnTheScreen();
    expect(screen.getByText('Last time: 77.5 × 8')).toBeOnTheScreen();
  });
});

describe('AiProposalCard states', () => {
  it('says each state in words, and each state says something different', async () => {
    const shown: string[][] = [];
    for (const props of [
      { state: 'proposed' as const },
      { state: 'accepted' as const, stateText: 'Added to your log' },
      { state: 'dismissed' as const, stateText: 'Not used' },
    ]) {
      const view = await renderKit(<AiProposalCard {...base} {...props} />);
      shown.push(words());
      view.unmount();
    }
    expect(shown[1]).toContain('Added to your log');
    expect(shown[2]).toContain('Not used');
    expect(new Set(shown.map((list) => list.join('|'))).size).toBe(3);
  });

  it('marks accepted and dismissed with an icon as well as words, never colour alone', async () => {
    await renderKit(<AiProposalCard {...base} state="accepted" stateText="Added to your log" />);
    expect(iconNames()).toContain('check_circle');
    const view = await renderKit(
      <AiProposalCard {...base} state="dismissed" stateText="Not used" />,
    );
    expect(iconNames()).toContain('close');
    view.unmount();
  });

  it('puts its confidence in words', async () => {
    await renderKit(<AiProposalCard {...base} confidence="Unsure" />);
    expect(screen.getByText('Unsure')).toBeVisible();
  });

  it('keeps no action on a proposal that is already accepted or dismissed', async () => {
    // The types already refuse an action on an answered proposal; the card must refuse it too.
    const answered = {
      ...base,
      state: 'accepted',
      stateText: 'Added',
      actions: [{ label: 'Use', onPress: noop }],
    } as unknown as ComponentProps<typeof AiProposalCard>;
    await renderKit(<AiProposalCard {...answered} />);
    expect(screen.queryByRole('button', { name: 'Use' })).toBeNull();
  });
});

describe('AiProposalCard controls', () => {
  it('gives a tappable proposal a text control per action, visible and 56 dp tall', async () => {
    const accept = jest.fn();
    const dismiss = jest.fn();
    await renderKit(
      <AiProposalCard
        {...base}
        actions={[
          { label: 'Log 80 × 8', onPress: accept },
          { label: 'Not now', onPress: dismiss, variant: 'outline' },
        ]}
      />,
    );
    for (const name of ['Log 80 × 8', 'Not now']) {
      const button = screen.getByRole('button', { name });
      expect(screen.getByText(name)).toBeVisible();
      expect(Number(flat(button.props.style).minHeight)).toBeGreaterThanOrEqual(56);
    }
    fireEvent.press(screen.getByRole('button', { name: 'Log 80 × 8' }));
    expect(accept).toHaveBeenCalledTimes(1);
    expect(dismiss).not.toHaveBeenCalled();
  });

  it('has nothing to press when it has no actions', async () => {
    await renderKit(<AiProposalCard {...base} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('requires an action to be a non-empty list, and words for any state past proposed', () => {
    // @ts-expect-error an actions list with no action would be a tappable-looking proposal with no control
    void (<AiProposalCard {...base} actions={[]} />);
    // @ts-expect-error a state other than proposed must say itself in words
    void (<AiProposalCard {...base} state="accepted" />);
  });
});

describe('AiProposalCard as a tickable item (a detected food, "Unsure" starts unticked)', () => {
  it('is a checkbox that says whether it is ticked, in state and in the glyph it draws', async () => {
    const change = jest.fn();
    const view = await renderKit(
      <AiProposalCard
        {...base}
        confidence="Unsure"
        selection={{ checked: false, onChange: change }}
      />,
    );
    const box = screen.getByRole('checkbox', { name: /Log 80 kg × 8/ });
    expect(box).not.toBeChecked();
    expect(iconNames()).toContain('check_box_outline_blank');
    fireEvent.press(box);
    expect(change).toHaveBeenCalledWith(true);
    view.unmount();

    await renderKit(<AiProposalCard {...base} selection={{ checked: true, onChange: change }} />);
    expect(screen.getByRole('checkbox', { name: /Log 80 kg × 8/ })).toBeChecked();
    expect(iconNames()).toContain('check_box');
    fireEvent.press(screen.getByRole('checkbox', { name: /Log 80 kg × 8/ }));
    expect(change).toHaveBeenLastCalledWith(false);
  });

  it('reads its confidence with the item, so "Unsure" is heard as well as seen', async () => {
    await renderKit(
      <AiProposalCard
        {...base}
        confidence="Unsure"
        selection={{ checked: false, onChange: noop }}
      />,
    );
    expect(screen.getByRole('checkbox', { name: /Unsure/ })).toBeOnTheScreen();
  });

  it.each(schemes)(
    'draws its tick box at 3:1 or better against the card, without the outline (%s)',
    async (scheme) => {
      await renderKit(<AiProposalCard {...base} selection={{ checked: false, onChange: noop }} />, {
        scheme,
      });
      const { colors } = themeFor(scheme);
      const glyph = screen.UNSAFE_root.findAll(
        (node) => isText(node) && node.props.children === '',
      )[0];
      expect(glyph).toBeDefined();
      const ink = String(flat(glyph?.props.style).color);
      expect(contrastRatio(ink, colors.coachContainer)).toBeGreaterThanOrEqual(3);
    },
  );

  it.each(schemes)(
    'draws its ticked box at 3:1 or better against the card too (%s)',
    async (scheme) => {
      await renderKit(<AiProposalCard {...base} selection={{ checked: true, onChange: noop }} />, {
        scheme,
      });
      const { colors } = themeFor(scheme);
      const glyph = screen.UNSAFE_root.findAll(
        (node) => isText(node) && node.props.children === '\ue9de',
      )[0];
      expect(glyph).toBeDefined();
      const ink = String(flat(glyph?.props.style).color);
      expect(contrastRatio(ink, colors.coachContainer)).toBeGreaterThanOrEqual(3);
    },
  );

  it('is at least 48 dp tall to touch', async () => {
    await renderKit(<AiProposalCard {...base} selection={{ checked: false, onChange: noop }} />);
    const box = screen.getByRole('checkbox');
    expect(Number(flat(box.props.style).minHeight)).toBeGreaterThanOrEqual(48);
  });
});
