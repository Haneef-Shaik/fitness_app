"""Mutation checks of G20.app. Usage, from the repo root: python3 docs/evidence/G20.app/mutate.py apps/mobile [mutation names...]
Each mutation breaks one guard in the source, runs the test file that must notice, counts as caught only if a failing test's name
contains the expected words, and puts the source back. Run it on a clean tree."""
import json, subprocess, sys, pathlib, tempfile

root = pathlib.Path(sys.argv[1])
C = 'src/features/gym/calls/'
T_contact = C + '__tests__/contact'
T_outcome = C + '__tests__/outcome'
T_scan = C + '__tests__/no-automated-call'
T_screen = 'src/features/gym/screens/__tests__/calls-screen'
T_route = 'src/shell/__tests__/route-permissions-g20'

# name, [(file, old, new)], test path, a test title that must fail
M = [
 ('contactAllowed-ignored-in-model', [(C+'contact.ts', "if (input.contactAllowed !== true) return [];", "")], T_contact,
  'offers nothing when the member has opted out'),
 ('contactAllowed-ignored-on-screen', [(C+'contact.ts', "if (input.contactAllowed !== true) return [];", ""),
   (C+'ContactActions.tsx', "if (!contactAllowed) return <AppText tone=\"muted\">{t('gymCallsOptedOut')}</AppText>;", "")], T_screen,
  'on an overdue renewal'),
 ('opens-on-mount', [(C+'ContactActions.tsx', "const [failed, setFailed] = useState(false);", "const [failed, setFailed] = useState(false);\n  useEffect(() => {\n    const first = contactTargets({ contactAllowed, phone: member?.phone })[0];\n    if (first) void openContact(first);\n  }, [contactAllowed, member?.phone]);"),
   (C+'ContactActions.tsx', "import { useState } from 'react';", "import { useEffect, useState } from 'react';")], T_screen,
  'opens nothing on load'),
 ('tap-records-contact', [(C+'ContactActions.tsx', "setFailed(false);\n", "setFailed(false);\n    void sendAlertCommand({\n      id: '00000000-0000-4000-8000-00000000fff1',\n      gymId: '11111111-1111-4111-8111-111111111111',\n      kind: 'alert.resolve',\n      payload: { alertId: '00000000-0000-4000-8000-000000000101' },\n    });\n"),
   (C+'ContactActions.tsx', "import type { CallMember } from './calls-api';", "import { sendAlertCommand, type CallMember } from './calls-api';")], T_screen,
  'one tap on Call opens the dialler once and records nothing'),
 ('default-evidence-verified-absence', [(C+'outcome.ts', "Object.freeze({ disposition: null, evidence: 'unknown' })", "Object.freeze({ disposition: null, evidence: 'absence_capture' })")], T_screen,
  'the outcome starts with no contact result and Unknown evidence'),
 ('disposition-sets-verification', [(C+'outcome.ts', "return { disposition, evidence: allowed ? draft.evidence : 'unknown' };", "return { disposition, evidence: disposition === 'plans_to_return' ? 'absence_member' : allowed ? draft.evidence : 'unknown' };")], T_outcome,
  'never verifies anything by itself'),
 ('refused-evidence-kept', [(C+'outcome.ts', "return { disposition, evidence: allowed ? draft.evidence : 'unknown' };", "return { disposition, evidence: allowed || draft.evidence ? draft.evidence : 'unknown' };")], T_outcome,
  'puts the evidence back to Unknown'),
 ('latest-outcome-merges-fields', [(C+'CallCards.tsx', "t(VERIFICATION_KEYS[latest.verification])", "t(VERIFICATION_KEYS[latest.disposition === 'plans_to_return' ? 'verified_absence' : latest.verification])")], T_screen,
  'shows the contact result and the absence check as two separate lines'),
 ('capture-evidence-always-offered', [(C+'OutcomeSheet.tsx', "key !== 'absence_capture' || captureComplete", "key !== 'absence_capture' || captureComplete || true")], T_screen,
  'offers capture evidence only for a period that was fully captured'),
 ('unmarked-day-reads-captured', [(C+'CoverageCard.tsx', ": 'gymCallsDayUnchecked';", ": 'gymCallsDayComplete';")], T_screen,
  'a day nobody marked reads as not checked'),
 ('new-command-id-every-retry', [(C+'use-alert-commands.ts', "earlier?.payload === payload ? earlier.id : Crypto.randomUUID()", "Crypto.randomUUID()")], T_screen,
  'keeps the same command id'),
 ('front-desk-allowed', [('src/shell/staff-actions.ts', "'retention.follow_up': ['owner', 'manager'],", "'retention.follow_up': ['owner', 'manager', 'front_desk'],")], T_route,
  'front desk, a trainer'),
 ('call-link-elsewhere', [(C+'PagedList.tsx', "const PAGE = 20;", "const PAGE = 20;\nexport const HELP = 'tel:100';")], T_scan,
  'only the contact module builds a call or chat link'),
 ('telephony-vendor-added', [(C+'PagedList.tsx', "const PAGE = 20;", "const PAGE = 20;\nexport const DIALER = 'twilio';")], T_scan,
  'nothing shipped names a telephony vendor'),
 ('archived-members-kept', [(C+'calls-api.ts', "return { calls: withoutArchived(calls, members), members };", "return { calls, members };")], T_screen,
  'drops everything about a member who is archived'),
 ('no-reload-on-focus', [('src/features/gym/screens/CallsScreen.tsx', "if (focused.current) reload();", "")], T_screen,
  'coming back to the screen'),
 ('no-reload-on-app-active', [('src/features/gym/screens/CallsScreen.tsx', "if (next === 'active') reload();", "")], T_screen,
  'app comes back to the front'),
 ('stale-lists-dropped', [('src/features/gym/screens/CallsScreen.tsx', "state.status === 'loading' || unreachable ? kept : null", "state.status === 'loading' ? kept : null")], T_screen,
  'keeps the lists on screen'),
 ('no-in-flight-guard', [(C+'use-alert-commands.ts', "if (inFlight.current) return 'ignored';", "")], T_screen,
  'two presses before the screen has redrawn'),
 ('one-failed-id-only', [(C+'use-alert-commands.ts', "failed.current.set(slot, { payload, id });", "failed.current.clear();\n    failed.current.set(slot, { payload, id });")], T_screen,
  'keeps the id of a lost outcome'),
 ('stale-capture-claim', [(C+'CallCards.tsx', "reason !== 'capture_complete' || alert.coverageGaps.length === 0", "reason !== 'capture_complete' || alert.coverageGaps.length >= 0")], T_screen,
  'does not claim full capture'),
 ('card-error-hidden', [(C+'CallCards.tsx', "{problem && <Banner kind=\"error\" message={t(problem)} />}", "")], T_screen,
  'shows a failed snooze on its own card'),
 ('react-native-linking-opener', [(C+'PagedList.tsx', "const PAGE = 20;", "const PAGE = 20;\nexport const go = (l: { openURL(u: string): void }, u: string) => l.openURL(u);")], T_scan,
  'only the contact module hands a link to another app'),
]
only = sys.argv[2:]
caught = 0
ran = 0
for name, edits, test, expect in M:
    if only and name not in only: continue
    ran += 1
    saved = {}
    try:
        for f, old, new in edits:
            p = root / f
            s = p.read_text()
            saved.setdefault(f, s)
            assert s.count(old) == 1, (name, f, old, s.count(old))
            p.write_text(s.replace(old, new))
        out = pathlib.Path(tempfile.mkdtemp()) / 'jest.json'
        subprocess.run(['npx','jest',test,'--watchman=false','--json','--outputFile',str(out)], cwd=root, capture_output=True, text=True)
        res = json.loads(out.read_text())
        failed = [a['fullName'] for r in res['testResults'] for a in r['assertionResults'] if a['status']=='failed']
        hit = [t for t in failed if expect in t]
        if hit:
            caught += 1
            print(f"CAUGHT  {name}: {len(failed)} failed, e.g. \"{hit[0]}\"")
        else:
            print(f"MISSED  {name}: expected \"{expect}\"; failed: {failed[:4]}")
    finally:
        for f, s in saved.items():
            (root / f).write_text(s)
print(f"{caught} of {ran} mutations caught")
