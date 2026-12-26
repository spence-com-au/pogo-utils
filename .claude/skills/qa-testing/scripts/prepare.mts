#!/usr/bin/env node

/**
 * Fills the work folder for a round of testing, and proves that the harness still drives the site before anybody stands
 * on it.
 *
 * Usage, from the repository root:
 *
 *   node .claude/skills/qa-testing/scripts/prepare.mts SITE [EXPORT]
 *     Note SITE, the address the build is served at, for every script to open. Write the made-up exports to
 *     `.cache/qa/exports/`, and every issue and pull request there has been to `.cache/qa/issues.jsonl`. Then open
 *     EXPORT, or a made-up one, in each browser there is here, type a search, press a filter and compare what the page
 *     counts with what the site's own judge finds under Node. Prints a line for each step, and fails where a browser
 *     does not agree.
 *
 * `--help` or `-h` prints this.
 */

import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';

import { contentsOf } from '../../../../src/core/node/files.mts';
import { refuse, usageOf } from '../../../../src/core/node/usage.mts';
import { said } from '../../../../src/errors.ts';
import { REFUSED, SETS } from './exports.mts';
import { holdDemo, launch, openExport, pressFilter, results, search, SERVED, WORK, type Engine } from './harness.mts';
import { judged, world, type World } from './modules.mts';

const EXPORTS = join(WORK, 'exports');

const SEARCH = 'shiny & !shadow';
const FILTER = 'Tradeable';

function writeExports() {
  mkdirSync(EXPORTS, { recursive: true });

  for (const [name, make] of Object.entries({ ...SETS, ...REFUSED })) {
    writeFileSync(join(EXPORTS, `${name}.json`), make());
  }
}

/** What a tester searches for a duplicate by, as one line of JSON for each issue. */
const EACH = `.[] | {number, state, reason: .state_reason, title, body,
  kind: (if .pull_request then "pull request" else "issue" end)}`;

/**
 * Every issue and pull request, six pages at a time until one comes back empty, which takes a quarter of the time that
 * `gh api --paginate` does. Answers how many there are.
 */
async function fetchIssues() {
  const gh = promisify(execFile);
  const pages: string[] = [];

  const fetchPage = async (page: number) => {
    const path = `repos/{owner}/{repo}/issues?state=all&per_page=100&page=${page}`;
    const { stdout } = await gh('gh', ['api', path, '--jq', EACH], { maxBuffer: 2 ** 26 });

    return stdout;
  };

  while (pages.at(-1) !== '') {
    pages.push(...(await Promise.all([1, 2, 3, 4, 5, 6].map((next) => fetchPage(pages.length + next)))));
  }

  const issues = pages.join('');

  writeFileSync(join(WORK, 'issues.jsonl'), issues);

  return issues.split('\n').length - 1;
}

/** What one browser counts, once it is seen to be what the judge finds. */
async function check(engine: Engine, file: string, mine: World) {
  const session = await launch({ engine, route: 'search' });

  try {
    const { page, log } = session;

    const agrees = async (asked: string) => {
      const { matches } = await results(page);
      const found = judged(mine, asked).matches?.length;

      if (matches !== found) {
        throw new Error(`the page counts ${matches} for ${asked} where the judge finds ${found}`);
      }

      return `${asked}: ${found}`;
    };

    await openExport(page, file);
    await search(page, SEARCH);

    const counts = [await agrees(SEARCH)];

    await pressFilter(page, FILTER);
    counts.push(await agrees(`filter(${FILTER})`));
    await holdDemo(page);

    if (log.errors.length > 0 || log.console.length > 0) {
      throw new Error([...log.errors, ...log.console].join('\n'));
    }

    return `${session.browser.version()}, ${counts.join(', ')}`;
  } finally {
    await session.close();
  }
}

async function run() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { help: { type: 'boolean', short: 'h', default: false } },
  });

  if (values.help) {
    console.log(usageOf(import.meta.url));

    return;
  }

  const [site, mine] = positionals;

  if (site === undefined) {
    refuse(usageOf(import.meta.url), 'name the address the build is served at, as `pnpm serve` prints it');
  }

  writeExports();
  writeFileSync(SERVED, new URL(site).href);
  console.log(`made-up exports: ${EXPORTS}`);
  console.log(`issues: ${await fetchIssues()} in ${join(WORK, 'issues.jsonl')}`);

  const file = resolve(mine ?? join(EXPORTS, 'crowd-1k.json'));
  const read = world(contentsOf(file).toString());

  for (const engine of ['chromium', 'firefox', 'webkit'] as const) {
    try {
      console.log(`${engine}: ${await check(engine, file, read)}`);
    } catch (error) {
      const missing = engine !== 'chromium' && said(error).includes("Executable doesn't exist");

      console.log(`${engine}: ${missing ? 'none to run here' : `FAILED: ${said(error)}`}`);
      process.exitCode ||= missing ? 0 : 1;
    }
  }
}

try {
  await run();
} catch (error) {
  console.error(said(error));
  process.exitCode = 1;
}
