// Minimal CSV readers for the two food sources. The USDA FoodData Central files are RFC 4180 (quoted, comma separated);
// the Open Food Facts export is one record per line, tab separated, with quotes carrying no meaning. An empty field stays
// an empty string here: turning it into a number is the extractors' job, and they turn it into null, never 0.

/** Parses RFC 4180 text with a header row into an array of objects. Throws on a row of the wrong width. */
export function parseCsv(text) {
  const records = [];
  let row = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const endField = () => {
    row.push(field);
    field = '';
  };
  const endRow = () => {
    endField();
    if (!(row.length === 1 && row[0] === '')) records.push(row);
    row = [];
  };
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 2;
        continue;
      }
      if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') endField();
    else if (c === '\n') endRow();
    else if (c === '\r') {
      if (text[i + 1] !== '\n') endRow();
    } else field += c;
    i += 1;
  }
  if (field !== '' || row.length > 0) endRow();
  const [header, ...body] = records;
  if (!header) return [];
  return body.map((values, index) => {
    if (values.length !== header.length)
      throw new Error(`row ${index + 2} has ${values.length} fields, header has ${header.length}`);
    return Object.fromEntries(header.map((name, at) => [name, values[at]]));
  });
}

/** One line of the Open Food Facts export. */
export const splitLine = (line) => line.split('\t');
