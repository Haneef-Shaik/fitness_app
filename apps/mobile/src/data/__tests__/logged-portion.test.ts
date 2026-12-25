import { loggedPortion } from '../logged-portion';

it('reads the portion the server stored with an item', () => {
  expect(loggedPortion({ name: 'katori', count: 2, quantity: 150, unit: 'g' })).toEqual({
    name: 'katori',
    count: 2,
  });
});

it.each([null, undefined, 'katori', {}, { name: '', count: 2 }, { name: 'katori', count: 0 }])(
  'counts %j as a plain quantity',
  (raw) => expect(loggedPortion(raw)).toBeNull(),
);
