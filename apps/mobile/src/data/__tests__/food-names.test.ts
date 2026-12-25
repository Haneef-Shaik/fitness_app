import { foodName } from '../food-names';

const NOTE = "(Includes foods for USDA's Food Distribution Program)";

it.each([
  [`Apples, raw, with skin ${NOTE}`, null, 'Apples, raw, with skin'],
  ['Balsam-pear (bitter gourd), pods, raw', null, 'Balsam-pear (bitter gourd), pods, raw'],
  [`My pie ${NOTE}`, 'member-1', `My pie ${NOTE}`],
  [NOTE, null, NOTE],
])('%s, owned by %s, reads %s', (name, ownerId, shown) => {
  expect(foodName(name, ownerId)).toBe(shown);
});
