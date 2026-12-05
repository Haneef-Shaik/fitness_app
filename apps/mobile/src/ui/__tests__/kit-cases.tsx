/**
 * One or more rendered examples of every kit component, for the shared contract in
 * kit-contract.test.tsx. `announces` lists what a screen reader must find (role and accessible name);
 * `pressable` marks the parts a finger presses, which must be 48 dp or more; `hidden` lists testIDs
 * that must stay hidden from screen readers (decorative marks).
 */
import type { ReactElement } from 'react';
import { Text } from 'react-native';
import * as kit from '../index';

type Role = 'button' | 'radio' | 'checkbox' | 'header' | 'image' | 'progressbar' | 'alert' | 'text' | 'link';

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
        <Text>Logged</Text>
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
];
