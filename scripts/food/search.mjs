// A JavaScript mirror of public.search_catalogue_v1 (supabase/migrations/20261217090000_g14_food_sources.sql), so the search
// fixtures can run without a database. The replay check (scripts/backend/verify-catalogue.mjs) runs the same fixtures against
// the SQL function and compares both, so the two cannot drift apart unnoticed.

/** Items are { name, brand, aliases }. Every word of the query must appear in the name, brand or an alias. */
export function searchCatalogue(items, query, limit = 30) {
  // Only space, tab, CR and LF count as blanks, as in the SQL (a no-break space is part of a word in both).
  const q = String(query ?? '')
    .replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '')
    .toLowerCase();
  if (q === '') return [];
  const words = q.split(/[ \t\r\n]+/).filter(Boolean);
  const rankOf = (item) => {
    const texts = [item.name, ...item.aliases].map((text) => text.toLowerCase());
    // the whole text or its first comma part (its headword: "rice" in "Rice, white, cooked") is the query
    if (texts.some((text) => text === q || text.split(',')[0].replace(/^ +| +$/g, '') === q))
      return 0;
    if (texts.some((text) => text.startsWith(q))) return 1;
    return 2;
  };
  return items
    .filter((item) => {
      const haystack = [item.name, item.brand ?? '', ...item.aliases].map((text) =>
        text.toLowerCase(),
      );
      return words.every((word) => haystack.some((text) => text.includes(word)));
    })
    .map((item) => ({ item, rank: rankOf(item) }))
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(Boolean(a.item.brand)) - Number(Boolean(b.item.brand)) ||
        [...a.item.name].length - [...b.item.name].length ||
        (a.item.name.toLowerCase() < b.item.name.toLowerCase()
          ? -1
          : a.item.name.toLowerCase() > b.item.name.toLowerCase()
            ? 1
            : 0) ||
        (a.item.id < b.item.id ? -1 : 1),
    )
    .slice(0, limit)
    .map(({ item }) => item);
}
