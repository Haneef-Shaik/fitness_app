import { refilled, withoutUntouched } from '../draft-fields';

const filled = { name: 'Asha', phone: '98', base: '' };

it('leaves out of a draft only the named fields nobody changed', () => {
  expect(withoutUntouched({ ...filled, name: 'Asha R' }, filled, ['name', 'phone'])).toEqual({
    name: 'Asha R',
    base: '',
  });
});

it('takes the new record into the fields nobody touched, and keeps what was typed', () => {
  const held = { ...filled, name: 'Asha R' };
  expect(refilled(held, filled, { name: 'Asha V', phone: '99' })).toEqual({
    name: 'Asha R',
    phone: '99',
    base: '',
  });
  expect(held.phone).toBe('98');
});
