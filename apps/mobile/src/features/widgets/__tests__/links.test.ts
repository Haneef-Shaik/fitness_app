/** AP-8 box 2: every place a widget tap goes resolves through the app's own route gate. */
import { resolveDeepLink, type AccessContext } from '@/shell/deep-link';
import { WIDGET_LINKS } from '../links';

const signedIn: AccessContext = {
  identity: { userId: '11111111-1111-4111-8111-111111111111' },
  current: { kind: 'personal', gym: 'linked' },
  gyms: { status: 'ready', value: { roles: new Map(), linked: new Map() } },
  consent: { status: 'ready', value: new Set() },
  entitlements: { status: 'ready', value: new Set() },
  gymPilotEnabled: false,
};
const links = Object.values(WIDGET_LINKS);

describe('widget deep links', () => {
  it('uses the app scheme and only tab routes, so no tap names a record that may be gone', () => {
    expect(links).toEqual(['fitlog://today', 'fitlog://train', 'fitlog://food']);
  });

  it.each(links)('%s opens for a signed-in member', (link) => {
    expect(resolveDeepLink(link, signedIn)).toMatchObject({
      kind: 'allow',
      route: { pattern: `/${link.replace('fitlog://', '')}`, scope: 'personal' },
    });
  });

  it.each(links)('%s opens offline, with nothing loaded about gyms or consent', (link) => {
    const offline: AccessContext = {
      ...signedIn,
      gyms: { status: 'unavailable' },
      consent: { status: 'loading' },
      entitlements: { status: 'loading' },
    };
    expect(resolveDeepLink(link, offline).kind).toBe('allow');
  });

  it.each(links)('%s asks a signed-out person to sign in and then returns there', (link) => {
    expect(resolveDeepLink(link, { ...signedIn, identity: null })).toEqual({
      kind: 'sign-in',
      returnTo: link.replace('fitlog:/', ''),
    });
  });
});
