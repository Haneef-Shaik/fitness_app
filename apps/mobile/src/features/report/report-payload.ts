import { redact } from '@/lib/monitoring';
import type { ReportSubject } from './report-context';
import { reportComment, type ReportAnswers } from './report-details';

/** The receiver cuts at the same length (scripts/feedback/apps-script/Code.gs). */
const MAX_FAILURE = 1500;
const MAX_STACK_LINES = 8;

export interface ReportDevice {
  readonly platform: string;
  readonly osVersion: string;
  readonly window: string;
  readonly fontScale: number;
  readonly locale: string;
  readonly scheme: string;
  readonly appVersion: string;
  /** `<version code>-<commit>` of a Play testing build, or empty. */
  readonly build: string;
}

export interface ReportDraft extends ReportSubject {
  /** Made once per report and kept across retries, so a report that arrived twice is stored once. */
  readonly id: string;
  readonly screen: string;
  /** The screens open before it, as patterns, the latest last. */
  readonly trail: readonly string[];
  /** A JPEG in base64, or null when there is none or the member removed it. */
  readonly screenshot: string | null;
}

/**
 * The route's pattern, such as `/gym/[gymId]/member`: never the address itself, which can hold a record's id.
 * Layout groups like `(tabs)` are not part of what the member sees and are left out.
 */
export function screenPattern(segments: readonly string[]): string {
  return `/${segments.filter((part) => !/^\(.*\)$/.test(part)).join('/')}`;
}

/** A render failure in a few redacted lines: the message, then the components it happened in. */
export function describeFailure(error: unknown, componentStack?: string | null): string {
  const what = error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown failure';
  const where = (componentStack ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, MAX_STACK_LINES);
  return redact([what, ...where].join('\n'), MAX_FAILURE);
}

export function reportPayload(
  { trail, ...draft }: ReportDraft,
  answers: ReportAnswers,
  device: ReportDevice,
) {
  return {
    v: 1,
    ...draft,
    comment: reportComment(answers, trail),
    device,
  } as const;
}

export type ReportPayload = ReturnType<typeof reportPayload>;
