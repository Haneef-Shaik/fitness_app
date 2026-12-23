/**
 * A stateful stand-in for the G21.api routes, for screen tests. It keeps numbered template versions, offers and member copies and
 * answers in the contract's shapes (the screens parse every answer with the domain schemas, so a wrong shape fails a test).
 * The server guarantees themselves (one copy per offer under concurrency, staff read nothing) are proved by G21.api's suites.
 */
export interface FakeMember {
  id: string;
  name: string;
  number: number;
  linked: boolean;
  adult: boolean;
  archived: boolean;
}
interface Version {
  version: number;
  name: string;
  description: string;
  days: any[];
}
interface Template {
  id: string;
  staffNote: string;
  archived: boolean;
  versions: Version[];
}
export interface Offer {
  id: string;
  memberId: string;
  templateId: string;
  version: number;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn';
  sentAt: string;
  decidedAt: string | null;
}
export interface Copy {
  offerId: string;
  programmeId: string;
  version: number;
  days: any[];
}

export const GYM_NAME = 'Iron Works';
const AT = '2026-12-20T06:00:00+00:00';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const EXERCISE = {
  id: id(900),
  version: 1,
  name: 'Bench press',
  type: 'resistance',
  loadBasis: 'total',
  multiplier: 1,
  equipment: 'Barbell',
  primaryMuscles: ['chest'],
  secondaryMuscles: [],
  instructions: '',
  aliases: [],
  ownerId: null,
  archived: false,
} as const;

export const rx = (n: number, sets = 4) => ({
  id: id(n),
  exercise: EXERCISE,
  sets,
  repsMin: 6,
  repsMax: 8,
  loadKg: 80,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 120,
  supersetId: null,
});
export const day = (n: number, name: string, sets = 4) => ({
  id: id(n),
  name,
  notes: '',
  weekdays: [1],
  exercises: [rx(n + 1, sets)],
});

export const PRIYA: FakeMember = {
  id: id(1),
  name: 'Priya Sharma',
  number: 1,
  linked: true,
  adult: true,
  archived: false,
};
export const KID: FakeMember = {
  id: id(2),
  name: 'Young Member',
  number: 2,
  linked: true,
  adult: false,
  archived: false,
};
export const UNLINKED: FakeMember = {
  id: id(3),
  name: 'Sunil Rao',
  number: 3,
  linked: false,
  adult: true,
  archived: false,
};

export const TEMPLATE_ID = id(500);

export function createFake() {
  const state = {
    templates: [
      {
        id: TEMPLATE_ID,
        staffNote: 'STAFF ONLY NOTE',
        archived: false,
        versions: [
          {
            version: 1,
            name: 'Strength block',
            description: 'Three days.',
            days: [day(600, 'Push')],
          },
        ],
      },
    ] as Template[],
    offers: [] as Offer[],
    copies: [] as Copy[],
    members: [PRIYA, KID, UNLINKED],
    commands: [] as { id: string; kind: string; payload: any }[],
    reads: [] as string[],
    /** The next call of this route fails with this error, once. */
    fail: new Map<string, unknown>(),
    /** The next call of this route is applied, then its answer is lost, once. */
    lose: new Set<string>(),
    /** What each command id already answered: the server replays it rather than applying the command again. */
    done: new Map<string, unknown>(),
  };
  let n = 700;
  const latest = (t: Template) => t.versions[t.versions.length - 1]!;
  const template = (templateId: string) => {
    const found = state.templates.find((t) => t.id === templateId);
    if (!found) throw { code: 'PT404', message: 'Template not found' };
    return found;
  };
  const offer = (offerId: string) => {
    const found = state.offers.find((o) => o.id === offerId);
    if (!found) throw { code: 'PT404', message: 'Offer not found' };
    return found;
  };
  const listRow = (t: Template) => ({
    id: t.id,
    name: latest(t).name,
    description: latest(t).description,
    version: latest(t).version,
    position: state.templates.indexOf(t),
    archived: t.archived,
    dayCount: latest(t).days.length,
    exerciseCount: latest(t).days.reduce((s, d) => s + d.exercises.length, 0),
    updatedAt: AT,
    versions: t.versions.map((v) => ({ version: v.version, name: v.name, createdAt: AT })),
  });
  const blockers = (member: FakeMember, t: Template) => [
    ...(t.archived ? ['template_archived'] : []),
    ...(member.archived ? ['member_archived'] : []),
    ...(!member.linked ? ['not_linked'] : []),
    ...(!member.adult ? ['not_adult'] : []),
    ...(state.offers.some(
      (o) => o.memberId === member.id && o.templateId === t.id && o.status === 'pending',
    )
      ? ['offer_pending']
      : []),
  ];
  const mine = (o: Offer) => {
    const v = template(o.templateId).versions[o.version - 1]!;
    return {
      id: o.id,
      gymId: '11111111-1111-4111-8111-111111111111',
      gymName: GYM_NAME,
      templateName: v.name,
      templateVersion: o.version,
      status: o.status,
      available: o.status === 'pending',
      sentAt: o.sentAt,
      decidedAt: o.decidedAt,
    };
  };

  function command(c: { id: string; kind: string; payload: any }) {
    state.commands.push(c);
    if (state.done.has(c.id)) return state.done.get(c.id);
    const result = apply(c);
    state.done.set(c.id, result);
    return result;
  }

  function apply(c: { id: string; kind: string; payload: any }) {
    const p = c.payload;
    if (c.kind === 'template.save') {
      let t = state.templates.find((x) => x.id === p.templateId);
      if (t && p.baseVersion === 0) throw { code: 'PT409', hint: 'template_exists', message: 'x' };
      if (t && latest(t).version !== p.baseVersion)
        throw { code: 'PT409', hint: 'version_changed', message: 'x' };
      if (!t) {
        t = { id: p.templateId, staffNote: '', archived: false, versions: [] };
        state.templates.push(t);
      }
      t.staffNote = p.staffNote ?? '';
      const days = p.days.map((d: any) => ({
        ...d,
        exercises: d.exercises.map(({ exerciseId, exerciseVersion, ...rest }: any) => ({
          ...rest,
          exercise: EXERCISE,
        })),
      }));
      t.versions.push({
        version: t.versions.length + 1,
        name: p.name,
        description: p.description ?? '',
        days,
      });
      return {
        templateId: t.id,
        version: latest(t).version,
        name: p.name,
        position: state.templates.indexOf(t),
        archived: false,
      };
    }
    if (c.kind === 'template.archive' || c.kind === 'template.restore') {
      const t = template(p.templateId);
      t.archived = c.kind === 'template.archive';
      return {
        templateId: t.id,
        version: latest(t).version,
        name: latest(t).name,
        position: state.templates.indexOf(t),
        archived: t.archived,
      };
    }
    if (c.kind === 'template.move') {
      const t = template(p.templateId);
      state.templates.splice(state.templates.indexOf(t), 1);
      state.templates.splice(p.position, 0, t);
      return {
        templateId: t.id,
        version: latest(t).version,
        name: latest(t).name,
        position: p.position,
        archived: t.archived,
      };
    }
    if (c.kind === 'offer.send') {
      const member = state.members.find((m) => m.id === p.memberId)!;
      const found = blockers(member, template(p.templateId));
      if (found.length) throw { code: 'PT409', hint: found[0], message: 'x' };
      state.offers.push({
        id: p.offerId,
        memberId: p.memberId,
        templateId: p.templateId,
        version: p.version,
        status: 'pending',
        sentAt: AT,
        decidedAt: null,
      });
      return {
        offerId: p.offerId,
        memberId: p.memberId,
        templateId: p.templateId,
        templateVersion: p.version,
        status: 'pending',
      };
    }
    const o = offer(p.offerId);
    if (o.status === 'accepted') throw { code: 'PT409', hint: 'already_accepted', message: 'x' };
    if (o.status === 'declined') throw { code: 'PT409', hint: 'already_declined', message: 'x' };
    o.status = 'withdrawn';
    o.decidedAt = AT;
    return { offerId: o.id, status: 'withdrawn' };
  }

  function answer(name: string, args: any): unknown {
    state.reads.push(name);
    switch (name) {
      case 'gym_programme_command_v1':
        return command(args.p_command);
      case 'gym_programme_templates_v1':
        if (!['exclude', 'include', 'only'].includes(args.p_archived))
          throw { code: 'PT422', message: 'Invalid filter' };
        return state.templates
          .map(listRow)
          .filter((t) =>
            args.p_archived === 'include' ? true : t.archived === (args.p_archived === 'only'),
          );
      case 'gym_programme_template_v1': {
        const t = template(args.p_template);
        const v = t.versions[(args.p_version ?? latest(t).version) - 1]!;
        return {
          id: t.id,
          name: v.name,
          description: v.description,
          version: v.version,
          latestVersion: latest(t).version,
          archived: t.archived,
          position: state.templates.indexOf(t),
          staffNote: t.staffNote,
          days: v.days,
          savedAt: AT,
        };
      }
      case 'gym_offers_v1':
        return state.offers.map((o) => ({
          id: o.id,
          memberId: o.memberId,
          templateId: o.templateId,
          templateVersion: o.version,
          templateName: template(o.templateId).versions[o.version - 1]!.name,
          status: o.status,
          sentAt: o.sentAt,
          decidedAt: o.decidedAt,
        }));
      case 'gym_offer_preview_staff_v1': {
        const member = state.members.find((m) => m.id === args.p_member)!;
        const t = template(args.p_template);
        const v = t.versions[args.p_version - 1]!;
        const found = blockers(member, t);
        return {
          eligible: found.length === 0,
          blockers: found,
          gymName: GYM_NAME,
          memberName: member.name,
          template: {
            id: t.id,
            name: v.name,
            description: v.description,
            version: v.version,
            dayCount: v.days.length,
            exerciseCount: v.days.length,
          },
        };
      }
      case 'my_gym_offers_v1':
        return state.offers.map(mine);
      case 'my_gym_offer_v1': {
        const o = offer(args.p_offer);
        const v = template(o.templateId).versions[o.version - 1]!;
        const open = o.status === 'pending' || o.status === 'accepted';
        return { ...mine(o), description: open ? v.description : null, days: open ? v.days : null };
      }
      case 'gym_offer_accept_v1': {
        const o = offer(args.p_offer);
        if (o.status === 'declined')
          throw { code: 'PT409', hint: 'already_declined', message: 'x' };
        if (o.status === 'withdrawn')
          throw { code: 'PT409', hint: 'offer_withdrawn', message: 'x' };
        const duplicate = o.status === 'accepted';
        if (!duplicate) {
          o.status = 'accepted';
          o.decidedAt = AT;
          state.copies.push({
            offerId: o.id,
            programmeId: id(++n),
            version: o.version,
            days: template(o.templateId).versions[o.version - 1]!.days,
          });
        }
        return {
          offerId: o.id,
          status: 'accepted',
          programmeId: state.copies.find((c) => c.offerId === o.id)!.programmeId,
          duplicate,
        };
      }
      case 'gym_offer_decline_v1': {
        const o = offer(args.p_offer);
        if (o.status === 'accepted')
          throw { code: 'PT409', hint: 'already_accepted', message: 'x' };
        if (o.status === 'withdrawn')
          throw { code: 'PT409', hint: 'offer_withdrawn', message: 'x' };
        const duplicate = o.status === 'declined';
        o.status = 'declined';
        o.decidedAt = AT;
        return { offerId: o.id, status: 'declined', duplicate };
      }
      case 'my_programme_sources_v1':
        return state.copies.map((c) => ({
          programmeId: c.programmeId,
          offerId: c.offerId,
          gymId: '11111111-1111-4111-8111-111111111111',
          gymName: GYM_NAME,
          templateName: template(offer(c.offerId).templateId).versions[c.version - 1]!.name,
          templateVersion: c.version,
          acceptedAt: AT,
        }));
      default:
        throw new Error(`fake has no route ${name}`);
    }
  }

  const rpc = async (name: string, args?: any) => {
    const failure = state.fail.get(name);
    if (failure) {
      state.fail.delete(name);
      return { data: null, error: failure };
    }
    try {
      const data = JSON.parse(JSON.stringify(answer(name, args)));
      if (state.lose.delete(name))
        return { data: null, error: { code: '', message: 'Network request failed' } };
      return { data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  };
  const from = () => ({
    select: () => ({
      eq: () => ({
        in: async (_c: string, ids: string[]) => ({
          data: state.members
            .filter((m) => ids.includes(m.id))
            .map((m) => ({ id: m.id, name: m.name })),
          error: null,
        }),
      }),
    }),
  });
  return { state, rpc, from };
}
