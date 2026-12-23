# PL-11 app guard mutations. Each breaks one guard, runs the four erasure test files, and restores the file.
#   python3 -I docs/evidence/PL-11/mutate-app.py
import pathlib, subprocess
ROOT=str(pathlib.Path(__file__).resolve().parents[3]/'apps/mobile')
TESTS=['src/data/__tests__/erasure-signal.test.ts','src/data/__tests__/erasure-notice.test.tsx','src/features/auth/__tests__/erasure-pending.test.ts','src/features/auth/__tests__/forget-refused.test.ts']
M=[
 ('any-reply-is-erased','src/data/erasure-signal.ts',"reply.success && reply.data.status === 'erased'","reply.success"),
 ('any-http-status-counts','src/data/erasure-signal.ts',"if (response.status !== 200) return false;",""),
 ('no-deadline','src/data/erasure-signal.ts',"await Promise.race([asked, late])","await asked"),
 ('longer-deadline','src/data/erasure-signal.ts',"ERASURE_ASK_TIMEOUT_MS = 5000","ERASURE_ASK_TIMEOUT_MS = 600000"),
 ('server-never-asked','src/features/auth/forget-refused.ts',"const gone = await confirmedErased(userId);","const gone = false;"),
 ('cleared-without-confirmation','src/features/auth/forget-refused.ts',"if (!(await asked)) return false;",""),
 ('confirmation-not-cleared','src/features/auth/forget-refused.ts',"    await clearErased(userId);\n    return true;\n  } finally","    return true;\n  } finally"),
 ('clear-beside-park','src/features/auth/forget-refused.ts',"await forgetAccount(userId, { erased: false }).catch","void forgetAccount(userId, { erased: false }).catch"),
 ('failed-clear-marked-done','src/features/auth/forget-refused.ts',"if (cleared) await pending.update(userId, { cleared: true });","await pending.update(userId, { cleared: true });"),
 ('late-notice-lost-after-leaving','src/data/use-account-session.ts',"if (!refusedErased) tell(refusedUser);","void tell;"),
 ('late-notice-lost-at-the-gate','src/data/use-account-session.ts',"else if (erased) tell(userId);","else void erased;"),
 ('dropped-once-cleared-but-untold','src/features/auth/erasure-pending.ts',"!(entry.cleared && entry.told)","!entry.cleared"),
 ('told-never-written','src/data/use-account-session.ts',"return whenInFront(() => void noteErasureTold(toldUser));","return void noteErasureTold;"),
 ('stored-untold-ignored-at-launch','src/data/use-account-session.ts',"void untoldErasure().then(told);","void untoldErasure;"),
 ('confirmation-not-written-down','src/features/auth/forget-refused.ts',"if (gone) await pending.update(userId, { erased: true });",""),
 ('confirmation-puts-the-account-back','src/features/auth/forget-refused.ts',"if (gone) await pending.update(userId, { erased: true });","if (gone) await pending.add(userId, { erased: true });"),
 ('retry-confirmation-not-written-down','src/features/auth/forget-refused.ts',"await pending.update(id, { erased: true });",""),
 ('forgetting-marks-the-member-told','src/features/auth/forget-refused.ts',"erased ? { erased: true } : {}","erased ? { erased: true, told: true } : {}"),
 ('retry-tells-a-second-time','src/features/auth/forget-refused.ts',"if (inHand.has(id) || !now || now.told) continue;",""),
 ('retry-ignores-what-is-in-hand','src/features/auth/forget-refused.ts',"if (inHand.has(id)) continue;",""),
 ('unknown-admission-drops-the-record','src/features/auth/forget-refused.ts',"if (refused === null) continue;",""),
 ('failed-read-overwrites','src/features/auth/erasure-pending.ts',"const entries = next(await read())","const entries = next(await list())"),
 ('background-notice-counted','src/data/use-account-session.ts',"AppState.currentState !== 'background' && AppState.currentState !== 'inactive'","true"),
 ('late-notice-over-an-offline-account','src/data/use-account-session.ts',"now.phase === 'signed_out' ?","now.phase !== 'online' ?"),
 ('late-notice-for-a-told-refusal','src/data/use-account-session.ts',"if (!refusedErased) tell(refusedUser);","tell(refusedUser);"),
 ('another-member-interrupted','src/data/use-account-session.ts',"now.phase === 'signed_out' ? { phase: 'refused', userId: null, erased: true, gone } : now,","({ phase: 'refused', userId: null, erased: true, gone }),"),
 ('pending-never-retried','src/data/use-account-session.ts',"void retryPendingErasures(signedIn).then(told);","void signedIn;"),
 ('readmitted-still-asked','src/features/auth/forget-refused.ts',"if (!refused) {","if (false) {"),
 ('retry-notice-missing','src/data/use-account-session.ts',"void retryPendingErasures(signedIn).then(told);","void retryPendingErasures(signedIn);"),
 ('notice-ignores-confirmation','src/data/use-account-session.ts',"setConfirmed(refusedUser);","void setConfirmed;"),
 ('confirmation-shows-for-anyone','src/data/use-account-session.ts',"state.userId === confirmed","confirmed !== null"),
 ('one-notice-for-both','src/features/auth/AccountRefused.tsx',"const [title, body, action] = !erased","const [title, body, action] = true"),
 ('late-notice-not-marked-late','src/data/MemberProvider.tsx',"later={state.gone !== undefined}","later={false}"),
 ('late-title-says-your-account','src/features/auth/AccountRefused.tsx',"['authErasedLaterTitle',","['authErasedTitle',"),
 ('late-body-says-your-account','src/features/auth/AccountRefused.tsx',"'authErasedLaterBody',","'authErasedBody',"),
 ('admission-keeps-the-record','src/features/auth/OnboardingGate.tsx',"keep(forgetErasureRecord(userId));","void keep;"),
 ('old-record-clears-the-open-account','src/features/auth/forget-refused.ts',"if (!cleared && !isOpen(id)) await clearErased(id);","if (!cleared) await clearErased(id);"),
 ('open-account-not-passed','src/data/use-account-session.ts',"known.current === userId || unopened.current === userId","false"),
 ('unadmitted-sign-in-cleared','src/data/use-account-session.ts',"known.current === userId || unopened.current === userId","known.current === userId"),
 ('offline-check-keeps-the-record','src/data/use-account-session.ts',"if (accountStatus === 'active' && profile && isWanted()) void forgetErasureRecord(userId);",""),
 ('offline-check-drops-without-a-profile','src/data/use-account-session.ts',"accountStatus === 'active' && profile && isWanted()","accountStatus === 'active' && isWanted()"),
 ('late-active-answer-drops-the-record','src/data/use-account-session.ts',"accountStatus === 'active' && profile && isWanted()","accountStatus === 'active' && profile"),
 ('gate-drops-without-an-active-account','src/features/auth/OnboardingGate.tsx',"if (snapshot.state.accountStatus === 'active') keep(","keep("),
 ('gate-keeps-the-error-panel','src/features/auth/OnboardingGate.tsx',"if (onRefused) return onRefused(userId, isErasure(failure));",""),
 ('gate-drops-the-erasure-word','src/features/auth/OnboardingGate.tsx',"return onRefused(userId, isErasure(failure));","return onRefused(userId, false);"),
 ('gate-unavailable-never-asks','src/features/auth/OnboardingGate.tsx',"forgetRefused(userId, false).then","forgetAccount(userId).then(() => false).then"),
 ('gate-unavailable-never-says-erased','src/features/auth/OnboardingGate.tsx',"if (erased) onRefused?.(userId, true);","void erased;"),
]
caught=0
for name,f,a,b in M:
    p=f'{ROOT}/{f}'
    orig=open(p).read()
    assert orig.count(a)==1,(name,orig.count(a))
    open(p,'w').write(orig.replace(a,b))
    try:
        r=subprocess.run(['pnpm','exec','jest',*TESTS,'--ci','--no-watchman'],cwd=ROOT,capture_output=True,text=True)
    finally:
        open(p,'w').write(orig)
    failed=[l.strip() for l in (r.stdout+r.stderr).splitlines() if l.strip().startswith('● ') and 'Console' not in l]
    ok=r.returncode!=0 and bool(failed)
    caught+=ok
    print(f"{'CAUGHT' if ok else 'MISSED'} {name}: {a.strip()[:90]!r} -> {b.strip()[:60]!r}")
    for l in failed[:2]: print('    '+l)
print(f'\n{caught} of {len(M)} mutations caught; every file was restored')
