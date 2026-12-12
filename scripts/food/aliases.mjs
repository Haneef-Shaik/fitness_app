import { TERMS } from './alias-terms.mjs';

const MAX_PER_LANGUAGE = 12;
const MAX_LENGTH = 100;
const LETTER_EDGE = (pattern) => `(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`;
const COMPILED = TERMS.map(([pattern, en, hinglish, hi]) => ({
  regex: new RegExp(LETTER_EDGE(pattern), 'iu'),
  // a comma segment that is nothing but this word, or a chain of its spellings ("chappatti or roti")
  whole: new RegExp(`^(?:${pattern})(?:\\s+(?:or|and|&)\\s+(?:${pattern}))*$`, 'iu'),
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
 * The names a food answers to when one of its words is spelled another way. For every known word in the name and every other
 * spelling of it: the name with that word swapped in ("Rice, white" also reads "chawal, white"), and, when the word is a whole
 * comma part of the name that is not the first ("Cheese, paneer", "Bread, chappatti or roti"), also that word put first
 * ("पनीर, Cheese"), so a search for the word finds the food as a headword. A name with no known word gets none.
 */
export function aliasesFor(name) {
  const out = { en: [], hinglish: [], hi: [] };
  const parts = name.split(',').map((part) => part.trim());
  for (const term of COMPILED) {
    const at = parts.findIndex((part) => term.whole.test(part));
    const swapped = (form) => {
      if (at >= 0) return parts.map((part, index) => (index === at ? form : part)).join(', ');
      return name.replace(term.regex, form);
    };
    const fronted = (form) =>
      at > 0 ? [form, ...parts.filter((_, index) => index !== at)].join(', ') : null;
    if (at < 0 && !term.regex.test(name)) continue;
    for (const language of ['en', 'hinglish', 'hi'])
      for (const form of term[language])
        out[language].push(swapped(form), ...(fronted(form) ? [fronted(form)] : []));
  }
  return {
    en: unique(out.en, name),
    hinglish: unique(out.hinglish, name),
    hi: unique(out.hi, name),
  };
}
