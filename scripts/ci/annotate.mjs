// PL-1: GitHub workflow-command annotations for the CI scripts. A public repository's job logs need a signed-in
// reader, but its check-run annotations do not, so a failure must also be told through annotations to be
// diagnosable from outside. Every annotation is one physical line: its text is redacted, then escaped as the
// Actions toolkit escapes it, so no problem text (a file name, a CLI's output, a diff) can end the line and
// start a workflow command of its own. Each line is capped, and a step prints at most MAX_ANNOTATIONS errors.

/** GitHub keeps at most 10 error annotations per step; the last one counts any that do not fit. */
export const MAX_ANNOTATIONS = 10;
/** The longest annotation line printed. Longer text is cut at a whole escape, and the cut is counted. */
export const MAX_ANNOTATION_CHARS = 4000;

const SECRETS = [
  [/(postgres(?:ql)?:\/\/)[^\s:@/]+:[^\s@/]*@/g, '$1<redacted>@'],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<redacted-jwt>'],
  [/\bsb_(?:secret|publishable)_[\w-]+/g, '<redacted-key>'],
];

/** As @actions/core escapes a command's data. */
export const escapeData = (text) =>
  String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
/** As @actions/core escapes a command property, such as the title. */
export const escapeProperty = (text) => escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C');

/** Connection passwords, JWTs and Supabase keys removed; local stack keys are throwaway, but never printed. */
export const redact = (text) =>
  SECRETS.reduce((current, [pattern, by]) => current.replace(pattern, by), String(text));

/** The last `count` non-blank lines of a command's output. */
export const tail = (text, count) =>
  String(text ?? '')
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .slice(-count)
    .join('\n');

/** One annotation line no longer than MAX_ANNOTATION_CHARS, cut at a whole escape when it must be. */
function line(level, title, message) {
  const prefix = `::${level} title=${escapeProperty(title)}::`;
  const raw = redact(message);
  const whole = prefix + escapeData(raw);
  if (whole.length <= MAX_ANNOTATION_CHARS) return whole;
  const cutNote = (left) => ` [cut: ${left} more characters; see the job log]`;
  const budget = MAX_ANNOTATION_CHARS - prefix.length - cutNote(raw.length).length;
  let body = '';
  let kept = 0;
  for (const char of raw) {
    const escaped = escapeData(char);
    if (body.length + escaped.length > budget) break;
    body += escaped;
    kept += char.length;
  }
  return prefix + body + cutNote(raw.length - kept);
}

/**
 * The annotation lines for a failed step: one error per problem, at most MAX_ANNOTATIONS, then one warning
 * holding `context` (say, the end of a CLI's output) when it has text. No problems, no lines.
 */
export function annotationLines({ title, problems, context }) {
  if (!problems.length) return [];
  const shown =
    problems.length <= MAX_ANNOTATIONS
      ? problems
      : [
          ...problems.slice(0, MAX_ANNOTATIONS - 1),
          `and ${problems.length - MAX_ANNOTATIONS + 1} more problems; see the job log`,
        ];
  const lines = shown.map((problem) => line('error', title, problem));
  if (context?.text) lines.push(line('warning', context.title, context.text));
  return lines;
}

/** Prints the annotations on stdout, where the runner reads workflow commands, inside GitHub Actions only. */
export function annotate(io, env, details) {
  if (env?.GITHUB_ACTIONS !== 'true') return;
  for (const text of annotationLines(details)) io.stdout.write(`${text}\n`);
}
