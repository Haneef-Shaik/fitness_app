import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { aliasTable, assembleOff, assembleUsda, REVIEW_RULES_ID, sampleIds } from './assemble.mjs';
import { buildOffRecord } from './off-records.mjs';
import { buildUsdaRecords, DATASETS, loadDataset, sha256File } from './usda-extract.mjs';

// Rebuilds content/foods/*.json from the real downloads. Maintainers run it; CI does not (it checks the committed output with
// scripts/food/check.mjs). The downloads stay outside the repository.
//   node scripts/food/build.mjs --usda-root <dir of unzipped datasets and zips> --off-jsonl <india.jsonl> --off-meta <meta.json>
//        [--out content/foods] [--evidence docs/evidence/G14.data] [--sample 60] [--exclusions content/foods/manual-exclusions.json]
// meta.json: { version, retrievedOn, lastModifiedHeader, etag, bytes, sha256, url, rowsInExport, rowsIndia }

const SAMPLE_SALT = 'g14-manual-sample-v1';

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, '')] = argv[i + 1];
  return out;
}

async function offCandidates(jsonlPath, version) {
  const refusals = {};
  const candidates = [];
  let rows = 0;
  for await (const line of createInterface({
    input: createReadStream(jsonlPath),
    crlfDelay: Infinity,
  })) {
    if (!line) continue;
    rows += 1;
    const built = buildOffRecord(JSON.parse(line), version);
    if (built.refusal) refusals[built.refusal] = (refusals[built.refusal] ?? 0) + 1;
    else candidates.push(built.record);
  }
  return { candidates, refusals, rows };
}

const write = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

export async function build(options) {
  const out = resolve(options.out ?? 'content/foods');
  const evidence = resolve(options.evidence ?? 'docs/evidence/G14.data');
  const sampleSize = Number(options.sample ?? 60);
  const meta = JSON.parse(readFileSync(options['off-meta'], 'utf8'));
  const excluded = existsSync(options.exclusions ?? 'content/foods/manual-exclusions.json')
    ? (JSON.parse(
        readFileSync(options.exclusions ?? 'content/foods/manual-exclusions.json', 'utf8'),
      ).excluded ?? [])
    : [];
  const dropped = new Set(excluded.map((entry) => `${entry.source}:${entry.sourceRecordId}`));

  // ---- USDA
  const datasetMeta = [];
  let usdaCandidates = [];
  const byDataset = {};
  for (const dataset of DATASETS) {
    const built = buildUsdaRecords(loadDataset(options['usda-root'], dataset));
    byDataset[dataset.dataType] = built.length;
    usdaCandidates = usdaCandidates.concat(built);
    datasetMeta.push({
      dataset: dataset.dataType,
      version: dataset.version,
      archive: dataset.zip,
      sha256: sha256File(join(options['usda-root'], dataset.zip)),
      url: `https://fdc.nal.usda.gov/fdc-datasets/${dataset.zip}`,
    });
  }
  const usda = assembleUsda(usdaCandidates);
  // ---- Open Food Facts
  const off = await offCandidates(options['off-jsonl'], meta.version);
  const offAssembled = assembleOff(off.candidates);

  const sampled = {
    'usda-fdc': new Set(
      sampleIds(
        usda.records.map((r) => r.sourceRecordId),
        sampleSize,
        `${SAMPLE_SALT}:usda`,
      ),
    ),
    'open-food-facts': new Set(
      sampleIds(
        offAssembled.records.map((r) => r.sourceRecordId),
        sampleSize,
        `${SAMPLE_SALT}:off`,
      ),
    ),
  };
  const finish = (source, records) =>
    records
      .filter((r) => !dropped.has(`${source}:${r.sourceRecordId}`))
      .map((r) => ({ ...r, reviewSampled: sampled[source].has(r.sourceRecordId) }));
  const usdaRecords = finish('usda-fdc', usda.records);
  const offRecords = finish('open-food-facts', offAssembled.records);

  mkdirSync(out, { recursive: true });
  mkdirSync(evidence, { recursive: true });
  write(join(out, 'usda-fdc.json'), {
    schema: 'fitlog.food-source.v1',
    source: 'usda-fdc',
    reviewRules: REVIEW_RULES_ID,
    datasets: datasetMeta,
    records: usdaRecords,
  });
  write(join(out, 'open-food-facts.json'), {
    schema: 'fitlog.food-source.v1',
    source: 'open-food-facts',
    reviewRules: REVIEW_RULES_ID,
    dump: {
      version: meta.version,
      retrievedOn: meta.retrievedOn,
      url: meta.url,
      bytes: meta.bytes,
      sha256: meta.sha256,
      etag: meta.etag,
      lastModifiedHeader: meta.lastModifiedHeader,
    },
    records: offRecords,
  });
  write(join(out, 'aliases.json'), {
    schema: 'fitlog.food-aliases.v1',
    licence: 'LicenseRef-FitLog-Original',
    note: 'FitLog-authored search aliases from scripts/food/alias-terms.mjs. Not source data; not reviewed by a qualified Hindi reader (G14.hi, OW-13).',
    aliases: {
      ...aliasTable('usda-fdc', usdaRecords),
      ...aliasTable('open-food-facts', offRecords),
    },
  });
  const summary = {
    generatedBy: 'scripts/food/build.mjs',
    reviewRules: REVIEW_RULES_ID,
    usda: {
      candidatesByDataset: byDataset,
      ...usda.counts,
      committed: usdaRecords.length,
      manuallyExcluded: usda.records.length - usdaRecords.length,
    },
    off: {
      rowsSoldInIndia: off.rows,
      refusedBeforeReview: off.refusals,
      ...offAssembled.counts,
      committed: offRecords.length,
      manuallyExcluded: offAssembled.records.length - offRecords.length,
    },
    sampled: {
      usda: [...sampled['usda-fdc']].filter((id) =>
        usdaRecords.some((r) => r.sourceRecordId === id),
      ).length,
      off: [...sampled['open-food-facts']].filter((id) =>
        offRecords.some((r) => r.sourceRecordId === id),
      ).length,
    },
  };
  write(join(evidence, 'review-summary.json'), summary);
  return summary;
}

if (import.meta.url === `file://${process.argv[1]}`)
  console.log(JSON.stringify(await build(args(process.argv.slice(2))), null, 2));
