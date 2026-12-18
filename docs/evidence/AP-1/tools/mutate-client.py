#!/usr/bin/env python3
"""AP-1 client guard mutation checks: break one guard in the source, run the named jest files, require a failure, restore with git checkout.
usage: python3 docs/evidence/AP-1/tools/mutate-client.py   (run from the repository root; the working tree must be clean)"""
import subprocess, sys

M = 'apps/mobile/src/'
MUTATIONS = [
  ('similar-name: a word ending in ss is stemmed (press -> pres)', M+'features/manage/similar-name.ts',
   "word.length > 3 && word.endsWith('s') && !word.endsWith('ss')", "word.length > 3 && word.endsWith('s')", ['features/manage/__tests__/similar-name']),
  ('similar-name: the exercise being edited can warn about itself', M+'features/manage/similar-name.ts',
   ".filter((e) => e.id !== editingId)", ".filter(() => true)", ['features/manage/__tests__/similar-name']),
  ('similar-name: a one-letter typo is tolerated for any length', M+'features/manage/similar-name.ts',
   "Math.min(a.length, b.length) < 6", "Math.min(a.length, b.length) < 1", ['features/manage/__tests__/similar-name']),
  ('similar-name: archived exercises are not looked through', M+'features/manage/similar-name.ts',
   ".filter((e) => e.id !== editingId)", ".filter((e) => e.id !== editingId && !e.archived)", ['features/manage/__tests__/similar-name']),
  ('similar-name: accents are a difference', M+'features/manage/similar-name.ts',
   ".replace(/[\\u0300-\\u036f]+/g, '')", "", ['features/manage/__tests__/similar-name']),
  ('commands: an in-use refusal is recognised by the wrong code', M+'features/manage/manage-commands.ts',
   "code?: unknown }).code === '23503'", "code?: unknown }).code === '23505'", ['features/manage/__tests__']),
  ('commands: programme delete sent at version 0, not the version seen', M+'features/manage/manage-commands.ts',
   "deleteOperation('programme.delete', programme.id, programme.version,", "deleteOperation('programme.delete', programme.id, 0,", ['features/manage/__tests__']),
  ('commands: exercise delete sent at version 0', M+'features/manage/manage-commands.ts',
   "deleteOperation('exercise.delete', exercise.id, exercise.version,", "deleteOperation('exercise.delete', exercise.id, 0,", ['features/manage/__tests__']),
  ('commands: food delete sent at version 0', M+'features/manage/manage-commands.ts',
   "deleteOperation('food.delete', food.id, food.version,", "deleteOperation('food.delete', food.id, 0,", ['features/manage/__tests__']),
  ('delete flow: an in-use refusal is not surfaced', M+'features/manage/use-delete-flow.ts',
   "setInUse(true);", "", ['features/manage/__tests__']),
  ('delete flow: a refusal that is not in-use is swallowed', M+'features/manage/use-delete-flow.ts',
   "        throw error;\n", "        return;\n", ['features/manage/__tests__']),
  ('delete flow: the operation id is new on every confirmation (a retry would apply twice)', M+'features/manage/use-delete-flow.ts',
   "await send(operationId.current);", "await send(Crypto.randomUUID());", ['features/manage/__tests__']),
  ('programme manage: delete is sent without the confirmation dialog', M+'features/manage/ProgrammeManage.tsx',
   "    setStep(action);\n  };", "    if (action === 'delete') { confirmDelete(); return; }\n    setStep(action);\n  };", ['features/manage/__tests__/programme-manage']),
  ('programme manage: restore goes through programme.save again', M+'features/manage/ProgrammeManage.tsx',
   "store.restoreProgramme(programme.id)", "store.saveProgramme({ ...programme, archived: false })", ['features/manage/__tests__/programme-manage']),
  ('exercise manage: delete is sent without the confirmation dialog', M+'features/manage/ExerciseManage.tsx',
   "} else setStep(action);", "} else if (action === 'delete') { confirmDelete(); } else setStep(action);", ['features/manage/__tests__/exercise-manage']),
  ('food manage: delete is sent without the confirmation dialog', M+'features/manage/FoodManage.tsx',
   "} else setStep(action);", "} else if (action === 'delete') { confirmDelete(); } else setStep(action);", ['features/manage/__tests__/food-manage']),
  ('store: restoreProgramme queues programme.save', M+'data/member-store.ts',
   "op('programme.restore', id, old.version, {})", "op('programme.save', id, old.version, {})", ['data/__tests__/member-store-manage']),
  ('store: restoreProgramme at version 0', M+'data/member-store.ts',
   "op('programme.restore', id, old.version, {})", "op('programme.restore', id, 0, {})", ['data/__tests__/member-store-manage']),
  ('store: archiving a day leaves its pending occurrences', M+'data/member-store.ts',
   "occurrences: archive\n            ?", "occurrences: false\n            ?", ['data/__tests__/member-store-manage']),
  ('store: day.archive queues day.restore', M+'data/member-store.ts',
   "op(archive ? 'day.archive' : 'day.restore'", "op(archive ? 'day.restore' : 'day.restore'", ['data/__tests__/member-store-manage']),
  ('programme-model: archived days stay in the active list', M+'features/training/programmes/programme-model.ts',
   "p.days.filter((d) => !isArchivedDay(d))", "p.days", ['features/training/__tests__/programme-model']),
  ('programme-model: a copied day keeps its weekdays', M+'features/training/programmes/programme-model.ts',
   "    weekdays: [],\n    exercises: source.exercises", "    exercises: source.exercises", ['features/training/__tests__/programme-model']),
  ('food-search: the archived scope lists the catalogue too', M+'features/food/food-search.ts',
   "s.kind === 'food' && isMine(s) && archived(s)", "s.kind === 'food' && archived(s)", ['features/food/__tests__/food-search.test']),
  ('food-search: archived foods leak into the other scopes', M+'features/food/food-search.ts',
   ": !archived(s)", ": true", ['features/food/__tests__/food-search.test']),
  ('store: onlineDelete deletes while a change is still queued', M+'data/member-store.ts',
   "if (snapshot.operations.some((o) => isUnsynced(o) && !isReview(o)))", "if (false)", ['data/__tests__/member-store-manage']),
  ('store: onlineDelete does not send the queue first', M+'data/member-store.ts',
   "    async onlineDelete(work: () => Promise<void>) {\n      await store.sync();", "    async onlineDelete(work: () => Promise<void>) {", ['data/__tests__/member-store-manage']),
  ('exercise manage: delete bypasses the queue check (onlineWrite instead of onlineDelete)', M+'features/manage/ExerciseManage.tsx',
   "store.onlineDelete(", "store.onlineWrite(", ['features/manage/__tests__/exercise-manage']),
  ('exercise manage: every write gets a new operation id (a retry would apply twice)', M+'features/manage/use-operation-id.ts',
   "if (current.current?.key !== key)", "if (true)", ['features/manage/__tests__']),
  ('exercise manage: one operation id for every input (a different name would be refused by the server)', M+'features/manage/use-operation-id.ts',
   "if (current.current?.key !== key)", "if (current.current === null)", ['features/manage/__tests__']),
  ('exercise rename: no look-alike warning', M+'features/manage/ManageSheet.tsx',
   "const similar = findSimilar && name !== currentName ? findSimilar(name) : null;", "const similar = null;", ['features/manage/__tests__/exercise-manage']),
  ('rename: a 101-character name is accepted', M+'features/manage/ManageSheet.tsx',
   "name.length <= 100", "name.length <= 101", ['features/manage/__tests__/programme-manage']),
  ('programme detail: plan-day controls shown on an archived programme', M+'features/training/programmes/ProgrammeDetailScreen.tsx',
   "{!programme.archived && <DayManage", "{true && <DayManage", ['features/manage/__tests__/programme-manage']),
  ('exercise manage: archive does not reload the cache', M+'features/manage/ExerciseManage.tsx',
   "await store.onlineWrite(() =>\n        archiveExercise(", "await (async (f: () => Promise<unknown>) => f())(() =>\n        archiveExercise(", ['features/manage/__tests__/exercise-manage']),
]

def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)

def main():
    if run(['git', 'status', '--porcelain', '--untracked-files=no', '--', 'apps', 'packages']).stdout.strip():
        sys.exit('the working tree must be clean')
    only = sys.argv[1:]
    lines, survived = [], 0
    for name, path, frm, to, tests in MUTATIONS:
        if only and not any(o in name for o in only): continue
        text = open(path).read()
        if frm not in text:
            lines.append(f'BROKEN MUTATION (text not found): {name}'); survived += 1; continue
        open(path, 'w').write(text.replace(frm, to, 1))
        try:
            r = run(['npx', 'jest', '--no-coverage', '--silent', *tests], ) if False else subprocess.run(
                ['npx', 'jest', '--coverage=false', *tests], capture_output=True, text=True, cwd='apps/mobile')
            out = r.stdout + r.stderr
            tail = [l for l in out.splitlines() if l.startswith('Tests:')]
            failing = sorted({l.strip()[2:] for l in out.splitlines() if l.strip().startswith('● ') and ' › ' in l})
            status = 'caught' if r.returncode != 0 else 'SURVIVED'
            if r.returncode == 0: survived += 1
            lines.append(f"{status}: {name} -> {tail[0] if tail else '?'}; e.g. {failing[0] if failing else 'n/a'}")
        finally:
            run(['git', 'checkout', '--', path])
        clean = run(['git', 'status', '--porcelain', '--untracked-files=no', '--', 'apps', 'packages']).stdout.strip() == ''
        if not clean: lines.append('RESTORE FAILED'); break
    print('\n'.join(lines)); print(f'{len(lines) - survived} caught, {survived} not caught')
    sys.exit(1 if survived else 0)

main()
