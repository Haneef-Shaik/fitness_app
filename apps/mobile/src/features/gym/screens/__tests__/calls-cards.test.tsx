import { StyleSheet } from 'react-native';
import { screen, within } from '@testing-library/react-native';
import { resetScreenState, show } from './harness';
import { t, tf } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { RenewalCard } from '../../calls/CallCards';
import { CallTabs } from '../../calls/CallTabs';
import { SideButton, SideButtons } from '../../SideButtons';

// The people-to-call cards: short words on screen, whole names for a screen reader, and no third button to open the member.
jest.mock('../../calls/contact', () => ({
  ...jest.requireActual('../../calls/contact'),
  openContact: jest.fn(async () => true),
}));
beforeEach(resetScreenState);

const renewal = {
  memberId: 'm-1',
  membershipId: 'ms-1',
  lastIncluded: '2026-12-25',
  daysOverdue: 2,
  contactAllowed: true,
};
const member = { id: 'm-1', name: 'Varun Reddy', phone: '+919876500001', archived: false };

test('Call and WhatsApp are short to read and named in full', async () => {
  await show(<RenewalCard renewal={renewal} member={member} onOpenMember={jest.fn()} />);
  const call = screen.getByRole('button', { name: tf('gymCallsCall', { name: 'Varun Reddy' }) });
  const chat = screen.getByRole('button', { name: tf('gymCallsChat', { name: 'Varun Reddy' }) });
  expect(within(call).getByText(t('gymCallsCallShort'))).toBeOnTheScreen();
  expect(within(chat).getByText(t('gymCallsChatShort'))).toBeOnTheScreen();
  for (const button of [call, chat])
    expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(48);
  // The person's own row is the third button.
  expect(screen.getAllByRole('button')).toHaveLength(3);
  expect(
    screen.getByRole('button', { name: 'Varun Reddy, Ended 2 days ago · 25 Dec' }),
  ).toBeOnTheScreen();
});

test('the three lists are one choice, each named with its count', async () => {
  await show(
    <CallTabs
      counts={{ renewals: 3, drifting: 2, praise: 0 }}
      selected="drifting"
      onSelect={jest.fn()}
    />,
  );
  expect(screen.getAllByRole('radio')).toHaveLength(3);
  expect(
    screen.getByRole('radio', { name: tf('gymCallsTabDrifting', { count: 2 }) }),
  ).toBeChecked();
  expect(
    screen.getByRole('radio', { name: tf('gymCallsTabPraise', { count: 0 }) }),
  ).not.toBeChecked();
});

test('at 200% text the lists stand under each other, so no word is squeezed into a third of the phone', async () => {
  const tabs = (
    <CallTabs
      counts={{ renewals: 3, drifting: 2, praise: 0 }}
      selected="renewals"
      onSelect={jest.fn()}
    />
  );
  const direction = () =>
    StyleSheet.flatten(screen.getByLabelText(t('gymCallsTabsLabel')).props.style).flexDirection;
  const view = await renderKit(tabs, { scheme: 'dark', fontScale: 1 });
  expect(direction()).toBe('row');
  view.unmount();
  await renderKit(tabs, { scheme: 'dark', fontScale: 2 });
  expect(direction()).toBe('column');
});

test('two actions share a line, and each takes a whole one at 200% text', async () => {
  const pair = (
    <SideButtons>
      <SideButton label="Record payment" onPress={jest.fn()} />
      <SideButton label="Add member" onPress={jest.fn()} />
    </SideButtons>
  );
  // The share of the line sits on the animated box around the button, some levels up.
  const share = (name: string) => {
    let node = screen.getByRole('button', { name }).parent;
    while (node && StyleSheet.flatten(node.props.style)?.flexBasis === undefined)
      node = node.parent;
    return StyleSheet.flatten(node?.props.style)?.flexBasis;
  };
  const basis = () => ['Record payment', 'Add member'].map(share);
  const view = await renderKit(pair, { scheme: 'dark', fontScale: 1 });
  expect(basis()).toEqual([0, 0]);
  view.unmount();
  await renderKit(pair, { scheme: 'dark', fontScale: 2 });
  expect(basis()).toEqual(['100%', '100%']);
});
