import {
  acceptOffer,
  declineOffer,
  getMyOffer,
  getTemplate,
  listMyOffers,
  listOffers,
  listProgrammeSources,
  listTemplates,
  previewOffer,
  sendOfferCommand,
} from '../gym-offers-api';

/** Every answer below is one the G21.api server really gave (packages/domain/fixtures/gym-offer-samples.v1.json). */
const samples = (
  require('../../../../../packages/domain/fixtures/gym-offer-samples.v1.json') as {
    samples: { rpc: string; data: unknown }[];
  }
).samples;
const sample = (rpc: string, pick: (data: any) => boolean = () => true) =>
  samples.find((s) => s.rpc === rpc && pick(s.data))!.data as any;

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    rpc: (name: string, args?: unknown) => mockRpc(name, args),
    from: jest.fn(),
  }),
}));
const answer = (data: unknown) => mockRpc.mockResolvedValue({ data, error: null });
const GYM = '11111111-1111-4111-8111-111111111111';

beforeEach(() => mockRpc.mockReset());

describe('staff reads are parsed against the contract', () => {
  it('templates', async () => {
    answer(sample('gym_programme_templates_v1'));
    await expect(listTemplates(GYM)).resolves.toEqual(sample('gym_programme_templates_v1'));
    expect(mockRpc).toHaveBeenCalledWith('gym_programme_templates_v1', {
      p_gym: GYM,
      p_archived: 'include',
    });
  });

  it('one version of a template', async () => {
    answer(sample('gym_programme_template_v1'));
    await expect(getTemplate(GYM, 'T', 2)).resolves.toMatchObject({
      version: sample('gym_programme_template_v1').version,
    });
    expect(mockRpc).toHaveBeenCalledWith('gym_programme_template_v1', {
      p_gym: GYM,
      p_template: 'T',
      p_version: 2,
    });
    await getTemplate(GYM, 'T');
    expect(mockRpc).toHaveBeenLastCalledWith('gym_programme_template_v1', {
      p_gym: GYM,
      p_template: 'T',
    });
  });

  it('offers carry status and times only, and an extra field is refused', async () => {
    answer(sample('gym_offers_v1'));
    await expect(listOffers(GYM)).resolves.toEqual(sample('gym_offers_v1'));
    answer([{ ...sample('gym_offers_v1')[0], programmeId: GYM }]);
    await expect(listOffers(GYM)).rejects.toThrow();
  });

  it('the preview of one send', async () => {
    answer(sample('gym_offer_preview_staff_v1'));
    await expect(previewOffer(GYM, 'M', 'T', 1)).resolves.toEqual(
      sample('gym_offer_preview_staff_v1'),
    );
    expect(mockRpc).toHaveBeenCalledWith('gym_offer_preview_staff_v1', {
      p_gym: GYM,
      p_member: 'M',
      p_template: 'T',
      p_version: 1,
    });
  });
});

describe('member reads and answers', () => {
  it('lists, one offer, sources, accept and decline', async () => {
    answer(sample('my_gym_offers_v1'));
    await expect(listMyOffers()).resolves.toEqual(sample('my_gym_offers_v1'));
    answer(sample('my_gym_offer_v1'));
    await expect(getMyOffer('O')).resolves.toEqual(sample('my_gym_offer_v1'));
    answer(sample('my_programme_sources_v1'));
    await expect(listProgrammeSources()).resolves.toEqual(sample('my_programme_sources_v1'));
    answer(sample('gym_offer_accept_v1'));
    await expect(acceptOffer('O')).resolves.toEqual(sample('gym_offer_accept_v1'));
    expect(mockRpc).toHaveBeenLastCalledWith('gym_offer_accept_v1', { p_offer: 'O' });
    answer(sample('gym_offer_decline_v1'));
    await expect(declineOffer('O')).resolves.toEqual(sample('gym_offer_decline_v1'));
  });

  it('keeps the code and hint of a refusal', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: 'x', code: 'PT409', hint: 'offer_withdrawn' },
    });
    await expect(acceptOffer('O')).rejects.toMatchObject({
      code: 'PT409',
      hint: 'offer_withdrawn',
    });
  });
});

describe('staff commands', () => {
  const command = {
    id: '22222222-2222-4222-8222-222222222222',
    gymId: GYM,
    kind: 'offer.withdraw' as const,
    payload: { offerId: '33333333-3333-4333-8333-333333333333' },
  };

  it('sends the strict envelope with no owner id', async () => {
    answer({ offerId: command.payload.offerId, status: 'withdrawn' });
    await sendOfferCommand(command);
    expect(mockRpc).toHaveBeenCalledWith('gym_programme_command_v1', { p_command: command });
  });

  it('refuses a payload that belongs to another kind before asking the server', async () => {
    await expect(
      sendOfferCommand({ ...command, payload: { templateId: GYM } } as never),
    ).rejects.toThrow();
    expect(mockRpc).not.toHaveBeenCalled();
  });
});
