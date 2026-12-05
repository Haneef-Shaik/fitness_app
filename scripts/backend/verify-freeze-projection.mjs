import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { LOCAL_API_URL, REPO_ROOT, invokedDirectly, localDatabase } from './local-stack.mjs';

// G17.api box 2 (PRD 13.1 and 13.2; AC22, AC36): the October/November 2026 freeze fixture and its neighbours, with the literal
// PRD dates. The command layer takes "today" from the real clock, so those dates are reached by calling private.freeze_projection
// (the function every freeze preview and approval runs) with an explicit today. The API-level counterpart with live dates is
// verify-freezes.mjs. The target is the checked local project named by the two arguments, never a default container.

export function run({ projectDir = REPO_ROOT, expectedApiUrl = LOCAL_API_URL } = {}) {
  const db = localDatabase({ projectDir, expectedApiUrl });
  const query = (text) => {
    const out = db.psql(['-At', '-c', text]);
    if (out.status !== 0) throw new Error(out.stderr.trim() || 'psql failed');
    return out.stdout.trim();
  };
  const id = randomUUID();
  const renewal = randomUUID();
  const freeze = randomUUID();
  const terms = [
    {
      id,
      starts_on: '2026-10-01',
      ends_on: '2026-11-01',
      original_ends_on: '2026-11-01',
      cancelled_on: null,
      revision: 1,
      snapshot: { freeze_days: 7, duration_value: 1, duration_unit: 'months' },
    },
    {
      id: renewal,
      starts_on: '2026-11-01',
      ends_on: '2026-12-01',
      original_ends_on: '2026-12-01',
      cancelled_on: null,
      revision: 1,
      snapshot: { freeze_days: 30, duration_value: 1, duration_unit: 'months' },
    },
  ];
  const freezes = [
    {
      id: freeze,
      membership_id: id,
      starts_on: '2026-10-30',
      ends_on: '2026-11-03',
      status: 'pending',
      revision: 1,
    },
  ];
  const project = (t, f, mode, returns = null, shift = true, today = '2026-10-19') =>
    JSON.parse(
      query(
        `select private.freeze_projection($terms$${JSON.stringify(t)}$terms$::jsonb,$freezes$${JSON.stringify(f)}$freezes$::jsonb,'${id}'::uuid,'${freeze}'::uuid,'${mode}',${returns ? `'${returns}'::date` : 'null::date'},'${today}'::date,${shift})`,
      ),
    );
  const end = (start, value, unit) =>
    query(`select private.membership_end('${start}'::date,${value},'${unit}')`);
  const results = [];
  const check = (name, body) => {
    try {
      body();
      results.push({ name, ok: true });
    } catch (error) {
      results.push({ name, ok: false, error: error.message.split('\n')[0] });
    }
  };

  check(
    'AC22 plan dates: fixed days are exact; calendar months keep the original day or take the whole last day of a short month',
    () => {
      assert.equal(
        end('2026-10-01', 30, 'days'),
        '2026-10-31',
        '30 days from 1 October is valid through 30 October',
      );
      assert.equal(
        end('2027-01-31', 1, 'months'),
        '2027-03-01',
        '31 January 2027 + 1 month: valid through 28 February',
      );
      assert.equal(
        end('2028-01-31', 1, 'months'),
        '2028-03-01',
        '31 January 2028: valid through 29 February',
      );
      assert.equal(
        end('2027-01-15', 1, 'months'),
        '2027-02-15',
        '15 January: valid through 14 February',
      );
      assert.equal(
        end('2027-01-31', 2, 'months'),
        '2027-03-31',
        '31 January + 2 months: valid through 30 March',
      );
      assert.equal(
        end('2027-03-01', 1, 'months'),
        '2027-04-01',
        'the renewal after 31 January starts 1 March and is valid through 31 March',
      );
    },
  );
  check(
    'AC22/AC36 the fixture: a 30 October to 3 November freeze (4 dates) moves the end to 5 November and the renewal to 5 November, valid through 4 December',
    () => {
      const approved = project(terms, freezes, 'approve');
      assert.equal(approved.consumedDays, 4);
      assert.equal(approved.remainingDays, 3, 'sold allowance 7 less 4');
      assert.equal(approved.changes[0].endsOn, '2026-11-05');
      assert.equal(approved.changes[1].startsOn, '2026-11-05');
      assert.equal(approved.changes[1].endsOn, '2026-12-05');
      assert.equal(approved.needsShift, true);
    },
  );
  check(
    'AC22/AC36 declining the shift: the review still reports that a shift is needed and changes no renewal (the command then rejects the whole approval; verify-freezes.mjs)',
    () => {
      const declined = project(terms, freezes, 'approve', null, false);
      assert.equal(
        declined.needsShift,
        true,
        'the command layer rejects the whole approval when a needed shift is declined',
      );
      assert.equal(declined.changes.length, 1, 'no renewal date is part of the change set');
      assert.equal(
        declined.proposedRenewals[0].startsOn,
        '2026-11-05',
        'the review shows the suggested renewal date',
      );
    },
  );
  const frozenTerms = terms.map((t, i) => {
    const moved = project(terms, freezes, 'approve').changes[i];
    return {
      ...t,
      revision: 2,
      starts_on: moved.startsOn,
      ends_on: moved.endsOn,
      original_ends_on: moved.originalEndsOn,
    };
  });
  const approvedFreeze = [{ ...freezes[0], status: 'approved' }];
  check(
    'AC22/AC36 a return on 1 November (2 frozen dates): end 3 November, allowance left 5, renewal moves to 3 November if accepted',
    () => {
      const returned = project(
        frozenTerms,
        approvedFreeze,
        'unfreeze',
        '2026-11-01',
        true,
        '2026-11-01',
      );
      assert.equal(returned.changes[0].endsOn, '2026-11-03');
      assert.equal(returned.changes[1].startsOn, '2026-11-03');
      assert.equal(returned.changes[1].endsOn, '2026-12-03');
      assert.equal(returned.remainingDays, 5);
      assert.equal(returned.restoredDays, 2, 'the two unused frozen days come back');
    },
  );
  check(
    'AC22/AC36 declining the earlier shift keeps the renewal at 5 November and shows the explicit gap of 3 and 4 November',
    () => {
      const gap = project(
        frozenTerms,
        approvedFreeze,
        'unfreeze',
        '2026-11-01',
        false,
        '2026-11-01',
      );
      assert.equal(gap.changes.length, 1, 'only the base term changes');
      assert.equal(gap.changes[0].endsOn, '2026-11-03');
      assert.equal(gap.gapDays, 2, '3 and 4 November are shown as an inactive gap, not filled');
      assert.equal(gap.proposedRenewals[0].startsOn, '2026-11-03');
    },
  );
  check(
    'AC36 the sold allowance is authoritative: zero sold, only two left of seven, or 30 with two left all reject a longer request',
    () => {
      assert.throws(
        () =>
          project(
            [{ ...terms[0], snapshot: { ...terms[0].snapshot, freeze_days: 0 } }, terms[1]],
            freezes,
            'approve',
          ),
        /allowance/,
      );
      const prior = {
        id: randomUUID(),
        membership_id: id,
        starts_on: '2026-10-05',
        ends_on: '2026-10-10',
        status: 'approved',
      };
      assert.throws(
        () => project(terms, [...freezes, prior], 'approve'),
        /allowance/,
        'five used days leave only two of the sold seven',
      );
      const thirty = terms.map((t) => ({ ...t, snapshot: { ...t.snapshot, freeze_days: 30 } }));
      const used28 = {
        id: randomUUID(),
        membership_id: id,
        starts_on: '2026-10-01',
        ends_on: '2026-10-29',
        status: 'approved',
      };
      assert.throws(
        () =>
          project(
            thirty,
            [{ ...freezes[0], starts_on: '2026-10-29', ends_on: '2026-11-01' }, used28],
            'approve',
          ),
        /allowance/,
        'a 30-day default plan with two days left rejects a three-day request',
      );
      assert.doesNotThrow(
        () =>
          project(
            thirty,
            [{ ...freezes[0], starts_on: '2026-10-29', ends_on: '2026-10-31' }, used28],
            'approve',
          ),
        'two days fit',
      );
    },
  );
  check(
    'AC22/AC36 overlap and started renewals are refused: overlapping freezes, and a renewal that has already started cannot move',
    () => {
      const overlap = {
        id: randomUUID(),
        membership_id: id,
        starts_on: '2026-10-30',
        ends_on: '2026-10-31',
        status: 'approved',
      };
      assert.throws(
        () => project(terms, [...freezes, overlap], 'approve'),
        /overlap|Review|allowance/i,
      );
      assert.throws(
        () => project(terms, freezes, 'approve', null, true, '2026-11-01'),
        /already-started renewal/,
        'an already-started renewal must not move',
      );
    },
  );
  check('AC36 leap year and DST: dates are counted as calendar dates, not 24-hour spans', () => {
    const leapTerms = terms.map((t, i) => ({
      ...t,
      starts_on: i ? '2028-03-01' : '2028-02-01',
      ends_on: i ? '2028-04-01' : '2028-03-01',
      original_ends_on: i ? '2028-04-01' : '2028-03-01',
    }));
    const leap = project(
      leapTerms,
      [{ ...freezes[0], starts_on: '2028-02-28', ends_on: '2028-03-01' }],
      'approve',
      null,
      true,
      '2028-02-01',
    );
    assert.equal(leap.consumedDays, 2, '28 and 29 February');
    assert.equal(leap.changes[0].endsOn, '2028-03-03');
    const dstTerms = terms.map((t, i) => ({
      ...t,
      starts_on: i ? '2026-03-31' : '2026-03-01',
      ends_on: i ? '2026-04-30' : '2026-03-31',
      original_ends_on: i ? '2026-04-30' : '2026-03-31',
    }));
    assert.equal(
      project(
        dstTerms,
        [{ ...freezes[0], starts_on: '2026-03-07', ends_on: '2026-03-09' }],
        'approve',
        null,
        true,
        '2026-03-01',
      ).consumedDays,
      2,
      'a DST weekend still counts calendar dates',
    );
  });
  return results;
}

if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  const results = run(projectDir ? { projectDir, expectedApiUrl } : {});
  for (const r of results)
    console.log(`${r.ok ? 'ok' : 'not ok'} - ${r.name}${r.ok ? '' : `\n  ${r.error}`}`);
  const failed = results.filter((r) => !r.ok);
  if (failed.length) {
    console.error(`\n${failed.length} of ${results.length} freeze projection checks failed`);
    process.exitCode = 1;
  } else console.log(`\nfreeze projection passed, ${results.length} checks`);
}
