import { rootScreenOptions } from '../root-screen-options';

/**
 * QA-3.cold: a cold start lands on Today through the start route (`/`, then a redirect to `/today`). Left to the stack's default,
 * Today slides in over the start route, and the first picture of Today is a few hundred milliseconds from its settled one.
 */
describe('the root stack options', () => {
  const surface = '#fffdf7';

  it('opens the start route and the member tabs without an animation', () => {
    expect(rootScreenOptions('index', surface).animation).toBe('none');
    expect(rootScreenOptions('(member)', surface).animation).toBe('none');
  });

  it('leaves every other screen with the default animation, so a screen pushed over Today still slides', () => {
    for (const name of ['settings', 'search', 'session/[id]', 'gym', 'food-search', '+not-found'])
      expect(rootScreenOptions(name, surface).animation).toBeUndefined();
  });

  it('keeps no header and the surface behind every screen', () => {
    for (const name of ['index', '(member)', 'settings']) {
      const options = rootScreenOptions(name, surface);
      expect(options.headerShown).toBe(false);
      expect(options.contentStyle).toEqual({ backgroundColor: surface });
    }
  });
});
