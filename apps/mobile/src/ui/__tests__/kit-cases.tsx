/**
 * One or more rendered examples of every kit component, for the shared contract in
 * kit-contract.test.tsx. `announces` lists what a screen reader must find (role and accessible name);
 * `pressable` marks the parts a finger presses, which must be 48 dp or more; `hidden` lists testIDs
 * that must stay hidden from screen readers (decorative marks).
 */
import type { ReactElement } from 'react';
import * as kit from '../index';

type Role =
  | 'button'
  | 'radio'
  | 'checkbox'
  | 'header'
  | 'image'
  | 'progressbar'
  | 'alert'
  | 'text'
  | 'link';

export interface KitCase {
  readonly name: string;
  /** The exported component this case exercises. */
  readonly component: keyof typeof kit;
  readonly render: () => ReactElement;
  readonly announces: readonly { role: Role; label: string | RegExp; pressable?: boolean }[];
  readonly hidden?: readonly string[];
}

const noop = () => {};

export const kitCases: readonly KitCase[] = [
  {
    name: 'AppButton primary',
    component: 'AppButton',
    render: () => <kit.AppButton label="Save set" onPress={noop} />,
    announces: [{ role: 'button', label: 'Save set', pressable: true }],
  },
  {
    name: 'AppButton logger primary with icon',
    component: 'AppButton',
    render: () => <kit.AppButton label="Log set" icon="check" size="logger" onPress={noop} />,
    announces: [{ role: 'button', label: 'Log set', pressable: true }],
  },
  {
    name: 'AppButton secondary loading',
    component: 'AppButton',
    render: () => <kit.AppButton label="Saving" variant="secondary" loading onPress={noop} />,
    announces: [{ role: 'button', label: 'Saving', pressable: true }],
  },
  {
    name: 'AppText header',
    component: 'AppText',
    render: () => <kit.AppText accessibilityRole="header">Bench press</kit.AppText>,
    announces: [{ role: 'header', label: 'Bench press' }],
  },
  {
    name: 'Screen',
    component: 'Screen',
    render: () => (
      <kit.Screen>
        <kit.AppText accessibilityRole="header">Today</kit.AppText>
      </kit.Screen>
    ),
    announces: [{ role: 'header', label: 'Today' }],
  },
  {
    name: 'Field',
    component: 'Field',
    render: () => <kit.Field label="Body weight" error="Enter a weight" />,
    announces: [{ role: 'text', label: 'Enter a weight' }],
  },
  {
    name: 'Card',
    component: 'Card',
    render: () => (
      <kit.Card tone="tonal" radius="hero">
        <kit.AppText accessibilityRole="header">This week’s win</kit.AppText>
      </kit.Card>
    ),
    announces: [{ role: 'header', label: 'This week’s win' }],
  },
  {
    name: 'DateField',
    component: 'DateField',
    render: () => (
      <kit.DateField
        label="Date of birth"
        placeholder="Choose a date"
        value="1995-08-12"
        min="1900-01-01"
        max="2026-12-25"
        openYear={1996}
        error="Choose a date"
        onChange={noop}
      />
    ),
    announces: [{ role: 'button', label: 'Date of birth, 12 August 1995', pressable: true }],
  },
  {
    name: 'Choice',
    component: 'Choice',
    render: () => <kit.Choice label="Dark" selected onPress={noop} />,
    announces: [{ role: 'radio', label: 'Dark', pressable: true }],
  },
  {
    name: 'Header with back and action',
    component: 'Header',
    render: () => <kit.Header title="History" back action="Filter" onAction={noop} />,
    announces: [
      { role: 'header', label: 'History' },
      { role: 'button', label: 'Back', pressable: true },
      { role: 'button', label: 'Filter', pressable: true },
    ],
  },
  {
    name: 'Icon decorative',
    component: 'Icon',
    render: () => (
      <>
        <kit.Icon name="check" testID="decorative-icon" />
        <kit.AppText>Logged</kit.AppText>
      </>
    ),
    announces: [{ role: 'text', label: 'Logged' }],
    hidden: ['decorative-icon'],
  },
  {
    name: 'Icon labelled',
    component: 'Icon',
    render: () => <kit.Icon name="cloud_off" label="Offline" />,
    announces: [{ role: 'image', label: 'Offline' }],
  },
  {
    name: 'ShapeBadge labelled',
    component: 'ShapeBadge',
    render: () => <kit.ShapeBadge icon="fitness_center" shape="cookie9" label="Barbell exercise" />,
    announces: [{ role: 'image', label: 'Barbell exercise' }],
  },
  {
    name: 'ShapeBadge decorative',
    component: 'ShapeBadge',
    render: () => <kit.ShapeBadge icon="check" shape="circle" tone="tonal" testID="badge" />,
    announces: [],
    hidden: ['badge'],
  },
  {
    name: 'ProgressRing',
    component: 'ProgressRing',
    render: () => <kit.ProgressRing value={96} target={140} label="Protein" unit="g" />,
    announces: [{ role: 'progressbar', label: /Protein/ }],
  },
  {
    name: 'WavyProgress linear',
    component: 'WavyProgress',
    render: () => <kit.WavyProgress variant="linear" value={0.4} label="Upload" />,
    announces: [{ role: 'progressbar', label: 'Upload' }],
  },
  {
    name: 'WavyProgress circular with a figure',
    component: 'WavyProgress',
    render: () => (
      <kit.WavyProgress variant="circular" value={0.6} label="Rest" valueText="36 seconds left">
        <kit.AppText variant="numberMedium">0:36</kit.AppText>
      </kit.WavyProgress>
    ),
    announces: [{ role: 'progressbar', label: 'Rest' }],
  },
  {
    name: 'ButtonGroup actions',
    component: 'ButtonGroup',
    render: () => (
      <kit.ButtonGroup
        label="Rest timer"
        items={[
          { key: 'less', label: '−15 s', onPress: noop },
          { key: 'more', label: '+15 s', onPress: noop },
          { key: 'skip', label: 'Skip', icon: 'skip_next', onPress: noop },
        ]}
      />
    ),
    announces: [
      { role: 'button', label: '−15 s', pressable: true },
      { role: 'button', label: '+15 s', pressable: true },
      { role: 'button', label: 'Skip', pressable: true },
    ],
  },
  {
    name: 'ButtonGroup single choice',
    component: 'ButtonGroup',
    render: () => (
      <kit.ButtonGroup
        label="Units"
        selection="single"
        items={[
          { key: 'kg', label: 'kg', selected: true, onPress: noop },
          { key: 'lb', label: 'lb', selected: false, onPress: noop },
        ]}
      />
    ),
    announces: [
      { role: 'radio', label: 'kg', pressable: true },
      { role: 'radio', label: 'lb', pressable: true },
    ],
  },
  {
    name: 'AiProposalCard with actions',
    component: 'AiProposalCard',
    render: () => (
      <kit.AiProposalCard
        label="Coach suggests"
        title="Log 80 kg × 8"
        actions={[{ label: 'Log 80 × 8', onPress: noop }]}
      />
    ),
    announces: [
      { role: 'text', label: 'Coach suggests' },
      { role: 'button', label: 'Log 80 × 8', pressable: true },
    ],
  },
  {
    name: 'AiProposalCard as a tickable item',
    component: 'AiProposalCard',
    render: () => (
      <kit.AiProposalCard
        label="Coach suggests"
        title="Rice, 1 cup"
        confidence="Unsure"
        selection={{ checked: false, onChange: noop }}
      />
    ),
    announces: [{ role: 'checkbox', label: /Rice, 1 cup/, pressable: true }],
  },
  {
    name: 'Chip display',
    component: 'Chip',
    render: () => <kit.Chip label="PR pace" icon="bolt" />,
    announces: [{ role: 'text', label: 'PR pace' }],
  },
  {
    name: 'Chip selectable',
    component: 'Chip',
    render: () => <kit.Chip label="Chest" selected onPress={noop} />,
    announces: [{ role: 'checkbox', label: 'Chest', pressable: true }],
  },
  {
    name: 'ListRow pressable',
    component: 'ListRow',
    render: () => (
      <kit.ListRow title="Bench press" supporting="3 sets" trailingText="80 kg" onPress={noop} />
    ),
    announces: [{ role: 'button', label: 'Bench press, 3 sets, 80 kg', pressable: true }],
  },
  {
    name: 'Banner with action and dismiss',
    component: 'Banner',
    render: () => (
      <kit.Banner
        kind="error"
        message="Couldn’t save"
        actionLabel="Try again"
        onAction={noop}
        dismissLabel="Dismiss"
        onDismiss={noop}
      />
    ),
    announces: [
      { role: 'alert', label: 'Couldn’t save' },
      { role: 'button', label: 'Try again', pressable: true },
      { role: 'button', label: 'Dismiss', pressable: true },
    ],
  },
  {
    name: 'Sheet',
    component: 'Sheet',
    render: () => (
      <kit.Sheet visible title="Add to Today" closeLabel="Close" onDismiss={noop}>
        <kit.AppText>Choose</kit.AppText>
      </kit.Sheet>
    ),
    announces: [
      { role: 'header', label: 'Add to Today' },
      { role: 'button', label: 'Close', pressable: true },
    ],
  },
  {
    name: 'Dialog',
    component: 'Dialog',
    render: () => (
      <kit.Dialog
        visible
        title="Discard this workout?"
        message="Your sets will be removed."
        confirmLabel="Discard"
        cancelLabel="Keep training"
        onConfirm={noop}
        onCancel={noop}
      />
    ),
    announces: [
      { role: 'header', label: 'Discard this workout?' },
      { role: 'alert', label: 'Your sets will be removed.' },
      { role: 'button', label: 'Discard', pressable: true },
      { role: 'button', label: 'Keep training', pressable: true },
    ],
  },
  {
    name: 'StatePanel error',
    component: 'StatePanel',
    render: () => (
      <kit.StatePanel
        kind="error"
        title="Couldn’t load"
        body="Check your connection."
        action={{ label: 'Try again', onPress: noop }}
      />
    ),
    announces: [
      { role: 'header', label: 'Couldn’t load' },
      { role: 'alert', label: 'Check your connection.' },
      { role: 'button', label: 'Try again', pressable: true },
    ],
  },
  {
    name: 'StatePanel loading',
    component: 'StatePanel',
    render: () => <kit.StatePanel kind="loading" title="Loading your history" />,
    announces: [{ role: 'progressbar', label: 'Loading your history' }],
  },
  {
    name: 'AiProposalCard accepted, with detail and confidence',
    component: 'AiProposalCard',
    render: () => (
      <kit.AiProposalCard
        label="Coach suggests"
        title="Log 80 kg × 8"
        detail="Last time: 77.5 kg × 8, a long line that has to wrap at large text"
        confidence="Likely"
        state="accepted"
        stateText="Added to your log, and counted in this week’s volume"
      />
    ),
    announces: [
      { role: 'text', label: 'Coach suggests' },
      { role: 'text', label: /Added to your log/ },
    ],
  },
  {
    name: 'AiProposalCard dismissed',
    component: 'AiProposalCard',
    render: () => (
      <kit.AiProposalCard
        label="Coach suggests"
        title="Log 80 kg × 8"
        state="dismissed"
        stateText="Not used"
      />
    ),
    announces: [{ role: 'text', label: 'Not used' }],
  },
  {
    name: 'Banner success with a title',
    component: 'Banner',
    render: () => (
      <kit.Banner
        kind="success"
        title="Set 3 logged, with a long title that has to wrap at large text"
        message="Estimated max 96 kg"
      />
    ),
    announces: [{ role: 'text', label: 'Estimated max 96 kg' }],
  },
];
