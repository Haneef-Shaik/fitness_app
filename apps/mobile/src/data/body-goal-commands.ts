import {
  bodyEntrySchema,
  goalSchema,
  operationSchema,
  type BodyEntry,
  type Goal,
  type Operation,
} from '@fitlog/domain';

// MB-6: body entries and goals are written only as server commands (supabase/migrations/20261214090100_mb6_body_goal_commands.sql).
// The server derives the owner, the local date and the revision; the payload carries only what the member entered. An edit or a
// delete names the revision it was made from, so a change made meanwhile on another device is refused (40001), never overwritten.

function operationOf(
  kind: Operation['kind'],
  ownerId: string,
  operationId: string,
  entityId: string,
  baseRevision: number,
  payload: Record<string, unknown>,
  createdAt: string,
): Operation {
  return operationSchema.parse({
    id: operationId,
    ownerId,
    entityId,
    kind,
    baseRevision,
    payload,
    createdAt,
    dependencies: [],
    attempts: 0,
    status: 'pending',
    error: null,
  });
}

/** body.save: base 0 creates the entry, a positive base edits that revision. */
export function bodySaveOperation(
  entry: BodyEntry,
  operationId: string,
  baseRevision: number,
  createdAt = new Date().toISOString(),
): Operation {
  const b = bodyEntrySchema.parse(entry);
  return operationOf(
    'body.save',
    b.ownerId,
    operationId,
    b.id,
    baseRevision,
    {
      measuredAt: b.measuredAt,
      timezone: b.timezone,
      weightKg: b.weightKg,
      bodyFat: b.bodyFat,
      measurements: b.measurements,
      notes: b.notes,
      // AP-10: where an imported weight came from is said once, on the create; the server keeps it through edits.
      ...(baseRevision === 0 && b.source !== null
        ? { source: b.source, externalId: b.externalId, sourceApp: b.sourceApp }
        : {}),
    },
    createdAt,
  );
}

export function bodyDeleteOperation(
  ownerId: string,
  entryId: string,
  baseRevision: number,
  operationId: string,
  createdAt = new Date().toISOString(),
): Operation {
  return operationOf('body.delete', ownerId, operationId, entryId, baseRevision, {}, createdAt);
}

/** goal.save: base 0 creates the goal, a positive base edits that revision (the old version is kept as a revision). */
export function goalSaveOperation(
  goal: Goal,
  ownerId: string,
  operationId: string,
  baseRevision: number,
  createdAt = new Date().toISOString(),
): Operation {
  const g = goalSchema.parse(goal);
  return operationOf(
    'goal.save',
    ownerId,
    operationId,
    g.id,
    baseRevision,
    {
      name: g.name,
      type: g.type,
      metric: g.metric,
      exerciseId: g.exerciseId,
      exerciseVersion: g.exerciseVersion,
      loadBasis: g.loadBasis,
      fixedLoadKg: g.fixedLoadKg,
      baseline: g.baseline,
      baselineSetId: g.baselineSetId,
      baselineCutoff: g.baselineCutoff,
      startDate: g.startDate,
      deadline: g.deadline,
      target: g.target,
      rangeMin: g.rangeMin,
      rangeMax: g.rangeMax,
      status: g.status,
      notes: g.notes,
    },
    createdAt,
  );
}

export function goalDeleteOperation(
  ownerId: string,
  goalId: string,
  baseRevision: number,
  operationId: string,
  createdAt = new Date().toISOString(),
): Operation {
  return operationOf('goal.delete', ownerId, operationId, goalId, baseRevision, {}, createdAt);
}
