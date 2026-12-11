import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { invokedDirectly } from '../../backend/local-stack.mjs';

// QA-11 CI: prints a Markdown summary of every journey run under a results root (<date>/<time>Z-<device>/summary.json)
// for $GITHUB_STEP_SUMMARY, so a run page shows the dated results without downloading the artifact.

export function findSummaries(root) {
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true })
    .map(String)
    .filter((path) => path.endsWith('summary.json'))
    .sort()
    .map((path) => ({
      // A run folder given directly has no relative path, so it is named by its own folder.
      path: (relative(root, join(root, path, '..')) || basename(resolve(root)))
        .split('\\')
        .join('/'),
      summary: JSON.parse(readFileSync(join(root, path), 'utf8')),
    }));
}

const cell = (text) => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');

export function markdown(found) {
  if (!found.length)
    return '## Journeys\n\nNo journey results were written: the run failed before any journey.\n';
  const parts = ['## Journeys'];
  for (const { path, summary } of found) {
    const build = summary.build
      ? `${summary.build.variant} build ${String(summary.build.commit).slice(0, 7)} (${summary.build.applicationId})`
      : 'no build';
    const net = summary.network;
    parts.push(
      `\n### ${cell(path)}: ${summary.exitCode === 0 ? 'PASS' : '**FAIL**'}\n`,
      `${cell(summary.device.kind)} ${cell(summary.device.model)}, Android ${cell(summary.device.android)}; ${cell(build)}; network ${cell(net.name)} (${net.downKbps}/${net.upKbps} kbps, ${net.rttMs} ms RTT)\n`,
      '| Journey | Result | Seconds | Title |',
      '|---|---|---|---|',
      ...summary.journeys.map(
        (j) =>
          `| ${cell(j.id)} | ${j.passed ? 'pass' : '**FAIL**'} | ${Math.round(j.ms / 1000)} | ${cell(j.title)} |`,
      ),
    );
  }
  return `${parts.join('\n')}\n`;
}

if (invokedDirectly(import.meta.url)) {
  const root = process.argv[2];
  if (!root) {
    process.stderr.write('usage: node scripts/journeys/ci/step-summary.mjs <results root>\n');
    process.exitCode = 2;
  } else process.stdout.write(markdown(findSummaries(root)));
}
