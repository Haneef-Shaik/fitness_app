import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { searchCatalogue } from '../food/search.mjs';
import { foodId, readContent } from '../food/seed-sql.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { activeMember, code, runPlanSuite } from './plans-harness.mjs';

// G14.data (PRD 9.1): the licensed Indian food catalogue on a stack that holds the seed (scripts/backend/replay-g14.mjs loads it).
// One suite over the real API: every committed record is in its own source table with the same values, a nutrient the source did
// not state is still null, every record carries its provenance, the PRD search fixtures pass through the real SQL search and give
// the same answer as the JavaScript mirror, members read and cannot write, and anonymous and not-yet-active callers read nothing.

const fixtures = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../content/foods/search-fixtures.json', import.meta.url)),
    'utf8',
  ),
);
const PAGE = 500;

async function allRows(h, table, columns) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const out = await h.call(
      `/rest/v1/${table}?select=${columns}&order=id&limit=${PAGE}&offset=${offset}`,
      { admin: true },
    );
    assert.equal(out.ok, true, `reading ${table}: HTTP ${out.status}`);
    rows.push(...out.data);
    if (out.data.length < PAGE) return rows;
  }
}

const matches = (item, expected) =>
  expected.namePattern
    ? new RegExp(expected.namePattern, 'i').test(item.name)
    : item.source === expected.source && item.sourceRecordId === expected.sourceRecordId;

export async function suite({ h, check, ids }) {
  const content = readContent();
  const a = await activeMember(h, 'catalogue-a', ids);
  const inactive = await h.confirmedAccount('catalogue-inactive');
  const inactiveToken = await h.token(inactive);
  const search = (args, token = a.token) => h.rpc('search_catalogue_v1', args, token);
  const first = async (query, limit = 10) =>
    (await search({ p_query: query, p_limit: limit })).data;

  await check(
    'every committed USDA record is in food_source_usda with the same values, and its provenance',
    async () => {
      const rows = new Map((await allRows(h, 'food_source_usda', '*')).map((row) => [row.id, row]));
      assert.equal(rows.size, content.usda.records.length);
      const datasets = new Map(content.usda.datasets.map((d) => [d.dataset, d]));
      for (const record of content.usda.records) {
        const row = rows.get(foodId('usda-fdc', record.sourceRecordId));
        assert.ok(row, `missing ${record.sourceRecordId}`);
        assert.deepEqual(
          [row.name, row.nutrients, row.portions, row.dataset],
          [record.name, record.nutrients, record.portions, record.dataset],
          record.sourceRecordId,
        );
        assert.deepEqual(
          [row.source, row.licence, row.source_version, row.source_checksum, row.retrieved_on],
          [
            'usda-fdc',
            'CC0-1.0',
            record.sourceVersion,
            datasets.get(record.dataset).sha256,
            content.usda.retrievedOn,
          ],
        );
        assert.match(row.source_url, /^https:\/\/fdc\.nal\.usda\.gov\//);
      }
    },
  );

  await check(
    'every committed Open Food Facts record is in food_source_off with the same values, and its provenance',
    async () => {
      const rows = new Map((await allRows(h, 'food_source_off', '*')).map((row) => [row.id, row]));
      assert.equal(rows.size, content.off.records.length);
      for (const record of content.off.records) {
        const row = rows.get(foodId('open-food-facts', record.sourceRecordId));
        assert.ok(row, `missing ${record.sourceRecordId}`);
        assert.deepEqual(
          [row.name, row.brand, row.nutrients, row.portions],
          [record.name, record.brand, record.nutrients, record.portions],
          record.sourceRecordId,
        );
        assert.deepEqual(
          [row.source, row.licence, row.contents_licence, row.source_version, row.source_checksum],
          [
            'open-food-facts',
            'ODbL-1.0',
            'DbCL-1.0',
            record.sourceVersion,
            content.off.dump.sha256,
          ],
        );
        assert.equal(
          row.source_url,
          `https://world.openfoodfacts.org/product/${record.sourceRecordId}`,
        );
      }
    },
  );

  await check(
    'a nutrient the source did not state is still null in the database; a stated zero is still zero',
    async () => {
      const rows = await allRows(h, 'food_source_usda', 'fdc_id,nutrients');
      const dbNull = rows.filter((row) => row.nutrients.fibre === null).length;
      const dbZero = rows.filter((row) => row.nutrients.fibre === 0).length;
      const fileNull = content.usda.records.filter((r) => r.nutrients.fibre === null).length;
      const fileZero = content.usda.records.filter((r) => r.nutrients.fibre === 0).length;
      assert.ok(
        fileNull > 0 && fileZero > 0,
        'the data holds both an unknown and a stated-zero fibre',
      );
      assert.deepEqual([dbNull, dbZero], [fileNull, fileZero]);
      const unknown = content.usda.records.find((r) => r.nutrients.fibre === null);
      const found = (await first(unknown.name, 5)).find(
        (item) => item.sourceRecordId === unknown.sourceRecordId,
      );
      assert.equal(found.nutrients.fibre, null, 'the search result keeps the unknown');
    },
  );

  await check(
    'the PRD search fixtures pass through the real search: dal, roti, chawal, paneer and biryani in English, Hindi and Hinglish',
    async () => {
      const items = ['usda-fdc', 'open-food-facts'].flatMap((source) => {
        const file = source === 'usda-fdc' ? content.usda : content.off;
        return file.records.map((record) => {
          const forms = content.aliases.aliases[`${source}:${record.sourceRecordId}`] ?? {
            en: [],
            hinglish: [],
            hi: [],
          };
          return {
            source,
            sourceRecordId: record.sourceRecordId,
            id: foodId(source, record.sourceRecordId),
            name: record.name,
            brand: record.brand ?? '',
            aliases: [...forms.en, ...forms.hinglish, ...forms.hi],
          };
        });
      });
      let cells = 0;
      for (const fixture of fixtures.fixtures)
        for (const language of ['en', 'hi', 'hinglish'])
          for (const query of fixture.queries[language]) {
            const top = await first(query, fixtures.topN);
            assert.ok(
              top.some((item) => fixture.expect.some((expected) => matches(item, expected))),
              `${fixture.food} "${query}" (${language}): ${top.map((i) => i.name).join(' | ')}`,
            );
            const mirror = searchCatalogue(items, query, fixtures.topN).map((item) => item.id);
            assert.deepEqual(
              top.map((item) => item.id),
              mirror,
              `SQL and JavaScript search disagree for "${query}"`,
            );
            cells += 1;
          }
      assert.ok(cells >= 30, `ran ${cells} fixture queries`);
    },
  );

  await check(
    'a result carries what the credit line needs: source, licence, version and the record link',
    async () => {
      const top = await first('Moong Dal', 20);
      const offItem = top.find((item) => item.source === 'open-food-facts');
      assert.ok(offItem, 'an Open Food Facts product is found');
      assert.deepEqual(
        [offItem.licence, offItem.sourceUrl.startsWith('https://world.openfoodfacts.org/product/')],
        ['ODbL-1.0', true],
      );
      assert.equal(top.find((item) => item.source === 'usda-fdc').licence, 'CC0-1.0');
      for (const item of top)
        assert.deepEqual(Object.keys(item.nutrients).sort(), [
          'carbs',
          'fat',
          'fibre',
          'kcal',
          'protein',
        ]);
    },
  );

  await check(
    'search is case-insensitive, finds a brand, treats a wildcard as literal, and a blank query finds nothing',
    async () => {
      const lower = (await first('paneer')).map((i) => i.id);
      assert.deepEqual(
        (await first('PANEER')).map((i) => i.id),
        lower,
      );
      assert.ok(
        (await first('britannia', 50)).some((item) =>
          item.brand.toLowerCase().includes('britannia'),
        ),
      );
      const percent = (await search({ p_query: '%', p_limit: 100 })).data;
      assert.ok(
        percent.length > 0 && percent.length < 100,
        'a lone % is a literal character, not a match-everything wildcard',
      );
      for (const item of percent)
        assert.ok(
          `${item.name} ${item.brand} ${item.aliases.join(' ')}`.includes('%'),
          `${item.name} has no literal %`,
        );
      assert.deepEqual((await search({ p_query: '_' })).data, []);
      assert.deepEqual((await search({ p_query: '   ' })).data, []);
      assert.deepEqual((await search({ p_query: null })).data, []);
      assert.deepEqual((await search({ p_query: 'zzzzqqqq' })).data, []);
    },
  );

  await check(
    'search arguments are checked: a limit of 0 or 101 and a query of 101 characters are refused',
    async () => {
      for (const args of [
        { p_query: 'dal', p_limit: 0 },
        { p_query: 'dal', p_limit: 101 },
        { p_query: 'x'.repeat(101) },
      ]) {
        const out = await search(args);
        assert.equal(out.ok, false);
        assert.equal(code(out), '22023');
      }
      assert.equal((await search({ p_query: 'dal', p_limit: 100 })).ok, true);
      assert.equal((await first('dal', 3)).length, 3);
    },
  );

  await check('a signed-in member reads the catalogue tables and writes none of them', async () => {
    for (const table of ['food_source_usda', 'food_source_off', 'food_catalogue_aliases']) {
      const read = await h.call(`/rest/v1/${table}?select=*&limit=1`, { token: a.token });
      assert.equal(read.ok && read.data.length === 1, true, `${table} is readable`);
      for (const [method, path, body] of [
        ['POST', `/rest/v1/${table}`, {}],
        ['PATCH', `/rest/v1/${table}?licence=neq.x`, { licence: 'x' }],
        ['DELETE', `/rest/v1/${table}?licence=neq.x`, undefined],
      ]) {
        const out = await h.call(path, { method, token: a.token, body });
        assert.equal(out.ok, false, `${method} ${table}`);
        assert.equal(code(out), '42501', `${method} ${table}: ${JSON.stringify(out.data)}`);
      }
    }
    assert.equal(
      (await allRows(h, 'food_source_usda', 'id')).length,
      content.usda.records.length,
      'nothing was deleted',
    );
  });

  await check(
    'an anonymous caller and a member who has not finished activation read nothing',
    async () => {
      for (const table of ['food_source_usda', 'food_source_off', 'food_catalogue_aliases']) {
        const anon = await h.call(`/rest/v1/${table}?select=*&limit=1`, {});
        assert.equal(anon.ok, false, `anonymous read of ${table}`);
        assert.equal(code(anon), '42501');
        const early = await h.call(`/rest/v1/${table}?select=*&limit=1`, { token: inactiveToken });
        assert.deepEqual(
          early.ok ? early.data : null,
          [],
          `a not-yet-active member reads ${table}`,
        );
      }
      const anonSearch = await h.rpc('search_catalogue_v1', { p_query: 'dal' });
      assert.equal(anonSearch.ok, false);
      assert.equal(code(anonSearch), '42501');
      assert.deepEqual((await search({ p_query: 'dal' }, inactiveToken)).data, []);
    },
  );

  await check(
    'the two sources stay in two tables: the USDA table holds no Open Food Facts barcode and the other way round',
    async () => {
      const usdaRow = await h.call('/rest/v1/food_source_usda?select=barcode&limit=1', {
        admin: true,
      });
      assert.equal(usdaRow.ok, false, 'food_source_usda has no barcode column');
      const offRow = await h.call('/rest/v1/food_source_off?select=fdc_id&limit=1', {
        admin: true,
      });
      assert.equal(offRow.ok, false, 'food_source_off has no fdc_id column');
    },
  );
}

export const main = (options) => runPlanSuite('catalogue', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
