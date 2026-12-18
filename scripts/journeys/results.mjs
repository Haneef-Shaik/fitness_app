import { join } from 'node:path';

// Where a run's results go and how they are judged. A run folder is <root>/<UTC date>/<UTC time>Z-<device label>/, so
// results are kept by date locally and in CI. A journey passes only when every one of its Maestro flows exited 0, its
// server check found no problem, and nothing threw; the suite passes only when every requested journey passed.

const LABEL = /^[A-Za-z0-9._-]{1,80}$/;

export function runDirectory(root, at, label) {
  if (!LABEL.test(label) || label.includes('..')) throw new Error(`Bad device label ${label}`);
  const iso = at.toISOString();
  return join(root, iso.slice(0, 10), `${iso.slice(11, 19).replaceAll(':', '')}Z-${label}`);
}

const passed = (journey) =>
  !journey.error &&
  journey.flows.length > 0 &&
  journey.flows.every((flow) => flow.status === 0) &&
  journey.problems.length === 0;

export function summarize(journeys) {
  return {
    journeys: journeys.map((journey) => ({ ...journey, passed: passed(journey) })),
    passed: journeys.filter(passed).map((journey) => journey.id),
    failed: journeys.filter((journey) => !passed(journey)).map((journey) => journey.id),
  };
}

export function exitCode(summary, requested) {
  if (!requested.length) return 1;
  const ran = new Set(summary.journeys.map((journey) => journey.id));
  return requested.every((id) => ran.has(id)) && summary.failed.length === 0 ? 0 : 1;
}

const escape = (text) =>
  String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

function failureText(journey) {
  return [
    ...(journey.error ? [`error: ${journey.error}`] : []),
    ...journey.flows.filter((f) => f.status !== 0).map((f) => `flow ${f.flow} exited ${f.status}`),
    ...(journey.flows.length ? [] : ['no flow ran']),
    ...journey.problems.map((p) => `server: ${p}`),
  ].join('\n');
}

export function junitXml(summary) {
  const cases = summary.journeys.map((journey) => {
    const open = `  <testcase name="${escape(journey.title)}" classname="journeys" time="${(journey.ms / 1000).toFixed(1)}"`;
    return journey.passed
      ? `${open} />`
      : `${open}>\n    <failure message="${escape(journey.id)} failed">${escape(failureText(journey))}</failure>\n  </testcase>`;
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuite name="FitLog journeys" tests="${summary.journeys.length}" failures="${summary.failed.length}">`,
    ...cases,
    '</testsuite>',
    '',
  ].join('\n');
}
