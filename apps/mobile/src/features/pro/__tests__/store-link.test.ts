import { Linking } from 'react-native';
import { openStorePage } from '../store-link';

const openURL = jest.spyOn(Linking, 'openURL');
beforeEach(() => openURL.mockReset().mockResolvedValue(true));

test.each([
  'https://play.google.com/store/account/subscriptions?sku=x&package=com.fitlog.app',
  'https://apps.apple.com/account/subscriptions',
])('opens the store page %s', async (url) => {
  await expect(openStorePage(url)).resolves.toBe(true);
  expect(openURL).toHaveBeenCalledWith(url);
});

test.each([
  'tel:+911234567890',
  'sms:+911234567890',
  'whatsapp://send?phone=91',
  'http://play.google.com/store/account/subscriptions',
  'https://play.google.com.evil.example/x',
  'https://evil.example/https://play.google.com/',
  'https://play.google.com@evil.example/',
  'https://play.google.com/a b',
  '',
])('never opens %s', async (url) => {
  await expect(openStorePage(url)).resolves.toBe(false);
  expect(openURL).not.toHaveBeenCalled();
});

test('a phone that cannot open it says so', async () => {
  openURL.mockRejectedValueOnce(new Error('no app'));
  await expect(openStorePage('https://apps.apple.com/account/subscriptions')).resolves.toBe(false);
});
