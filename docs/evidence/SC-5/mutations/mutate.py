import subprocess, sys, re, json
ROOT = '/Users/Adya/personals/fitness_app/.claude/worktrees/agent-a0ccad99718412f39'
M = ROOT + '/apps/mobile/'
muts = [
 ('flag-gate-removed', 'src/features/auth/targets-flow.ts', "  if (!enabled) return { kind: 'manual' };\n", "", 'src/features/auth/__tests__/targets-flow.test.ts'),
 ('estimate-constant-inferred', 'src/features/auth/targets-flow.ts', "  if (inputs.constant === null) missing.push('constant');\n", "", 'src/features/auth/__tests__/targets-flow.test.ts'),
 ('adult-cutoff-17', 'src/features/auth/auth-rules.ts', "const year = Number(match[1]) - ADULT_AGE_YEARS;", "const year = Number(match[1]) - 17;", 'src/features/auth/__tests__/auth-rules.test.ts'),
 ('age-uses-utc-not-member-zone', 'src/features/auth/auth-rules.ts', "const cutoff = adultCutoff(localDateAt(now, timezone));", "const cutoff = adultCutoff(localDateAt(now, 'UTC'));", 'src/features/auth/__tests__/auth-rules.test.ts'),
 ('under18-local-refusal-removed', 'src/features/auth/EligibilityScreen.tsx', "      return void refuseUnder18();\n    }\n    const activation", "    }\n    const activation", 'src/features/auth/__tests__/eligibility-screen.test.tsx'),
 ('draft-not-cleared-on-refusal', 'src/features/auth/EligibilityScreen.tsx', "  async function refuseUnder18() {\n    await eligibilityDrafts.clear(userId);", "  async function refuseUnder18() {", 'src/features/auth/__tests__/eligibility-screen.test.tsx'),
 ('stale-notice-acceptance-counts', 'src/features/auth/EligibilityScreen.tsx', "    draftNotices.termsVersion === notices.terms &&\n    draftNotices.privacyVersion === notices.privacy;", "    draftNotices.termsVersion !== undefined;", 'src/features/auth/__tests__/eligibility-screen.test.tsx'),
 ('gate-ignores-resume-step', 'src/features/auth/OnboardingGate.tsx', "  const step = resumeStep(snapshot.state);", "  const step = 'home' as ReturnType<typeof resumeStep>;", 'src/features/auth/__tests__/onboarding-gate.test.tsx'),
 ('offline-admission-always', 'src/features/auth/OnboardingGate.tsx', "const admitted = await firstRun.wasAdmitted(userId).catch(() => false);", "const admitted = true;", 'src/features/auth/__tests__/onboarding-gate.test.tsx'),
 ('first-run-not-begun-after-body', 'src/features/auth/OnboardingGate.tsx', "    if (next === 'done') await firstRun.begin(userId).catch(() => undefined);\n", "", 'src/features/auth/__tests__/onboarding-gate.test.tsx'),
 ('raw-server-text-shown', 'src/features/auth/auth-rules.ts', "  return 'authErrGeneric';\n}", "  return text as never;\n}", 'src/features/auth/__tests__/auth-flow.test.tsx'),
 ('fake-issuer-url-unchecked', 'src/features/auth/fake-credentials.ts', "  if (!LOCAL_URL.test(issuerUrl))\n    throw new Error('The fake issuer must be a local http://host:port URL');\n", "", 'src/features/auth/__tests__/auth-modules.test.ts'),
 ('body-skip-sends-answers', 'src/features/auth/SetupStepScreen.tsx', "{ skip: () => void save({}) }", "{ skip: () => void save({ activity: 'low' }) }", 'src/features/auth/__tests__/setup-steps.test.tsx'),
 ('required-step-can-skip', 'src/features/auth/SetupStepScreen.tsx', "    value !== null,\n  );\n}\n\nfunction ScheduleStep", "    true,\n  );\n}\n\nfunction ScheduleStep", 'src/features/auth/__tests__/setup-steps.test.tsx'),
 ('estimate-saved-as-manual-method', 'src/features/auth/targets-flow.ts', "? 'estimate' : 'manual';", "? 'manual' : 'manual';", 'src/features/auth/__tests__/first-run-offers.test.tsx'),
 ('flag-ignored-in-screen', 'src/features/auth/FirstRunOffers.tsx', "    estimatesEnabled,\n  );\n  const estimate", "    true,\n  );\n  const estimate", 'src/features/auth/__tests__/first-run-offers.test.tsx'),
 ('recovery-event-ignored', 'src/data/MemberProvider.tsx', "if (event === 'PASSWORD_RECOVERY') setRecovery(true);", "", 'src/features/auth/__tests__/recovery-route.test.tsx'),
 ('app-mounted-without-gate', 'src/data/MemberProvider.tsx', "<OnboardingGate session={session}>", "<>{/*gate*/}", 'src/features/auth/__tests__/recovery-route.test.tsx'),
 ('network-gate-removed', 'src/features/auth/OnboardingGate.tsx', "isNetworkFailure(failure) && (await deviceAdmits(userId))", "await deviceAdmits(userId)", 'src/features/auth/__tests__/onboarding-gate.test.tsx'),
 ('admission-not-taken-back', 'src/features/auth/OnboardingGate.tsx', "        else void firstRun.unmarkAdmitted(userId).catch(() => undefined);\n", "", 'src/features/auth/__tests__/onboarding-gate.test.tsx'),
 ('admitted-written-at-any-step', 'src/features/auth/OnboardingGate.tsx', "if (resumeStep(snapshot.state) === 'home')\n          void firstRun.markAdmitted", "if (true)\n          void firstRun.markAdmitted", 'src/features/auth/__tests__/onboarding-gate.test.tsx'),
 ('cached-profile-not-admission', 'src/features/auth/session-actions.ts', "return Boolean((await cache.read())?.drafts.__profile);", "return false;", 'src/features/auth/__tests__/session-actions.test.ts'),
 ('network-means-any-text', 'src/features/auth/auth-rules.ts', "return NETWORK.test(text) && !answered;", "return NETWORK.test(text);", 'src/features/auth/__tests__/auth-rules.test.ts'),
 ('stale-notices-not-mapped', 'src/features/auth/auth-rules.ts', "  if (code === '22023' && /accept the current/i.test(text)) return 'authErrNoticesChanged';\n", "", 'src/features/auth/__tests__/eligibility-screen.test.tsx'),
 ('unreadable-draft-blocks-form', 'src/features/auth/EligibilityScreen.tsx', "() => active && setLoaded(true),", "() => undefined,", 'src/features/auth/__tests__/eligibility-screen.test.tsx'),
 ('refusal-needs-draft-clear', 'src/features/auth/EligibilityScreen.tsx', "await eligibilityDrafts.clear(userId).catch(() => undefined); // the refusal", "await eligibilityDrafts.clear(userId); // the refusal", 'src/features/auth/__tests__/eligibility-screen.test.tsx'),
 ('zone-hardcoded-utc', 'src/features/auth/EligibilityScreen.tsx', "const [timezone] = useState(deviceZone);", "const [timezone] = useState('UTC');", 'src/features/auth/__tests__/eligibility-screen.test.tsx'),
 ('keychain-backup-allowed', 'src/features/auth/device-store.native.ts', "      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,\n", "", 'src/features/auth/__tests__/device-store.test.ts'),
 ('fake-url-lan-allowed', 'src/features/auth/fake-credentials.ts', "(?:10\\.0\\.2\\.2|127\\.0\\.0\\.1|localhost):", "(?:10\\.0\\.2\\.2|127\\.0\\.0\\.1|localhost|192\\.168\\.\\d{1,3}\\.\\d{1,3}):", 'src/features/auth/__tests__/auth-modules.test.ts'),
 ('first-run-offers-not-wrapped', 'src/data/MemberProvider.tsx', "<FirstRunOffers>{children}</FirstRunOffers>", "{children}", 'src/features/auth/__tests__/member-provider-wiring.test.tsx'),
 ('raw-load-error-shown', 'src/data/MemberProvider.tsx', "      if (active) setError(t('loadFailed'));\n    });", "      if (active) setError('raw');\n    });", 'src/features/auth/__tests__/member-provider-wiring.test.tsx'),
 ('edit-keeps-target-id', 'src/features/auth/FirstRunOffers.tsx', "ids.current = { id: Crypto.randomUUID(), operation: Crypto.randomUUID() };\n    setForm", "ids.current = { ...ids.current, operation: Crypto.randomUUID() };\n    setForm", 'src/features/auth/__tests__/first-run-offers.test.tsx'),
 ('push-before-navigator', 'src/features/auth/FirstRunOffers.tsx', "step === 'finished' && navigatorReady && route.current", "step === 'finished' && route.current", 'src/features/auth/__tests__/first-run-offers.test.tsx'),
 ('plan-route-wrong', 'src/features/auth/FirstRunOffers.tsx', "route.current = '/programme/new';", "route.current = '/programme/x';", 'src/features/auth/__tests__/first-run-offers.test.tsx'),
 ('done-label-template', 'src/features/auth/FirstRunOffers.tsx', "label={tf('authDoneTitle', { name })}", "label={t('authDoneTitle')}", 'src/features/auth/__tests__/first-run-offers.test.tsx'),
 ('recovery-has-no-exit', 'src/features/auth/NewPasswordScreen.tsx', "onPress={() => void requireBackend().auth.signOut()}", "onPress={() => undefined}", 'src/features/auth/__tests__/new-password.test.tsx'),
 ('flag-truthy-string', 'src/features/auth/targets-flow.ts', "process.env.EXPO_PUBLIC_TARGET_ESTIMATES === '1'", "Boolean(process.env.EXPO_PUBLIC_TARGET_ESTIMATES)", 'src/features/auth/__tests__/targets-flow.test.ts'),
]
only = sys.argv[1:]
out = []
for name, f, a, b, test in muts:
    if only and name not in only: continue
    path = M + f
    src = open(path).read()
    if a not in src:
        out.append((name, 'MUTATION TEXT NOT FOUND', '')); continue
    open(path, 'w').write(src.replace(a, b, 1))
    try:
        r = subprocess.run(['pnpm', '--filter', '@fitlog/mobile', 'exec', 'jest', test], cwd=ROOT, capture_output=True, text=True, timeout=300)
        text = r.stdout + r.stderr
        fails = re.findall(r'✕ (.*?)(?: \(\d+ ms\))?$', text, re.M)
        suite_fail = 'Test suite failed to run' in text
        tot = re.findall(r'Tests:.*', text)
        out.append((name, ('SUITE DID NOT RUN' if suite_fail else '') + ' | '.join(tot), '; '.join(fails[:3])))
    finally:
        open(path, 'w').write(src)
for n, t, f in out:
    print(f'{n}\t{t}\t{f}')
