import { storageText } from '../photo-text';

describe('storageText', () => {
  it('shows a small photo in KB, never as "0 MB"', () => {
    expect(storageText(37_295)).toBe('36.4 KB');
    expect(storageText(0)).toBe('0 KB');
  });

  it('switches to MB at 1 MiB and to GB at 1 GiB', () => {
    expect(storageText(1_048_575)).toBe('1,024 KB');
    expect(storageText(1_048_576)).toBe('1 MB');
    expect(storageText(5_280_175)).toBe('5 MB');
    expect(storageText(1_073_741_824)).toBe('1 GB');
  });
});
