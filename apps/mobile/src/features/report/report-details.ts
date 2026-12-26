import { reportEn } from '@/lib/i18n/report-copy';

/** The receiver cuts at the same length (scripts/feedback/apps-script/Code.gs). */
export const MAX_COMMENT = 2000;
/** With both fields full, the answers and the trail below still fit in MAX_COMMENT. */
export const MAX_WORDS = 1200;
export const MAX_EXPECTED = 400;
const MAX_TRAIL_TEXT = 250;
const MAX_TRAIL = 5;

export const KINDS = ['broken', 'wrong', 'looks', 'slow', 'confusing'] as const;
export type ReportKind = (typeof KINDS)[number];
export const FREQUENCIES = ['always', 'sometimes', 'once'] as const;
export type ReportFrequency = (typeof FREQUENCIES)[number];

/** What the tester fills in. Only the words are needed. */
export interface ReportAnswers {
  readonly words: string;
  readonly expected: string;
  readonly kind: ReportKind | null;
  readonly often: ReportFrequency | null;
}

export const NO_ANSWERS: ReportAnswers = { words: '', expected: '', kind: null, often: null };

/** The words of each choice, for the tester in the app's language and for the developer in English. */
export const KIND_COPY = {
  broken: 'reportKindBroken',
  wrong: 'reportKindWrong',
  looks: 'reportKindLooks',
  slow: 'reportKindSlow',
  confusing: 'reportKindConfusing',
} as const satisfies Record<ReportKind, keyof typeof reportEn>;
export const FREQUENCY_COPY = {
  always: 'reportOftenAlways',
  sometimes: 'reportOftenSometimes',
  once: 'reportOftenOnce',
} as const satisfies Record<ReportFrequency, keyof typeof reportEn>;

/** The screens the tester opened, the open one last: it and up to MAX_TRAIL before it. */
export function nextTrail(trail: readonly string[], screen: string): readonly string[] {
  return trail.at(-1) === screen ? trail : [...trail, screen].slice(-(MAX_TRAIL + 1));
}

/** The latest screens say the most, so a trail that is too long loses its oldest ones, each as a whole. */
function trailText(trail: readonly string[]): string {
  const text = trail.join(' > ');
  return text.length <= MAX_TRAIL_TEXT ? text : trailText(trail.slice(1));
}

/**
 * The tester's words, then each answer on a labelled line of its own. They share the one text the receiver already keeps, so
 * a script that has not been deployed again loses nothing. Words that are too long give way before an answer does.
 */
export function reportComment(answers: ReportAnswers, trail: readonly string[]): string {
  const line = (label: string, value: string | null) => (value ? `\n${label}: ${value}` : '');
  const details = [
    line('Expected', answers.expected.trim().replace(/\s+/g, ' ').slice(0, MAX_EXPECTED)),
    line('Kind', answers.kind && reportEn[KIND_COPY[answers.kind]]),
    line('How often', answers.often && reportEn[FREQUENCY_COPY[answers.often]]),
    line('Screens before', trailText(trail)),
  ].join('');
  const tail = details && `\n${details}`;
  return answers.words.trim().slice(0, MAX_COMMENT - tail.length) + tail;
}
