/**
 * Moves `data/test-seconds.json` by the vitest JSON reports named on the command line, which between them cover the
 * whole suite: the Test workflow's shards each write one, and its last job runs this over all of them on `master`.
 * `updateSeconds` says how far a run moves an entry.
 */

import { updateSeconds, type Seconds } from '../src/test-seconds.mts';
import { readFileSync, writeFileSync } from 'node:fs';
import { relative, sep } from 'node:path';

const FILE = 'data/test-seconds.json';

interface Report {
  testResults: { name: string; startTime: number; endTime: number }[];
}

const reports = process.argv.slice(2);

if (reports.length === 0) {
  throw new Error('Name the vitest JSON reports to read, one for each shard');
}

const measured: Seconds = Object.fromEntries(
  reports.flatMap((report) =>
    (JSON.parse(readFileSync(report, 'utf8')) as Report).testResults.map(({ name, startTime, endTime }) => [
      relative(process.cwd(), name).split(sep).join('/'),
      (endTime - startTime) / 1000,
    ]),
  ),
);

const stored: Seconds = JSON.parse(readFileSync(FILE, 'utf8'));
const updated = updateSeconds(stored, measured);

writeFileSync(FILE, `${JSON.stringify(updated, null, 2)}\n`);
console.log(`${FILE}: ${Object.keys(measured).length} files measured, ${Object.keys(updated).length} kept`);
