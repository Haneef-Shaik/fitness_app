# PL-11 app guard mutations. Each breaks one guard, runs the two erasure test files, and restores the file.
#   python3 -I docs/evidence/PL-11/mutate-app.py
import pathlib, subprocess
ROOT=str(pathlib.Path(__file__).resolve().parents[3]/'apps/mobile')
TESTS=['src/data/__tests__/erasure-signal.test.ts','src/data/__tests__/erasure-notice.test.tsx']
M=[
 ('any-reply-is-erased','src/data/erasure-signal.ts',"reply.success && reply.data.status === 'erased'","reply.success"),
 ('any-http-status-counts','src/data/erasure-signal.ts',"if (response.status !== 200) return false;",""),
 ('no-deadline','src/data/erasure-signal.ts',"await Promise.race([asked, late])","await asked"),
 ('longer-deadline','src/data/erasure-signal.ts',"ERASURE_ASK_TIMEOUT_MS = 5000","ERASURE_ASK_TIMEOUT_MS = 600000"),
 ('server-never-asked','src/features/auth/forget-refused.ts',"const asked = noted.then(() => confirmedErased(userId));","const asked = noted.then(() => false);"),
 ('cleared-without-confirmation','src/features/auth/forget-refused.ts',"if (!(await asked)) return false;",""),
 ('confirmation-not-cleared','src/features/auth/forget-refused.ts',"    await clearErased(userId);\n    return true;\n  } finally","    return true;\n  } finally"),
 ('clear-beside-park','src/features/auth/forget-refused.ts',"await forgetAccount(userId, { erased: false }).catch","void forgetAccount(userId, { erased: false }).catch"),
 ('failed-clear-dropped','src/features/auth/forget-refused.ts',"if (cleared) await pending.remove(userId);","await pending.remove(userId);"),
 ('pending-never-retried','src/data/use-account-session.ts',"void retryPendingErasures().then","void Promise.resolve(null).then"),
 ('readmitted-still-asked','src/features/auth/forget-refused.ts',"if (!refused) {","if (false) {"),
 ('retry-notice-missing','src/data/use-account-session.ts',"now.phase === 'signed_out' ? { phase: 'refused', userId: null, erased: true } : now","now"),
 ('notice-ignores-confirmation','src/data/use-account-session.ts',"if (erased) setConfirmed(refusedUser);","void erased;"),
 ('confirmation-shows-for-anyone','src/data/use-account-session.ts',"state.userId === confirmed","confirmed !== null"),
 ('one-notice-for-both','src/features/auth/AccountRefused.tsx',"erased ? 'authErasedTitle' : 'authRefusedTitle'","'authRefusedTitle'"),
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
