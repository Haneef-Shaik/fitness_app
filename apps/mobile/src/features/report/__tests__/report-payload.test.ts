import { MAX_COMMENT, NO_ANSWERS } from '../report-details';
import {
  describeFailure,
  reportPayload,
  screenPattern,
  type ReportDevice,
} from '../report-payload';

const device: ReportDevice = {
  platform: 'android',
  osVersion: '36',
  window: '411x914',
  fontScale: 1,
  locale: 'en',
  scheme: 'dark',
  appVersion: '0.1.0',
  build: '41-e79987f5',
};

describe('screenPattern', () => {
  it('names the route without its layout groups, and never a record id', () => {
    expect(screenPattern(['(member)', '(tabs)', 'today'])).toBe('/today');
    expect(screenPattern(['(member)', 'gym', '[gymId]', 'member'])).toBe('/gym/[gymId]/member');
  });

  it('is the root before any route is open', () => {
    expect(screenPattern([])).toBe('/');
  });
});

describe('describeFailure', () => {
  it('keeps the message and the first components, without ids, emails or addresses', () => {
    const stack = Array.from({ length: 20 }, (_, i) => `    in Part${i}`).join('\n');
    const text = describeFailure(
      new TypeError(
        'no row 7f3c2b1a-0d4e-4c55-9a10-b2c3d4e5f607 for asha@example.com at https://x.supabase.co/rest',
      ),
      stack,
    );
    expect(text).toContain('TypeError: no row [id] for [email] at [url]');
    expect(text).toContain('in Part7');
    expect(text).not.toContain('in Part8');
  });

  it('describes a thrown value that is not an error without repeating it', () => {
    expect(describeFailure('secret')).toBe('Unknown failure');
  });
});

describe('reportPayload', () => {
  it('trims and caps the words and keeps the draft’s id', () => {
    const payload = reportPayload(
      { id: 'r-1', screen: '/today', trail: [], screenshot: null, reference: 'FL-00000001' },
      { ...NO_ANSWERS, words: `  ${'x'.repeat(MAX_COMMENT + 50)}  ` },
      device,
    );
    expect(payload).toMatchObject({
      v: 1,
      id: 'r-1',
      screen: '/today',
      reference: 'FL-00000001',
      device,
    });
    expect(payload.comment).toHaveLength(MAX_COMMENT);
  });

  it('sends the earlier screens inside the comment, the only place the receiver keeps them', () => {
    const payload = reportPayload(
      { id: 'r-1', screen: '/food', trail: ['/today'], screenshot: null },
      { ...NO_ANSWERS, words: 'Stuck' },
      device,
    );
    expect(payload.comment).toBe('Stuck\n\nScreens before: /today');
    expect(payload).not.toHaveProperty('trail');
  });
});
