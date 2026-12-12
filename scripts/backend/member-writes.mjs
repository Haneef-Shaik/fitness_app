import { operation } from './plans-harness.mjs';

// MB-6 closed direct inserts on body_entries and goals: the app and every suite write them only as server commands. Older
// suites seed a member's own body entry or goal with a row in table shape; memberCommand turns that row into the
// apply_operation_v1 body for body.save or goal.save (base revision 0), so the seed takes the supported path. The server
// derives the local date, owner and revision itself.

/** The apply_operation_v1 request body that creates `row` (table-shaped) in `table` for its owner. */
export function memberCommand(table, row) {
  const owner = { id: row.owner_id };
  if (table === 'body_entries')
    return {
      p_operation: operation(owner, 'body.save', row.id, 0, {
        measuredAt: row.measured_at,
        timezone: row.timezone,
        weightKg: row.weight_kg ?? null,
        bodyFat: row.body_fat ?? null,
        measurements: row.measurements ?? {},
        notes: row.notes ?? '',
      }),
    };
  if (table === 'goals')
    return {
      p_operation: operation(owner, 'goal.save', row.id, 0, {
        name: row.name,
        type: row.goal_type,
        metric: row.metric,
        baseline: row.baseline,
        baselineCutoff: row.baseline_cutoff,
        startDate: row.start_date,
        deadline: row.deadline ?? null,
        target: row.target,
        status: row.status ?? 'active',
        notes: row.notes ?? '',
      }),
    };
  throw new Error(`No member command writes ${table}`);
}
export const MEMBER_COMMAND_PATH = '/rest/v1/rpc/apply_operation_v1';
