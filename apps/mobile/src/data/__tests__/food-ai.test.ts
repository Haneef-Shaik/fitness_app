import { asFoodAiError, FoodAiError, foodAiClient, type FoodAiPort } from '../food-ai';

jest.mock('@/lib/supabase', () => ({ requireBackend: jest.fn() }));

const ASSET = '20000000-0000-4000-8000-000000000001';
const INTENT = '20000000-0000-4000-8000-000000000002';
const SIGNED = `/storage/v1/object/upload/sign/personal-images/${ASSET}/${ASSET}?token=t`;
const BYTES = new Uint8Array([0xff, 0xd8, 0xff]);

function port(over: Partial<FoodAiPort> = {}) {
  return {
    baseUrl: 'http://local.test',
    rpc: jest.fn(async () => ({ assetId: ASSET, status: 'reserved' })),
    edge: jest.fn(async (action: string) =>
      action === 'upload' ? { signedPath: SIGNED } : { status: 'active' },
    ),
    put: jest.fn(async () => 'stored' as const),
    ...over,
  };
}
const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return (error as FoodAiError).code;
  }
  return 'resolved';
};

describe('asFoodAiError', () => {
  it.each([
    ['PRO_REQUIRED', 'pro_required'],
    ['AI_CONSENT_REQUIRED', 'consent_required'],
    ['AI_BUSY', 'busy'],
    ['AI_QUOTA', 'quota'],
    ['AI_CAP', 'cap'],
    ['AI_UNAVAILABLE', 'unavailable'],
    ['AI_CLOSED', 'closed'],
    ['AI_OPEN', 'open'],
    ['NOT_FOUND', 'not_found'],
  ])('maps the server hint %s to %s', (hint, code) => {
    expect(asFoodAiError({ hint, message: 'server words' }).code).toBe(code);
  });
  it('knows a lost connection and keeps no server words', () => {
    expect(asFoodAiError({ message: 'TypeError: Network request failed' }).code).toBe('offline');
    const other = asFoodAiError({ message: 'relation private.secret does not exist' });
    expect([other.code, other.message]).toEqual(['failed', 'food-ai:failed']);
  });
});

describe('foodAiClient', () => {
  it('refuses a reply that is not the contract', async () => {
    const client = foodAiClient(port({ rpc: jest.fn(async () => ({ entitled: 'yes' })) }));
    expect(await codeOf(client.status())).toBe('failed');
  });
  it('validates a submit before it is sent', async () => {
    const fake = port();
    await expect(
      foodAiClient(fake).submit({ kind: 'text', text: '  ' } as never),
    ).rejects.toThrow();
    expect(fake.rpc).not.toHaveBeenCalled();
  });
  it('uploads a photo: reserve as a food photo, signed PUT, server check', async () => {
    const fake = port();
    await expect(foodAiClient(fake).uploadPhoto({ bytes: BYTES, intentId: INTENT })).resolves.toBe(
      ASSET,
    );
    expect(fake.rpc).toHaveBeenCalledWith('upload_intent_v1', {
      p_operation_id: INTENT,
      p_bytes: 3,
      p_content_type: 'image/jpeg',
      p_purpose: 'food_photo',
      p_variant: 'original',
    });
    expect(fake.put).toHaveBeenCalledWith(`http://local.test${SIGNED}`, BYTES, 'image/jpeg');
    expect(fake.edge).toHaveBeenLastCalledWith('finalize', ASSET);
  });
  it('does not send again a photo the server already holds', async () => {
    const fake = port({ rpc: jest.fn(async () => ({ assetId: ASSET, status: 'active' })) });
    await foodAiClient(fake).uploadPhoto({ bytes: BYTES, intentId: INTENT });
    expect(fake.put).not.toHaveBeenCalled();
  });
  it('refuses an empty or oversized photo before reserving', async () => {
    const fake = port();
    const client = foodAiClient(fake);
    const send = (bytes: Uint8Array) => codeOf(client.uploadPhoto({ bytes, intentId: INTENT }));
    expect(await send(new Uint8Array())).toBe('rejected');
    expect(await send(new Uint8Array(5_242_881))).toBe('too_large');
    expect(fake.rpc).not.toHaveBeenCalled();
  });
  it('calls a lapsed reservation expired, and a failed server check rejected', async () => {
    const lapsed = port({
      rpc: jest.fn(async () => ({
        assetId: ASSET,
        status: 'reserved',
        expiresAt: '2000-01-01T00:00:00Z',
      })),
    });
    expect(await codeOf(foodAiClient(lapsed).uploadPhoto({ bytes: BYTES, intentId: INTENT }))).toBe(
      'expired',
    );
    const refused = port({
      edge: jest.fn(async (action: string) =>
        action === 'upload' ? { signedPath: SIGNED } : { status: 'failed' },
      ),
    });
    expect(
      await codeOf(foodAiClient(refused).uploadPhoto({ bytes: BYTES, intentId: INTENT })),
    ).toBe('rejected');
  });
});
