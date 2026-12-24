import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { invokedDirectly } from '../backend/local-stack.mjs';
import { JOURNEY_PROJECT_ID } from '../journeys/config.mjs';
import { seeder, SETUP_STEPS } from '../journeys/seed.mjs';
import * as stack from '../journeys/stack.mjs';

// Demo data for screenshots and videos: one fictional member with ten weeks of training, food and weight, and one fictional
// gym with a register, payments and visits. Every name is invented, every address is under example.invalid, phone numbers only off camera.
// It only runs on a disposable replay (seeder() refuses any other URL), never on the shared stack.
//   JOURNEY_PORT_BLOCK=640 JOURNEY_PROJECT_ID=fitlog_demo_replay node scripts/demo/seed.mjs <stack dir> <out json>

const ZONE = 'Asia/Kolkata';
const DAY = 86_400_000;
export const DEMO_MEMBER = Object.freeze({
  name: 'Arjun Rao',
  email: 'arjun@example.invalid',
  password: 'DemoLifts2026Aa1',
});
export const DEMO_OWNER = Object.freeze({
  name: 'Priya Nair',
  email: 'priya@example.invalid',
  password: 'DemoGym2026Aa1',
});

const localDate = (at) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
const addDays = (date, days) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const at = (date, hhmm) => new Date(`${date}T${hhmm}:00+05:30`);
const weekdayOf = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
/** A repeatable 0..1 value for index `n`, so two runs draw the same charts. */
const wobble = (n) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};
const roundTo = (value, step) => Math.round(value / step) * step;

const EX = (n) => `20000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
/** Each day: weekday (0 Sunday), and its lifts as [exercise, sets, repsMin, repsMax, start kg, kg per week]. */
export const DEMO_DAYS = Object.freeze([
  {
    name: 'Push day',
    weekday: 1,
    lifts: [
      [1, 4, 5, 8, 67.5, 1.5],
      [4, 3, 6, 10, 37.5, 0.75],
      [9, 3, 8, 12, 24, 0.5],
      [12, 3, 10, 15, 25, 0.5],
    ],
  },
  {
    name: 'Pull day',
    weekday: 2,
    lifts: [
      [3, 3, 4, 6, 110, 3],
      [5, 3, 8, 10, 57.5, 1.25],
      [6, 3, 10, 12, 52.5, 1],
      [11, 3, 10, 12, 12, 0.25],
    ],
  },
  {
    name: 'Leg day',
    weekday: 4,
    lifts: [
      [2, 4, 5, 8, 87.5, 2.5],
      [8, 3, 10, 12, 140, 5],
      [15, 3, 10, 12, null, 0],
      [17, 3, 1, 1, null, 0],
    ],
  },
  {
    name: 'Upper day',
    weekday: 6,
    lifts: [
      [10, 3, 8, 10, 20, 0.5],
      [7, 3, 10, 12, 50, 1],
      [13, 3, 10, 15, null, 0],
      [1, 3, 6, 8, 65, 1.5],
    ],
  },
]);
const HISTORY_WEEKS = 10;

async function session(call, account) {
  const login = await call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email: account.email, password: account.password },
  });
  return login.access_token;
}

async function createAccount(call, person) {
  const created = await call('/auth/v1/admin/users', {
    method: 'POST',
    admin: true,
    body: { email: person.email, password: person.password, email_confirm: true },
  });
  const token = await session(call, person);
  await call('/rest/v1/rpc/complete_onboarding', {
    method: 'POST',
    token,
    body: {
      p_name: person.name,
      p_dob: '1995-04-12',
      p_timezone: ZONE,
      p_locale: 'en',
      p_terms: 'demo',
      p_privacy: 'demo',
    },
  });
  for (const [step, shared] of SETUP_STEPS) {
    // The demo programme trains four days, so the week strip must say "of 4".
    const answers = step === 'schedule' ? { ...shared, trainingDays: 4 } : shared;
    await call('/rest/v1/rpc/save_setup_step_v1', {
      method: 'POST',
      token,
      body: { p_step: step, p_answers: answers },
    });
  }
  return { ...person, id: created.id, token };
}

function memberCommands(call, member) {
  const rpc = (name, body) =>
    call(`/rest/v1/rpc/${name}`, { method: 'POST', token: member.token, body });
  const apply = (kind, entityId, baseRevision, payload, id = randomUUID()) =>
    rpc('apply_operation_v1', {
      p_operation: {
        id,
        ownerId: member.id,
        entityId,
        kind,
        baseRevision,
        payload,
        dependencies: [],
      },
    });
  return { rpc, apply };
}

async function seedProgramme(call, member, today) {
  const { rpc, apply } = memberCommands(call, member);
  const programmeId = randomUUID();
  let { revision } = await apply('programme.create', programmeId, 0, {
    programme: { id: programmeId, name: 'Strength block', description: 'Four days, eight weeks' },
  });
  const dayIds = DEMO_DAYS.map(() => randomUUID());
  for (const [index, day] of DEMO_DAYS.entries()) {
    const dayId = dayIds[index];
    ({ revision } = await apply('day.save', programmeId, revision, {
      day: { id: dayId, name: day.name, notes: '', weekdays: [day.weekday] },
    }));
    for (const [n, sets, repsMin, repsMax, startKg, weekly] of day.lifts) {
      const timed = n === 17;
      ({ revision } = await apply('prescription.save', programmeId, revision, {
        dayId,
        prescription: {
          id: randomUUID(),
          exerciseId: EX(n),
          exerciseVersion: 1,
          sets,
          repsMin,
          repsMax,
          // Where the history has got to, so the logger's prefill agrees with "Last time".
          loadKg: startKg === null ? null : roundTo(startKg + weekly * HISTORY_WEEKS, 2.5),
          durationSeconds: timed ? 45 : null,
          distanceMetres: null,
          restSeconds: 90,
          supersetId: null,
        },
      }));
    }
  }
  const [programme] = await call(`/rest/v1/programmes?id=eq.${programmeId}&select=days,version`, {
    admin: true,
  });
  await rpc('schedule_programme_v1', {
    p_id: programmeId,
    p_version: programme.version,
    p_effective: today,
    p_timezone: ZONE,
  });
  return { programmeId, dayIds, days: programme.days };
}

function setValues(lift, week, setIndex) {
  const [n, , repsMin, repsMax, startKg, weekly] = lift;
  if (n === 17) return { reps: null, loadKg: null, durationSeconds: 40 + week * 2 };
  const span = repsMax - repsMin;
  const reps = Math.max(repsMin, repsMax - Math.floor(wobble(week * 31 + n + setIndex) * span));
  if (startKg === null) return { reps, loadKg: null, durationSeconds: null };
  const step = n === 9 || n === 10 || n === 11 ? 1 : 2.5;
  // Week 6 is a lighter week, so the chart has a shape rather than a ruler line.
  const deload = week === 6 ? 0.92 : 1;
  return {
    reps,
    loadKg: roundTo((startKg + weekly * week) * deload, step),
    durationSeconds: null,
  };
}

async function logWorkout(call, member, plan, { date, dayIndex, week }) {
  const { apply } = memberCommands(call, member);
  const day = DEMO_DAYS[dayIndex];
  const stored = plan.days.find((d) => d.id === plan.dayIds[dayIndex]);
  const occurrenceId = randomUUID();
  await call('/rest/v1/schedule_occurrences', {
    method: 'POST',
    admin: true,
    body: {
      id: occurrenceId,
      owner_id: member.id,
      programme_id: plan.programmeId,
      day_id: plan.dayIds[dayIndex],
      local_date: date,
      timezone: ZONE,
      status: 'missed',
    },
  });
  const [{ revision: occurrenceRevision }] = await call(
    `/rest/v1/schedule_occurrences?id=eq.${occurrenceId}&select=revision`,
    { admin: true },
  );
  const startedAt = at(date, '07:05');
  const id = randomUUID();
  const instances = stored.exercises.map((prescription) => ({
    id: randomUUID(),
    exercise: prescription.exercise,
    prescription,
    skipped: false,
  }));
  let { revision } = await apply('session.create', id, 0, {
    occurrenceRevision,
    session: {
      id,
      ownerId: member.id,
      name: day.name,
      programmeId: plan.programmeId,
      dayId: plan.dayIds[dayIndex],
      occurrenceId,
      status: 'in_progress',
      startedAt: startedAt.toISOString(),
      localDate: date,
      timezone: ZONE,
      sets: [],
      instances,
      pauses: [],
    },
  });
  let minute = 4;
  for (const [liftIndex, lift] of day.lifts.entries()) {
    for (let setIndex = 0; setIndex < lift[1]; setIndex += 1) {
      const mutationId = randomUUID();
      ({ revision } = await apply(
        'set.commit',
        id,
        revision,
        {
          set: {
            id: randomUUID(),
            mutationId,
            instanceId: instances[liftIndex].id,
            ...setValues(lift, week, setIndex),
            distanceMetres: null,
            rpe: null,
            rir: null,
            type: 'working',
            notes: '',
            performedAt: new Date(startedAt.getTime() + minute * 60_000).toISOString(),
            deletedAt: null,
          },
        },
        mutationId,
      ));
      minute += 3;
    }
  }
  await apply('session.finish', id, revision, {
    status: 'completed',
    endedAt: new Date(startedAt.getTime() + (minute + 3) * 60_000).toISOString(),
    notes: '',
  });
}

async function seedHistory(call, member, plan, today) {
  let count = 0;
  for (let back = HISTORY_WEEKS * 7; back >= 1; back -= 1) {
    const date = addDays(today, -back);
    const dayIndex = DEMO_DAYS.findIndex((d) => d.weekday === weekdayOf(date));
    if (dayIndex < 0) continue;
    // Two skipped sessions early on: a real log has gaps.
    if (back === 52 || back === 33) continue;
    const week = HISTORY_WEEKS - Math.ceil(back / 7);
    await logWorkout(call, member, plan, { date, dayIndex, week });
    count += 1;
  }
  return count;
}

async function seedBody(call, member, today) {
  const { apply } = memberCommands(call, member);
  const entry = (date, weightKg, bodyFat, measurements) => ({
    measuredAt: at(date, '06:40').toISOString(),
    timezone: ZONE,
    weightKg,
    bodyFat,
    measurements,
    notes: '',
  });
  for (let back = 70; back >= 1; back -= 1) {
    const progress = (70 - back) / 69;
    const kg = Math.round((82.4 - 4.1 * progress + (wobble(back) - 0.5) * 0.7) * 10) / 10;
    const waist = Math.round((89 - 4 * progress) * 10) / 10;
    await apply(
      'body.save',
      randomUUID(),
      0,
      entry(
        addDays(today, -back),
        kg,
        back % 14 === 0 ? Math.round((21 - 3 * progress) * 10) / 10 : null,
        back % 14 === 0 ? { waist } : {},
      ),
    );
  }
  const goal = (values) =>
    apply('goal.save', randomUUID(), 0, {
      name: 'Cut to 76 kg',
      type: 'loss',
      metric: 'weight',
      exerciseId: null,
      exerciseVersion: null,
      loadBasis: null,
      fixedLoadKg: null,
      baseline: 82.4,
      baselineSetId: null,
      baselineCutoff: new Date().toISOString(),
      startDate: addDays(today, -70),
      deadline: addDays(today, 42),
      target: 76,
      rangeMin: null,
      rangeMax: null,
      status: 'active',
      notes: '',
      ...values,
    });
  await goal({});
}

const FOODS = Object.freeze({
  oats: ['Masala oats', 100, 'g', 380, 13, 62, 8, 9],
  eggs: ['Boiled eggs', 100, 'g', 155, 13, 1, 11, 0],
  curd: ['Curd, homemade', 100, 'g', 62, 3.5, 4.7, 3.3, 0],
  banana: ['Banana', 100, 'g', 89, 1.1, 23, 0.3, 2.6],
  rice: ['Steamed rice', 100, 'g', 130, 2.7, 28, 0.3, 0.4],
  dal: ['Toor dal', 100, 'g', 115, 7, 19, 1.5, 4],
  chicken: ['Grilled chicken breast', 100, 'g', 165, 31, 0, 3.6, 0],
  paneer: ['Paneer bhurji', 100, 'g', 250, 15, 6, 19, 1],
  roti: ['Whole wheat roti', 100, 'g', 297, 11, 56, 4, 10],
  salad: ['Kachumber salad', 100, 'g', 30, 1, 6, 0.2, 2],
  whey: ['Whey in milk', 100, 'g', 96, 11, 7, 2.5, 0],
  almonds: ['Almonds', 100, 'g', 579, 21, 22, 50, 12],
});
const MEALS = Object.freeze({
  breakfast: [
    ['oats', 80],
    ['eggs', 120],
    ['banana', 120],
  ],
  lunch: [
    ['rice', 200],
    ['dal', 200],
    ['chicken', 150],
    ['salad', 100],
  ],
  snack: [
    ['whey', 300],
    ['almonds', 25],
  ],
  dinner: [
    ['roti', 120],
    ['paneer', 150],
    ['curd', 150],
  ],
});
const MEAL_TIMES = { breakfast: '08:30', lunch: '13:10', snack: '17:15', dinner: '20:45' };

async function seedFood(call, member, today, now) {
  const { apply } = memberCommands(call, member);
  const ids = {};
  for (const [key, [name, qty, unit, kcal, protein, carbs, fat, fibre]] of Object.entries(FOODS)) {
    const id = randomUUID();
    ids[key] = id;
    await apply('food.save', id, 0, {
      food: {
        id,
        name,
        aliases: [],
        brand: '',
        referenceQuantity: qty,
        referenceUnit: unit,
        nutrients: { kcal, protein, carbs, fat, fibre },
        servings: [],
        source: 'Demo data, approximate values',
      },
    });
  }
  const targetId = randomUUID();
  await apply('target.save', targetId, 0, {
    target: {
      id: targetId,
      effectiveDate: addDays(today, -30),
      kcal: 2300,
      protein: 150,
      carbs: 250,
      fat: 70,
      fibre: 30,
      method: 'manual',
    },
    replace: false,
    confirmBackdate: true,
  });
  let count = 0;
  for (let back = 14; back >= 0; back -= 1) {
    const date = addDays(today, -back);
    for (const [category, items] of Object.entries(MEALS)) {
      const consumedAt = at(date, MEAL_TIMES[category]);
      if (consumedAt > now) continue;
      for (const [n, [key, grams]] of items.entries()) {
        const id = randomUUID();
        const scale = 0.85 + wobble(back * 7 + n) * 0.3;
        await apply('meal.log', id, 0, {
          meal: {
            id,
            source: 'food',
            foodId: ids[key],
            foodVersion: null,
            amount: { kind: 'reference', quantity: roundTo(grams * scale, 5), unit: 'g' },
            category,
            consumedAt: consumedAt.toISOString(),
            localDate: date,
            timezone: ZONE,
          },
        });
        count += 1;
      }
    }
  }
  return count;
}

const MEMBER_NAMES = [
  'Arjun Rao',
  'Meera Iyer',
  'Kabir Sethi',
  'Ananya Menon',
  'Rohan Kulkarni',
  'Sneha Pillai',
  'Vikram Bose',
  'Isha Chawla',
  'Farhan Ali',
  'Divya Hegde',
  'Nikhil Varma',
  'Tara Fernandes',
  'Aditya Joshi',
  'Zoya Khan',
  'Manish Gupta',
  'Ritika Shah',
  'Sameer Dsouza',
  'Pooja Nambiar',
  'Harsh Agarwal',
  'Leela Krishnan',
  'Imran Qureshi',
  'Neha Bhat',
  'Varun Reddy',
  'Simran Kaur',
];
export const DEMO_GYM_NAME = 'Northwind Strength';
const PLANS = [
  ['MONTH', 'Monthly', 1, 150000],
  ['QUARTER', 'Quarterly', 3, 400000],
  ['YEAR', 'Annual', 12, 1400000],
];

async function seedGym(call, owner, member, today, now) {
  const gymId = randomUUID();
  const command = (kind, payload) =>
    call('/rest/v1/rpc/gym_command_v1', {
      method: 'POST',
      token: owner.token,
      body: { p_command: { id: randomUUID(), gymId, ownerId: owner.id, kind, payload } },
    });
  const revisionOf = async (memberId) =>
    (await call(`/rest/v1/gym_members?id=eq.${memberId}&select=revision`, { admin: true }))[0]
      .revision;
  await command('gym.create', { code: 'NORTHWIND', name: DEMO_GYM_NAME, timezone: ZONE });
  const [{ revision: gymRevision }] = await call(`/rest/v1/gyms?id=eq.${gymId}&select=revision`, {
    admin: true,
  });
  // The demo roster is the whole gym, so reports must not carry the "partial list" warning.
  await call('/rest/v1/rpc/gym_admin_command_v1', {
    method: 'POST',
    token: owner.token,
    body: {
      p_command: {
        id: randomUUID(),
        gymId,
        kind: 'gym.update',
        payload: {
          expectedRevision: gymRevision,
          coverageMode: 'complete',
          openingDays: [0, 1, 2, 3, 4, 5, 6],
        },
      },
    },
  });
  const plans = [];
  for (const [code, name, months, feePaise] of PLANS) {
    const planId = randomUUID();
    await command('plan.save', {
      planId,
      baseVersion: 0,
      code,
      name,
      durationValue: months,
      durationUnit: 'months',
      feePaise,
      freezeDays: 7,
    });
    plans.push({ planId, months, feePaise });
  }
  const members = [];
  for (const [n, name] of MEMBER_NAMES.entries()) {
    const memberId = randomUUID();
    const joinedDaysAgo = 25 + Math.floor(wobble(n) * 160);
    await command('member.save', {
      memberId,
      name,
      // The register only takes real mobile shapes, so these could be somebody's: never dial one or show one. The member list
      // prints numbers, so the members it shows on camera get none; the follow-up buttons need one and never print it.
      ...(n >= 7 ? { phone: `+91600000${String(n + 1).padStart(4, '0')}` } : {}),
      ageStatus: 'adult',
      joinedOn: addDays(today, -joinedDaysAgo),
      noticeVersion: 'dev',
    });
    const plan = plans[n % 5 === 0 ? 2 : n % 3 === 0 ? 1 : 0];
    // Monthly terms are spread so some end in the next few days and two have lapsed.
    const startsOn = addDays(today, plan.months === 1 ? -(4 + ((n * 7) % 32)) : -20 - n);
    const membershipId = randomUUID();
    await command('membership.issue', {
      memberId,
      expectedRevision: await revisionOf(memberId),
      planId: plan.planId,
      planVersion: 1,
      membershipId,
      startsOn,
    });
    const paid = n % 8 === 3 ? 0 : n % 6 === 2 ? Math.floor(plan.feePaise / 2) : plan.feePaise;
    if (paid)
      await command('payment.record', {
        memberId,
        expectedRevision: await revisionOf(memberId),
        paymentId: randomUUID(),
        amountPaise: paid,
        method: n % 2 ? 'upi' : 'cash',
        receivedAt: new Date(now.getTime() - ((n * 5) % 20) * DAY).toISOString(),
        reference: '',
        note: '',
      });
    members.push({ memberId, name, n });
  }
  await call(`/rest/v1/gym_members?id=eq.${members[0].memberId}`, {
    method: 'PATCH',
    admin: true,
    body: { linked_user_id: member.id },
  });
  return { gymId, members, command };
}

/** The owner vouches for the last week's capture, then the sweep the scheduled job runs raises the follow-ups. */
async function seedCalls(call, owner, gymId, today) {
  for (let back = 7; back >= 1; back -= 1) {
    const command = {
      id: randomUUID(),
      gymId,
      ownerId: owner.id,
      kind: 'coverage.mark',
      payload: { date: addDays(today, -back), state: 'complete' },
    };
    await call('/rest/v1/rpc/gym_alert_command_v1', {
      method: 'POST',
      token: owner.token,
      body: { p_command: command },
    });
  }
  await call('/rest/v1/rpc/gym_alert_sweep_v1', {
    method: 'POST',
    admin: true,
    body: { p_gym: gymId },
  });
}

async function seedVisits(gym, today, now) {
  let count = 0;
  const failures = new Map();
  for (const { memberId, n } of gym.members) {
    // Members 4, 9 and 17 stopped coming two weeks ago: the at-risk list needs someone on it.
    const stoppedDaysAgo = [4, 9, 17].includes(n) ? 15 : 0;
    for (let back = 34; back >= 0; back -= 1) {
      if (back < stoppedDaysAgo) continue;
      const date = addDays(today, -back);
      if (wobble(n * 101 + back) > (back === 0 ? 0.42 : 0.55)) continue;
      const hour = 6 + Math.floor(wobble(n + back) * 14);
      const occurredAt = at(date, `${String(hour).padStart(2, '0')}:${n % 6}${back % 10}`);
      if (occurredAt > now) continue;
      try {
        await gym.command('visit.record', {
          memberId,
          visitId: randomUUID(),
          occurredAt: occurredAt.toISOString(),
        });
        count += 1;
      } catch (error) {
        failures.set(error.message, (failures.get(error.message) ?? 0) + 1);
      }
    }
  }
  return { count, failures: Object.fromEntries(failures) };
}

export async function seedDemo(keys, { now = new Date() } = {}) {
  const { call } = seeder(keys);
  const today = localDate(now);
  const member = await createAccount(call, DEMO_MEMBER);
  const owner = await createAccount(call, DEMO_OWNER);
  const plan = await seedProgramme(call, member, today);
  const workouts = await seedHistory(call, member, plan, today);
  await seedBody(call, member, today);
  const meals = await seedFood(call, member, today, now);
  const gym = await seedGym(call, owner, member, today, now);
  const visits = await seedVisits(gym, today, now);
  await seedCalls(call, owner, gym.gymId, today);
  return {
    today,
    memberId: member.id,
    ownerId: owner.id,
    gymId: gym.gymId,
    workouts,
    meals,
    visits,
    gymMembers: gym.members.length,
  };
}

if (invokedDirectly(import.meta.url)) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out) {
    process.stderr.write('usage: node scripts/demo/seed.mjs <replay stack dir> <result json>\n');
    process.exitCode = 2;
  } else if (!JOURNEY_PROJECT_ID.includes('demo')) {
    process.stderr.write(
      'Set JOURNEY_PROJECT_ID to a demo replay, for example fitlog_demo_replay\n',
    );
    process.exitCode = 2;
  } else {
    const result = await seedDemo(stack.keys(dir));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify(result)}\n`);
  }
}
