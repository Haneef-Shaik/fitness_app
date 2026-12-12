import { createHash } from 'node:crypto';
import { aliasesFor } from './aliases.mjs';
import { dedupeUsda } from './usda-extract.mjs';
import { dedupeByKey, reviewRecord } from './review.mjs';

// Turns the extracted candidates into the reviewed subset that is committed. Everything is a pure function of its input, so a
// rebuild from the same downloads gives the same files, and the evidence can state exactly what each step dropped.

/** The Open Food Facts subset is capped: the most complete, best-documented products, not every product in the dump. */
export const OFF_CAP = 500;
export const REVIEW_RULES_ID = 'g14-scripted-review-v1';

const add = (map, key) => ({ ...map, [key]: (map[key] ?? 0) + 1 });

/** USDA: dedupe across datasets, then the scripted review. Returns the accepted records and what was refused. */
export function assembleUsda(candidates) {
  const distinct = dedupeUsda(candidates);
  let refusedBy = {};
  const records = [];
  for (const record of distinct) {
    const verdict = reviewRecord(record);
    if (verdict.accepted) records.push(record);
    else for (const reason of verdict.reasons) refusedBy = add(refusedBy, reason);
  }
  records.sort((a, b) => Number(a.sourceRecordId) - Number(b.sourceRecordId));
  return {
    records,
    counts: {
      input: candidates.length,
      distinctByName: distinct.length,
      accepted: records.length,
      refusedBy,
    },
  };
}

const fullMacros = (n) => [n.kcal, n.protein, n.carbs, n.fat].every((value) => value !== null);
// Which products make the cap: those that name an Indian-cuisine food (a word in the alias term list: dal, atta, paneer, ghee,
// rice ...) first, then the most completely documented (a pack serving, fibre, a brand), then the most recently edited.
const relevance = (r) => {
  const a = aliasesFor(r.name);
  return a.hi.length > 0 ? 8 : 0;
};
const rank = (r) =>
  relevance(r) +
  (r.portions.length ? 4 : 0) +
  (r.nutrients.fibre !== null ? 2 : 0) +
  (r.brand ? 1 : 0);

/** Open Food Facts: scripted review, the full-macro rule, dedupe on name and brand, then the cap by completeness. */
export function assembleOff(candidates) {
  let refusedBy = {};
  let notFullMacros = 0;
  const passed = [];
  for (const record of candidates) {
    const verdict = reviewRecord(record);
    if (!verdict.accepted) {
      for (const reason of verdict.reasons) refusedBy = add(refusedBy, reason);
    } else if (!fullMacros(record.nutrients)) notFullMacros += 1;
    else passed.push(record);
  }
  const { kept, dropped } = dedupeByKey(
    [...passed].sort((a, b) => a.sourceRecordId.localeCompare(b.sourceRecordId)),
  );
  const ordered = [...kept].sort(
    (a, b) =>
      rank(b) - rank(a) ||
      String(b.lastModified).localeCompare(String(a.lastModified)) ||
      a.sourceRecordId.localeCompare(b.sourceRecordId),
  );
  const records = ordered
    .slice(0, OFF_CAP)
    .sort((a, b) => a.sourceRecordId.localeCompare(b.sourceRecordId));
  return {
    records,
    counts: {
      input: candidates.length,
      passedReview: passed.length,
      notFullMacros,
      duplicatesDropped: dropped,
      distinct: kept.length,
      beyondCap: Math.max(0, kept.length - OFF_CAP),
      accepted: records.length,
      refusedBy,
    },
  };
}

/** A reproducible sample of ids for the manual read: ids ordered by a salted hash, the first `count`. */
export function sampleIds(ids, count, salt) {
  const hashed = ids.map((id) => [createHash('sha256').update(`${salt}:${id}`).digest('hex'), id]);
  return hashed
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .slice(0, count)
    .map(([, id]) => id);
}

/** The aliases of every record, keyed `source:recordId`, in FitLog's own term list. Empty lists are left out. */
export function aliasTable(source, records) {
  const out = {};
  for (const record of records) {
    const aliases = aliasesFor(record.name);
    if (aliases.en.length + aliases.hinglish.length + aliases.hi.length > 0)
      out[`${source}:${record.sourceRecordId}`] = aliases;
  }
  return out;
}
