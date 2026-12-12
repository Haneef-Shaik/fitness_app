import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { splitLine } from './csv.mjs';

// Streams the Open Food Facts product export (tab separated, ~1.5 GB gzipped) and keeps the products sold in India as JSON
// lines, with only the columns the catalogue needs. Image, photo and contributor columns are never read into the output.
// Usage: node scripts/food/off-extract.mjs <en.openfoodfacts.org.products.csv.gz> <out.jsonl>
// The output is a working file; it is never committed (the reviewed subset is, through build.mjs).

export const OFF_COLUMNS = Object.freeze([
  'code',
  'url',
  'last_modified_t',
  'product_name',
  'quantity',
  'brands',
  'categories_tags',
  'countries_tags',
  'serving_size',
  'serving_quantity',
  'energy-kcal_100g',
  'proteins_100g',
  'carbohydrates_100g',
  'fat_100g',
  'fiber_100g',
]);

/** A product whose countries_tags lists en:india exactly (not en:indiana or another prefix match). */
export const isIndiaRow = (row) => (row.countries_tags ?? '').split(',').includes('en:india');

export function pickColumns(row) {
  const out = {};
  for (const name of OFF_COLUMNS) if (row[name] !== undefined) out[name] = row[name];
  return out;
}

/** Reads the export once: returns the sha256 of the file and the counts, and writes the India rows to outPath. */
export async function extractIndia(gzPath, outPath) {
  const hash = createHash('sha256');
  const source = createReadStream(gzPath);
  source.on('data', (chunk) => hash.update(chunk));
  const lines = createInterface({ input: source.pipe(createGunzip()), crlfDelay: Infinity });
  const out = createWriteStream(outPath);
  let header = null;
  let total = 0;
  let india = 0;
  for await (const line of lines) {
    if (header === null) {
      header = splitLine(line);
      const missing = OFF_COLUMNS.filter((name) => !header.includes(name));
      if (missing.length) throw new Error(`export lacks columns: ${missing.join(', ')}`);
      continue;
    }
    total += 1;
    const values = splitLine(line);
    if (values.length !== header.length) continue;
    const row = Object.fromEntries(header.map((name, at) => [name, values[at]]));
    if (!isIndiaRow(row)) continue;
    india += 1;
    out.write(`${JSON.stringify(pickColumns(row))}\n`);
  }
  await new Promise((resolve) => out.end(resolve));
  return { sha256: hash.digest('hex'), total, india };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [gz, out] = process.argv.slice(2);
  if (!gz || !out) throw new Error('usage: off-extract.mjs <products.csv.gz> <out.jsonl>');
  console.log(JSON.stringify(await extractIndia(gz, out)));
}
