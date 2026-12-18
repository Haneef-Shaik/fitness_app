/** Shared fixtures for the Train screen tests (SC-2): the SC-3 member fixture plus the store calls Train makes. */
import type { Operation } from '@fitlog/domain';
import { memberFixture, type FixtureOptions } from '@/features/progress/__tests__/member-fixtures';

export * from '@/features/progress/__tests__/member-fixtures';

export function operation(entityId: string, status: Operation['status'] = 'pending'): Operation {
  return {
    id: `00000000-0000-4000-8000-0000000007${entityId.slice(-2)}`,
    ownerId: '00000000-0000-4000-8000-0000000000aa',
    entityId,
    kind: 'session.update',
    baseRevision: 1,
    payload: {},
    createdAt: '2026-12-05T05:00:00Z',
    dependencies: [],
    attempts: 0,
    status,
    error: null,
  } as Operation;
}

export function trainMember(over: FixtureOptions & { operations?: Operation[] } = {}) {
  const base = memberFixture(over);
  return {
    ...base,
    operations: over.operations ?? [],
    store: {
      ...base.store,
      updateWorkout: jest.fn(async (..._args: unknown[]) => {}),
      deleteWorkout: jest.fn(async (..._args: unknown[]) => {}),
      correctWorkoutTimes: jest.fn(async (..._args: unknown[]) => {}),
      relinkWorkout: jest.fn(async (..._args: unknown[]) => {}),
      discardLocal: jest.fn(async (..._args: unknown[]) => {}),
      startWorkout: jest.fn(async (..._args: unknown[]) => 'started-session'),
      finishWorkout: jest.fn(async (..._args: unknown[]) => {}),
      saveProgramme: jest.fn(async (..._args: unknown[]) => {}),
      archiveProgramme: jest.fn(async (..._args: unknown[]) => {}),
      restoreProgramme: jest.fn(async (..._args: unknown[]) => {}),
      archiveDay: jest.fn(async (..._args: unknown[]) => {}),
      restoreDay: jest.fn(async (..._args: unknown[]) => {}),
      editSet: jest.fn(async (..._args: unknown[]) => {}),
      deleteSet: jest.fn(async (..._args: unknown[]) => {}),
      getSnapshot: jest.fn(() => ({ data: base.data })),
    },
  };
}
export type TrainMember = ReturnType<typeof trainMember>;

/** The jest mocks every Train screen test file declares at its top (jest hoists them per file, so they are copied, not imported). */
export const MOCK_NOTE =
  'See docs/plan/runs/SC-2/handoff.md: each test file mocks reanimated, window size, safe area, crypto and the router.';
