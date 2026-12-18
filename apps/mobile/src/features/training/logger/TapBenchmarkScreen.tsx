import { useEffect, useState, useSyncExternalStore } from 'react';
import * as Crypto from 'expo-crypto';
import { seedMemberData, REALISTIC_HISTORY } from '@/data/commit-benchmark-seed';
import { openCache } from '@/data/cache';
import { createMemberStore, type MemberStore, type MemberTransport } from '@/data/member-store';
import type { Profile } from '@/data/types';
import { AppText, Screen } from '@/ui';
import { LoggerView, type LoggerNav } from './LoggerView';
import { lagProbe } from './js-lag-probe';
import { TAP_LINE } from './tap-timing';

/**
 * SC-1 box 3, benchmark builds only (`EXPO_PUBLIC_TAP_BENCHMARK=1`, read in the root layout): the real
 * logger over the real store and the real encrypted cache, seeded with the MB-3 heavy member and offline,
 * so the figure lines up with MB-3's data-layer measurement. A script taps Log set through adb
 * (docs/evidence/SC-1/tools/tap-p95.mjs); each durable commit logs one `FITLOG_SC1_TAP` line. After
 * ten sets a workout is finished and the next one starts; after twenty the run reports its outbox.
 * A synthetic account with no sign-in and no network: nothing here reaches a server.
 */
const OWNER = '00000000-0000-4000-8000-0000000000c1';
export const TAP_SESSIONS = 20;
export const TAP_COMMITS_PER_SESSION = 10;

const offline: MemberTransport = {
  load: () => Promise.reject(new Error('Network request failed')),
  send: () => Promise.reject(new Error('Network request failed')),
};
const profile: Profile = {
  id: OWNER,
  displayName: 'Benchmark',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 4,
};
const nav: LoggerNav = {
  back: () => {},
  toSync: () => {},
  toEditSet: () => {},
  toAddExercise: () => {},
  toPlates: () => {},
  toToday: () => {},
  toHistory: () => {},
};

async function openBenchmark(): Promise<MemberStore> {
  const cache = await openCache(OWNER);
  await cache.clear();
  await cache.write(seedMemberData(OWNER, REALISTIC_HISTORY), [], {});
  const store = createMemberStore(profile, cache, offline, Crypto.randomUUID);
  await store.initialize({ awaitSync: false });
  return store;
}

async function startNext(store: MemberStore, n: number) {
  const programme = store.getSnapshot().data.programmes[0];
  const day = programme?.days[n % (programme?.days.length ?? 1)];
  return store.startWorkout(day?.name ?? 'Benchmark', day, programme);
}

function Running({ store }: { store: MemberStore }) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [session, setSession] = useState<{ id: string; n: number } | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    void startNext(store, 0).then((id) => setSession({ id, n: 1 }));
  }, [store]);
  const workout = session && snapshot.data.sessions.find((s) => s.id === session.id);
  const logged = workout?.sets.filter((s) => !s.deletedAt).length ?? 0;
  useEffect(() => {
    if (!session || logged < TAP_COMMITS_PER_SESSION) return;
    void (async () => {
      await store.finishWorkout(session.id);
      if (session.n >= TAP_SESSIONS) {
        const commits = store
          .getSnapshot()
          .operations.filter((o) => o.kind === 'set.commit').length;
        console.info(
          `${TAP_LINE}_DONE ${JSON.stringify({ sessions: session.n, durableCommits: commits })}`,
        );
        setDone(true);
        return;
      }
      setSession({ id: await startNext(store, session.n), n: session.n + 1 });
    })();
  }, [logged, session, store]);
  if (done || !session)
    return (
      <Screen>
        <AppText>{TAP_LINE}</AppText>
      </Screen>
    );
  return (
    <LoggerView
      key={session.id}
      member={{ store, profile, ...snapshot }}
      sessionId={session.id}
      nav={nav}
    />
  );
}

export function TapBenchmarkScreen() {
  const [store, setStore] = useState<MemberStore | null>(null);
  useEffect(() => {
    let active = true;
    lagProbe(); // probe builds start the stall recorder before the first tap
    void openBenchmark()
      .then((opened) => {
        if (active) setStore(opened);
        console.info(`${TAP_LINE}_READY`);
      })
      .catch((error: unknown) => console.info(`${TAP_LINE}_ERROR ${String(error)}`));
    return () => {
      active = false;
    };
  }, []);
  return store ? (
    <Running store={store} />
  ) : (
    <Screen>
      <AppText>{TAP_LINE}</AppText>
    </Screen>
  );
}
