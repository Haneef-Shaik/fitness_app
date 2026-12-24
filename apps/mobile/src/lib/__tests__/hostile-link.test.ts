import queryString from 'query-string';

// QA-12, GHSA-qr28-fpjm-wq7f: expo-router reads the query of an incoming link with query-string, whose decoder took
// seconds on a few kilobytes of broken percent escapes, so a link could freeze the app. package.json pins the fixed
// decoder and patches/decode-uri-component@0.5.1.patch makes it loadable by query-string's require().
it('reads a hostile link query without stalling', () => {
  const hostile = '%ea'.repeat(800);
  const started = Date.now();
  expect(queryString.parse(`a=${hostile}&b=%E2%82%B9`)).toEqual({ a: hostile, b: '₹' });
  expect(Date.now() - started).toBeLessThan(1000);
});
