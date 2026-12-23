/** AP-7: the one request made to Open Food Facts, and what is taken from its answer. No test here reaches the network. */
import { lookupProduct, offProductUrl } from '../off-client';
import { parseOffProduct } from '../off-product';

const CODE = '8901262010320';

const butter = (
  product: Record<string, unknown> = {},
  nutriments: Record<string, unknown> = {},
) => ({
  status: 1,
  code: CODE,
  product: {
    product_name: 'Amul  Butter\n',
    brands: 'Amul, GCMMF',
    quantity: '200gm',
    product_quantity_unit: 'g',
    serving_size: '10gm',
    serving_quantity: 10,
    serving_quantity_unit: 'g',
    nutriments: {
      'energy-kcal_100g': 724,
      'energy-kj_100g': 3031,
      proteins_100g: 1,
      carbohydrates_100g: 0,
      fat_100g: 80,
      ...nutriments,
    },
    ...product,
  },
});

const found = (body: unknown) => {
  const result = parseOffProduct(CODE, body);
  if (result.status !== 'found') throw new Error(`expected found, got ${result.status}`);
  return result.product;
};

describe('parseOffProduct', () => {
  it('takes the name, first brand, pack, per-100 values and the pack’s serving', () => {
    expect(found(butter())).toEqual({
      code: CODE,
      name: 'Amul Butter',
      brand: 'Amul',
      pack: '200gm',
      unit: 'g',
      nutrients: { kcal: 724, protein: 1, carbs: 0, fat: 80, fibre: null },
      micronutrients: {},
      servings: [{ name: '10gm', quantity: 10, unit: 'g' }],
    });
  });

  it('keeps an unstated nutrient unknown and a stated zero zero, and drops an impossible one', () => {
    const { nutrients } = found(
      butter(
        {},
        { proteins_100g: undefined, fat_100g: 180, fiber_100g: '2.456', carbohydrates_100g: -1 },
      ),
    );
    expect(nutrients).toEqual({ kcal: 724, protein: null, carbs: null, fat: null, fibre: 2.46 });
  });

  it('does not work out calories from kilojoules or anything else', () => {
    expect(found(butter({}, { 'energy-kcal_100g': undefined })).nutrients.kcal).toBeNull();
  });

  it('counts a drink in millilitres, never grams, by the unit the pack states', () => {
    for (const drink of [
      { product_quantity_unit: 'ml', serving_quantity_unit: 'ml', serving_size: '200 ml' },
      { product_quantity_unit: undefined, quantity: '1 L', serving_quantity: undefined },
      {
        product_quantity_unit: undefined,
        quantity: '',
        categories_tags: ['en:beverages'],
        serving_quantity: undefined,
      },
    ])
      expect(found(butter(drink)).unit).toBe('ml');
  });

  it('believes grams, stated or printed on the pack, over a drink category', () => {
    const drinks = ['en:beverages'];
    expect(found(butter({ categories_tags: drinks })).unit).toBe('g');
    for (const quantity of ['500 g', '1kg', '200gm', '12 x 25 grams'])
      expect(
        found(butter({ product_quantity_unit: undefined, quantity, categories_tags: drinks })).unit,
      ).toBe('g');
    expect(found(butter({ product_quantity_unit: undefined, quantity: '' })).unit).toBe('g');
  });

  it('keeps a value at the ceiling and drops one above it, and a serving without a name or size', () => {
    expect(found(butter({}, { 'energy-kcal_100g': 900 })).nutrients.kcal).toBe(900);
    expect(found(butter({}, { 'energy-kcal_100g': 901 })).nutrients.kcal).toBeNull();
    expect(found(butter({ serving_size: undefined })).servings).toEqual([]);
    expect(found(butter({ serving_quantity: 5001 })).servings).toEqual([]);
  });

  it('never cuts a character in half, which the server would refuse to store', () => {
    // The schema and the column count 100 UTF-16 units: the two-unit character fits after 98 and not after 99.
    const fits = found(
      butter({ product_name: `${'a'.repeat(98)}🥜 and more`, brands: `Nut\uD800 Co` }),
    );
    expect(fits.name).toBe(`${'a'.repeat(98)}🥜`);
    expect(fits.brand).toBe('Nut Co');
    expect(found(butter({ product_name: `${'a'.repeat(99)}🥜` })).name).toBe('a'.repeat(99));
  });

  it('drops a serving stated in the other unit instead of converting it', () => {
    expect(found(butter({ serving_quantity_unit: 'ml', serving_size: '10 ml' })).servings).toEqual(
      [],
    );
    expect(found(butter({ serving_quantity: 0 })).servings).toEqual([]);
  });

  it('is incomplete with a name and no energy or macro, and unknown with no name at all', () => {
    expect(parseOffProduct(CODE, butter({ nutriments: {} }))).toEqual({
      status: 'incomplete',
      name: 'Amul Butter',
    });
    expect(parseOffProduct(CODE, butter({ product_name: '   ' }))).toEqual({ status: 'unknown' });
    expect(parseOffProduct(CODE, { status: 0, status_verbose: 'product not found' })).toEqual({
      status: 'unknown',
    });
  });

  it('calls a reply it cannot read unavailable, never an unknown product', () => {
    for (const body of [null, 'text', {}, { status: 1 }])
      expect(parseOffProduct(CODE, body)).toEqual({ status: 'unavailable', reason: 'error' });
  });
});

describe('lookupProduct', () => {
  const reply = (status: number, body: unknown) =>
    ({ status, ok: status >= 200 && status < 300, json: async () => body }) as Response;

  it('sends the barcode and a generic client name, and nothing about the member', async () => {
    const send = jest.fn(async (_url: string, _init?: RequestInit) => reply(200, butter()));
    await expect(lookupProduct(CODE, send as unknown as typeof fetch)).resolves.toMatchObject({
      status: 'found',
    });
    expect(send).toHaveBeenCalledTimes(1);
    const [url, init] = send.mock.calls[0]!;
    expect(url).toBe(offProductUrl(CODE));
    expect(url).toMatch(
      /^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/8901262010320\?fields=[a-z0-9_,]+$/,
    );
    expect(init?.method).toBe('GET');
    expect(init?.credentials).toBe('omit');
    expect(init?.body).toBeUndefined();
    expect(init?.headers).toEqual({
      Accept: 'application/json',
      'User-Agent': 'BarcodeFoodLogger/1.0',
    });
  });

  it('tells a missing product from a busy, failing or unreachable service', async () => {
    const via = (send: () => Promise<Response>) =>
      lookupProduct(CODE, send as unknown as typeof fetch);
    await expect(via(async () => reply(404, { status: 0 }))).resolves.toEqual({
      status: 'unknown',
    });
    await expect(via(async () => reply(429, null))).resolves.toEqual({
      status: 'unavailable',
      reason: 'busy',
    });
    await expect(via(async () => reply(503, butter()))).resolves.toEqual({
      status: 'unavailable',
      reason: 'error',
    });
    await expect(
      via(async () => {
        throw new TypeError('Network request failed');
      }),
    ).resolves.toEqual({ status: 'unavailable', reason: 'offline' });
  });

  it('asks for these fields only: no photo and no contributor', () => {
    expect(offProductUrl(CODE).split('fields=')[1]).toBe(
      'product_name,brands,quantity,product_quantity_unit,serving_size,serving_quantity,serving_quantity_unit,categories_tags,nutriments',
    );
  });

  it('calls a 200 it cannot read an error, not a lost connection', async () => {
    const send = async () => ({
      status: 200,
      ok: true,
      json: async () => {
        throw new SyntaxError('not JSON');
      },
    });
    await expect(lookupProduct(CODE, send as unknown as typeof fetch)).resolves.toEqual({
      status: 'unavailable',
      reason: 'error',
    });
  });

  it('gives up on a slow reply', async () => {
    jest.useFakeTimers();
    const send = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const result = lookupProduct(CODE, send as unknown as typeof fetch);
    jest.advanceTimersByTime(10_000);
    await expect(result).resolves.toEqual({ status: 'unavailable', reason: 'offline' });
    jest.useRealTimers();
  });

  it('refuses anything but digits, so no other text can be put in the address', async () => {
    const send = jest.fn();
    await expect(lookupProduct('1?x=2', send as unknown as typeof fetch)).resolves.toEqual({
      status: 'unknown',
    });
    expect(send).not.toHaveBeenCalled();
  });
});

// AP-12: vitamins and minerals. The database states every `*_100g` mass in grams, whatever unit the pack used
// (`*_unit` and `*_value` are what the contributor typed), so grams is the unit the figure is in.
describe('parseOffProduct: vitamins and minerals', () => {
  const listed = (nutriments: Record<string, unknown>) =>
    found(butter({}, nutriments)).micronutrients;

  it('takes each listed one in grams, the unit its per-100 figure is in', () => {
    expect(
      listed({
        sodium_100g: 0.255,
        iron_100g: 0.014,
        iron_unit: 'mg',
        iron_value: 14,
        'vitamin-a_100g': 0.00045,
        'vitamin-d_100g': 6.7e-6,
        zinc_100g: '0.0076',
        'vitamin-b12_100g': 1.2e-6,
        'vitamin-b9_100g': 0.0002,
      }),
    ).toEqual({
      sodium: { amount: 0.255, unit: 'g' },
      iron: { amount: 0.014, unit: 'g' },
      vitaminA: { amount: 0.00045, unit: 'g' },
      vitaminD: { amount: 6.7e-6, unit: 'g' },
      zinc: { amount: 0.0076, unit: 'g' },
      vitaminB12: { amount: 1.2e-6, unit: 'g' },
      folate: { amount: 0.0002, unit: 'g' },
    });
  });

  it('keeps a stated zero, leaves the unlisted unknown and fills nothing in', () => {
    // Salt is not turned into sodium, and a per-serving figure is not turned into a per-100 one.
    expect(listed({ 'vitamin-c_100g': 0, salt_100g: 1.2, calcium_serving: 0.1 })).toEqual({
      vitaminC: { amount: 0, unit: 'g' },
    });
    expect(listed({})).toEqual({});
  });

  it('drops an upper bound and a figure that cannot be', () => {
    expect(
      listed({
        sodium_100g: 0.005,
        sodium_modifier: '<',
        calcium_100g: -1,
        iron_100g: 101,
        zinc_100g: 'traces',
        potassium_100g: 0.2,
        potassium_modifier: '≤',
        folate_100g: 0.001,
        'vitamin-c_100g': 0,
        'vitamin-c_modifier': '>',
        magnesium_100g: 0.01,
        magnesium_modifier: '~',
        'vitamin-b12_100g': 0.000001,
        'vitamin-b12_modifier': '',
      }),
    ).toEqual({
      magnesium: { amount: 0.01, unit: 'g' },
      vitaminB12: { amount: 0.000001, unit: 'g' },
    });
  });
});
