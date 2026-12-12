import { TERMS } from './alias-terms.mjs';

const MAX_PER_LANGUAGE = 12;
const MAX_LENGTH = 100;
const COMPILED = TERMS.map(([pattern, en, hinglish, hi]) => ({
  regex: new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, 'iu'),
  en: en.split(','),
  hinglish: hinglish.split(','),
  hi: hi.split(','),
}));

const unique = (list, name) => {
  const seen = new Set([name.toLowerCase()]);
  const out = [];
  for (const alias of list) {
    const key = alias.toLowerCase();
    if (alias.length === 0 || alias.length > MAX_LENGTH || seen.has(key)) continue;
    seen.add(key);
    out.push(alias);
    if (out.length === MAX_PER_LANGUAGE) break;
  }
  return out;
};

/**
 * English, Hinglish and Hindi aliases for a food name, from the term list. English and Hinglish give each form on its own and
 * inside the name (so "Rice, white" also reads "chawal, white"); Hindi gives the Devanagari word alone. A name with no known
 * word gets none: no alias is invented.
 */
export function aliasesFor(name) {
  const en = [];
  const hinglish = [];
  const hi = [];
  for (const term of COMPILED) {
    const match = term.regex.exec(name);
    if (!match) continue;
    for (const form of term.en) en.push(form, name.replace(term.regex, form));
    for (const form of term.hinglish) hinglish.push(form, name.replace(term.regex, form));
    hi.push(...term.hi);
  }
  return { en: unique(en, name), hinglish: unique(hinglish, name), hi: unique(hi, name) };
}
