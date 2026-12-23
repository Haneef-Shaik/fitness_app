import * as Linking from 'expo-linking';
import { contactTargets, openContact } from '../contact';

jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => true) }));

beforeEach(() => jest.mocked(Linking.openURL).mockClear());

describe('contactTargets: the contact actions a member may be offered', () => {
  it('offers nothing when the member has opted out, whatever the phone', () => {
    expect(contactTargets({ contactAllowed: false, phone: '+919876543210' })).toEqual([]);
  });

  it('offers a call and a chat for a stored +91 number', () => {
    expect(contactTargets({ contactAllowed: true, phone: '+919876543210' })).toEqual([
      { channel: 'call', url: 'tel:+919876543210' },
      { channel: 'chat', url: 'https://wa.me/919876543210' },
    ]);
  });

  it.each([
    ['98765 43210', 'tel:9876543210'],
    ['098765-43210', 'tel:09876543210'],
    ['919876543210', 'tel:919876543210'],
  ])('reads a typed Indian mobile %s', (phone, tel) => {
    expect(contactTargets({ contactAllowed: true, phone })).toEqual([
      { channel: 'call', url: tel },
      { channel: 'chat', url: 'https://wa.me/919876543210' },
    ]);
  });

  it('offers a chat for another country written with a plus', () => {
    expect(contactTargets({ contactAllowed: true, phone: '+44 (20) 7946 0958' })[1]).toEqual({
      channel: 'chat',
      url: 'https://wa.me/442079460958',
    });
  });

  it('offers a call only when the country of a number cannot be told', () => {
    expect(contactTargets({ contactAllowed: true, phone: '02212345678' })).toEqual([
      { channel: 'call', url: 'tel:02212345678' },
    ]);
  });

  it.each([
    null,
    undefined,
    '',
    '  ',
    '12345',
    'call me',
    '+91 98765 43210 ext 2',
    '1'.repeat(16),
    '*123#',
    '+9198765;43210',
  ])('offers nothing for %p', (phone) => {
    expect(contactTargets({ contactAllowed: true, phone })).toEqual([]);
  });

  it('never opens anything by being asked what may be offered', () => {
    contactTargets({ contactAllowed: true, phone: '+919876543210' });
    expect(Linking.openURL).not.toHaveBeenCalled();
  });
});

describe('openContact', () => {
  it('opens exactly the target it was given', async () => {
    await expect(openContact({ channel: 'call', url: 'tel:+919876543210' })).resolves.toBe(true);
    expect(jest.mocked(Linking.openURL).mock.calls).toEqual([['tel:+919876543210']]);
  });

  it('says false when no app can open it, without throwing', async () => {
    jest.mocked(Linking.openURL).mockRejectedValueOnce(new Error('No Activity found'));
    await expect(openContact({ channel: 'chat', url: 'https://wa.me/919876543210' })).resolves.toBe(
      false,
    );
  });
});
