import subprocess,sys
J='scripts/ci/journeys-workflow.mjs'; G='scripts/ci/workflow-guard.mjs'
M=[
 ("journeys job id: only journeys allowed",J,"keyProblems(`${JOURNEYS_PATH} jobs`, named, [JOURNEYS_JOB])","keyProblems(`${JOURNEYS_PATH} jobs`, named, [JOURNEYS_JOB, 'check'])"),
 ("job display name refused",J,"const JOB_KEYS = ['runs-on', 'timeout-minutes', 'env', 'steps'];","const JOB_KEYS = ['name', 'runs-on', 'timeout-minutes', 'env', 'steps'];"),
 ("push trigger refused",J,"['schedule', 'workflow_dispatch']);","['schedule', 'workflow_dispatch', 'push']);"),
 ("workflow_dispatch required",J,"const problems = keyProblems(where, events, ['schedule', 'workflow_dispatch']);","const problems = keyProblems(where, events, ['schedule']);"),
 ("one cron only",J,"lines.length !== 1 ||","false ||"),
 ("read-only permissions",J,"const PERMISSIONS = ['  contents: read'];","const PERMISSIONS = ['  contents: write'];"),
 ("concurrency group",J,"'  group: journeys-${{ github.ref }}'","'  group: ${{ github.ref }}'"),
 ("runner is ubuntu-latest",J,"value('runs-on') !== 'ubuntu-latest'","false"),
 ("timeout cap",J,"Number(minutes) > JOURNEYS_MAX_MINUTES","false"),
 ("full-SHA pin",J,"if (!PINNED.test(step.uses)) {","if (false) {"),
 ("reviewed action list",J,"} else if (!JOURNEYS_ACTIONS.includes(step.uses)) {","} else if (false) {"),
 ("shell must be bash",J,"step.shell !== 'bash'","false"),
 ("expression in run",J,"script.some((line) => line.includes('${{'))","false"),
 ("secrets forbidden",J,"[/\\bsecrets\\b/,","[/\\bsecrets_never\\b/,"),
 ("GITHUB_ENV forbidden",J,"[/\\bGITHUB_ENV\\b/,","[/\\bGITHUB_ENV_never\\b/,"),
 ("|| true forbidden",J,"[/\\|\\|\\s*(?:true|:)|\\bset\\s+\\+e\\b/,","[/\\|\\|\\s*(?:truee)/,"),
 ("pull_request_target forbidden",J,"/pull_request_target|workflow_run/","/pull_request_targett/"),
 ("self-hosted forbidden",J,"[/self-hosted/,","[/self-hostedd/,"),
 ("continue-on-error forbidden",J,"[/continue-on-error/,","[/continue-on-errorr/,"),
 ("top-level keys",J,"const TOP_KEYS = ['name', 'on', 'permissions', 'concurrency', 'jobs'];","const TOP_KEYS = ['name', 'on', 'permissions', 'concurrency', 'jobs', 'env'];"),
 ("step key list",J,"const STEP_KEYS = ['name', 'id', 'uses', 'with', 'run', 'shell', 'if'];","const STEP_KEYS = ['name', 'id', 'uses', 'with', 'run', 'shell', 'if', 'needs'];"),
 ("cron pinned to the nightly value",J,"export const JOURNEYS_CRON = '30 20 * * *';","export const JOURNEYS_CRON = '[0-9*/ ]+';"),
 ("characterProblems run on journeys.yml",J,"...characterProblems(JOURNEYS_PATH, text),",""),
 ("with expression exemption widened",J,"&& !artifactName",""),
 ("timeout edge >=",J,"Number(minutes) > JOURNEYS_MAX_MINUTES","Number(minutes) >= JOURNEYS_MAX_MINUTES"),
 ("timeout edge <0",J,"Number(minutes) < 1","Number(minutes) < 0"),
 ("github.token alternative",J,"github\\.token|",""),
 ("workflow_run alternative",J,"|workflow_run",""),
 ("set +e alternative",J,"|\\bset\\s+\\+e\\b",""),
 ("|| : alternative",J,"(?:true|:)","(?:true)"),
 ("empty steps rule",J,"if (steps.length === 0)","if (false)"),
 ("checkout persist-credentials",J,"step.with?.['persist-credentials'] !== 'false' &&","false &&"),
 ("job env expression",J,"bodyLines(env).some((line) => line.includes('${{'))","false"),
 ("github.token forbidden",J,"/github\\.token|\\bGITHUB_TOKEN\\b/,","/github_token_never/,"),
 ("required workflows keep out of journeys- group",G,"    ...journeysGroupProblems(read),\n",""),
 ("absent file is fine, present file judged: whole-folder call",G,"      ...journeysWorkflowProblems(read(JOURNEYS_PATH)),\n",""),
 ("inventory admits journeys.yml only as a file",G,"if (reviewed.includes(name) || optional.includes(name)) {","if (reviewed.includes(name)) {"),
 ("inventory: other yml still refused",G,"const optional = [JOURNEYS_PATH.slice(WORKFLOW_DIR.length + 1)];","const optional = [JOURNEYS_PATH.slice(WORKFLOW_DIR.length + 1), 'shadow.yml'];"),
]
out=[]
for name,f,a,b in M:
    s=open(f).read()
    if a not in s: out.append(f"{name}: TARGET MISSING"); continue
    open(f,'w').write(s.replace(a,b,1))
    r=subprocess.run("node --test scripts/ci/*.test.mjs 2>&1 | grep -E '^not ok' | sed 's/^not ok [0-9]* - //' | cut -c1-110",shell=True,capture_output=True,text=True)
    open(f,'w').write(s)
    fails=[l for l in r.stdout.splitlines() if l.strip()]
    out.append(f"{name}: {'KILLED by '+fails[0] if fails else 'SURVIVED'}")
print("\n".join(out))
