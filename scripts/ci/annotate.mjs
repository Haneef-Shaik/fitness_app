// PL-1: GitHub workflow-command annotations for the CI scripts. A public repository's job logs need a signed-in
// reader, but its check-run annotations do not, so a failure must also be told through annotations to be
// diagnosable from outside. Every annotation is one physical line: its text is redacted, then escaped as the
// Actions toolkit escapes it, so no problem text (a file name, a CLI's output, a diff) can end the line and
// start a workflow command of its own. Each line is capped, and a step prints at most MAX_ANNOTATIONS errors.
// The runner reads workflow commands from stdout and stderr alike, so text written to the log is passed through
// logSafe, which marks any line that would otherwise be read as a command (say, `::stop-commands::`, which
// would silence the annotations after it).

/** GitHub keeps at most 10 error annotations per step; the last one counts any that do not fit. */
export const MAX_ANNOTATIONS = 10;
/** The longest annotation line printed. Longer text is cut at a whole escape, and the cut is counted. */
export const MAX_ANNOTATION_CHARS = 4000;
/** Titles are short constants; a longer one is a mistake that would leave no room for the message. */
const MAX_TITLE_CHARS = 200;

const SECRETS = [
  // Up to the last @ of the token, so a password holding / or @ is covered too.
  [/(postgres(?:ql)?:\/\/)[^\s:@/]+:\S*@/g, '$1<redacted>@'],
  [/\b((?:PG)?PASSWORD=|password=)\S+/gi, '$1<redacted>'],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<redacted-jwt>'],
  [/\bsb_(?:secret|publishable)_[\w-]+/g, '<redacted-key>'],
  [/\bsbp_[\w-]+/g, '<redacted-key>'],
];
/** A log line the runner would read as a workflow command, after it trims leading whitespace. */
const COMMAND_LINE = /^(\s*)(::|##\[)/;

/** As @actions/core escapes a command's data. */
export const escapeData = (text) =>
  String(text).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
/** As @actions/core escapes a command property, such as the title. */
export const escapeProperty = (text) => escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C');

/** Connection passwords, JWTs and Supabase keys removed; local stack keys are throwaway, but never printed. */
export const redact = (text) =>
  SECRETS.reduce((current, [pattern, by]) => current.replace(pattern, by), String(text));

/** Text for the job log: redacted, and every line that would start a workflow command marked with `| `. */
export const logSafe = (text) =>
  redact(text)
    .split(/(\r\n|\r|\n)/)
    .map((part) => (COMMAND_LINE.test(part) ? `| ${part}` : part))
    .join('');

/** The last `count` non-blank lines of a command's output. */
export const tail = (text, count) =>
  count > 0
    ? String(text ?? '')
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .slice(-count)
        .join('\n')
    : '';

/** Escaped characters taken from one end of `chars` while they fit in `budget`, and how many were taken. */
function fit(chars, budget) {
  let body = '';
  let kept = 0;
  for (const char of chars) {
    const escaped = escapeData(char);
    if (body.length + escaped.length > budget) break;
    body += escaped;
    kept += 1;
  }
  return { body, kept };
}

/**
 * One annotation line no longer than MAX_ANNOTATION_CHARS, cut at a whole escape when it must be. A message
 * keeps its start (a diff's first statement); a CLI output keeps its end (the error it stopped on).
 */
function line(level, title, message, keep = 'start') {
  if (title.length > MAX_TITLE_CHARS) {
    throw new Error(
      `annotation title is ${title.length} characters; at most ${MAX_TITLE_CHARS} are allowed`,
    );
  }
  const prefix = `::${level} title=${escapeProperty(title)}::`;
  const chars = [...redact(message)];
  const whole = prefix + escapeData(chars.join(''));
  if (whole.length <= MAX_ANNOTATION_CHARS) return whole;
  const note = (left) =>
    keep === 'start'
      ? ` [cut: ${left} more characters; see the job log]`
      : `[cut: ${left} earlier characters; see the job log] `;
  const budget = MAX_ANNOTATION_CHARS - prefix.length - note(chars.length).length;
  if (keep === 'start') {
    const { body, kept } = fit(chars, budget);
    return prefix + body + note(chars.length - kept);
  }
  const { body, kept } = fit([...chars].reverse(), budget);
  const end = [...body.matchAll(/%(?:25|0D|0A)|[^]/gu)].map(([unit]) => unit).reverse().join('');
  return prefix + note(chars.length - kept) + end;
}

/**
 * The annotation lines for a failed step: one error per problem, at most MAX_ANNOTATIONS, then one warning
 * holding `context` (the end of a CLI's output) when it has text. No problems, no lines.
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
  if (context?.text) lines.push(line('warning', context.title, context.text, 'end'));
  return lines;
}

/** Prints the annotations on stdout, inside GitHub Actions only. */
export function annotate(io, env, details) {
  if (env?.GITHUB_ACTIONS !== 'true') return;
  for (const text of annotationLines(details)) io.stdout.write(`${text}\n`);
}
