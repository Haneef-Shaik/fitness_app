/** AP-7: which digits are a product barcode. Anything else is never looked up, so nothing but a barcode leaves the phone. */
import { readBarcode } from '../barcode';

describe('readBarcode', () => {
  it('accepts an EAN-13 and an EAN-8 with a right check digit', () => {
    expect(readBarcode('3017620422003')).toEqual({ code: '3017620422003', inStore: false });
    expect(readBarcode('96385074')).toEqual({ code: '96385074', inStore: false });
  });

  it('reads the same UPC-A from its 12, 13 and 14 digit forms', () => {
    for (const raw of ['036000291452', '0036000291452', '00036000291452'])
      expect(readBarcode(raw)).toEqual({ code: '0036000291452', inStore: false });
  });

  it('expands a UPC-E, scanned or typed, to the UPC-A it stands for', () => {
    const expanded = { code: '0042100005264', inStore: false };
    expect(readBarcode('04252614', 'upc_e')).toEqual(expanded);
    expect(readBarcode('04252614', 'org.gs1.UPC-E')).toEqual(expanded);
    expect(readBarcode('425261', 'upc_e')).toEqual(expanded);
    expect(readBarcode('04252614')).toEqual(expanded);
  });

  it('ignores the spaces a member types between groups', () => {
    expect(readBarcode(' 3 017620 422003 ')?.code).toBe('3017620422003');
  });

  it('refuses a wrong check digit, other lengths, letters, all zeros and a case code', () => {
    for (const raw of [
      '3017620422004',
      '96385075',
      '12345',
      '301762042200312345',
      '30176204220O3',
      'https://example.invalid/3017620422003',
      '',
      '0000000000000',
      '10036000291459',
    ])
      expect(readBarcode(raw)).toBeNull();
  });

  it('marks the numbers a shop prints for itself, which no shared database can know', () => {
    expect(readBarcode('2000000000008')?.inStore).toBe(true);
    expect(readBarcode('0212345000000')).toBeNull();
    expect(readBarcode('0212345678909')?.inStore).toBe(true);
    expect(readBarcode('20000004', 'ean8')?.inStore).toBe(true);
    expect(readBarcode('8901262010320')?.inStore).toBe(false);
  });

  it('expands every UPC-E shape, and refuses one with a wrong check digit', () => {
    expect(readBarcode('01234531', 'upc_e')?.code).toBe('0012300000451');
    expect(readBarcode('01234543', 'upc_e')?.code).toBe('0012340000053');
    expect(readBarcode('01234565', 'upc_e')?.code).toBe('0012345000065');
    expect(readBarcode('04252615', 'upc_e')).toBeNull();
  });

  it('keeps a scanned EAN-8 as it is, even when its digits would also read as a UPC-E', () => {
    expect(readBarcode('01234565', 'ean8')).toEqual({ code: '01234565', inStore: true });
    expect(readBarcode('0412345678903')?.inStore).toBe(true);
  });
});
