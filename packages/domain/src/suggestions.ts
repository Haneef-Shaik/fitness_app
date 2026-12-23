// PRD 24 (nutrition depth) and FD10: a personalised suggestion needs explicit inputs, an explanation, the member's
// approval and a qualified review that is on record. This file is that record. It is deliberately empty: nobody has
// reviewed anything (DEC-14 is open, OD18-D6), so no personalised suggestion is allowed, whatever a build flag says.
// A record is added only for a real review by a named, qualified person, with the document it can be checked against.

export type SuggestionKind = 'target_estimate';

export interface QualifiedReview {
  readonly suggestion: SuggestionKind;
  /** The version of the rule that was reviewed; a changed rule needs a new review. */
  readonly ruleVersion: string;
  readonly reviewer: string;
  readonly qualification: string;
  /** YYYY-MM-DD. */
  readonly reviewedOn: string;
  /** Where the written review is kept. */
  readonly reference: string;
}

/** The estimate behind the daily targets (PRD 9.3): formula, activity factors, goal adjustments and macro split. */
export const TARGET_ESTIMATE_RULE = 'target-estimate-2026-12-23';

export const QUALIFIED_REVIEWS: readonly QualifiedReview[] = Object.freeze([]);

const isPastDate = (value: string, today: string) => {
  const at = Date.parse(`${value}T00:00:00Z`);
  // The round trip refuses a date that only looks like one (2027-02-30).
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value && value <= today;
};

/** Whether a complete review of exactly this rule is on record. */
export function hasQualifiedReview(
  suggestion: SuggestionKind,
  ruleVersion: string,
  reviews: readonly QualifiedReview[] = QUALIFIED_REVIEWS,
  today: string = new Date().toISOString().slice(0, 10),
): boolean {
  return reviews.some(
    (r) =>
      r.suggestion === suggestion &&
      r.ruleVersion === ruleVersion &&
      [r.reviewer, r.qualification, r.reference].every((field) => field.trim() !== '') &&
      isPastDate(r.reviewedOn, today),
  );
}
