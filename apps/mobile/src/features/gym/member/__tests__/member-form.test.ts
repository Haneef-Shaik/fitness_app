import { memberFormProblems, phoneToSend } from '../member-form';

test.each([
  ['9876543210', '+919876543210'],
  ['98765 43210', '+919876543210'],
  ['098765-43210', '+919876543210'],
  ['+91 98765 43210', '+919876543210'],
  ['919876543210', '+919876543210'],
  ['', ''],
  ['  ', ''],
])('a phone typed as "%s" is sent as "%s"', (typed, sent) => {
  expect(phoneToSend(typed)).toBe(sent);
});

test.each(['12345', '5876543210', '+44 7911 123456', 'call me'])('"%s" is not a phone', (typed) => {
  expect(phoneToSend(typed)).toBeNull();
});

test('only the name is needed, and each problem names its own field', () => {
  expect(memberFormProblems({ name: 'Asha', phone: '', email: '' })).toEqual({});
  expect(memberFormProblems({ name: '  ', phone: '123', email: 'asha@' })).toEqual({
    name: 'deskNameNeeded',
    phone: 'deskPhoneBad',
    email: 'deskEmailBad',
  });
});
