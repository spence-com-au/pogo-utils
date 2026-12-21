import { readFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { defineConfig } from 'vitest/config';
import { BaseSequencer } from 'vitest/node';

/**
 * Seconds each of the slowest files took in CI, which is what `Balanced` shares the files out by. The Test workflow
 * moves them after each run on `master`, as `src/test-seconds.mts` says. The rest take 0.3s each on average, and count
 * as that: a file missing there, or one that has slowed since, costs only how evenly the shards end, not whether they
 * run.
 */
const SECONDS = JSON.parse(readFileSync(new URL('data/test-seconds.json', import.meta.url), 'utf8'));

/**
 * Shares the files out among `--shard`s by how long they take, where vitest's own sharding deals out equal numbers of
 * them: a few files take a minute or more and most a fraction of a second, so equal counts leave some shards running
 * for minutes longer than others. The slowest file still to be dealt goes to whichever shard has least so far, and a
 * shard runs its slowest first, so none is started last behind the others.
 */
class Balanced extends BaseSequencer {
  async shard(files) {
    const { index, count } = this.ctx.config.shard;
    const shards = Array.from({ length: count }, () => ({ seconds: 0, files: [] }));

    // In the same order whatever order the files were found in, so that every shard deals them out alike.
    const dealt = [...files].sort((a, b) => {
      const [x, y] = [this.#path(a), this.#path(b)];

      return this.#seconds(b) - this.#seconds(a) || (x < y ? -1 : x > y ? 1 : 0);
    });

    for (const file of dealt) {
      const least = shards.reduce((most, shard) => (shard.seconds < most.seconds ? shard : most));

      least.files.push(file);
      least.seconds += this.#seconds(file);
    }

    return shards[index - 1].files;
  }

  async sort(files) {
    const sorted = await super.sort(files);

    // Unsharded, vitest's own order is left be: it puts first whatever was slowest the last time, where there was a
    // last time, as there is on a machine that has run the suite and never is on a CI runner, which shards.
    return this.ctx.config.shard ? sorted.sort((a, b) => this.#seconds(b) - this.#seconds(a)) : sorted;
  }

  #seconds(file) {
    return SECONDS[this.#path(file)] ?? 0.3;
  }

  #path(file) {
    return relative(this.ctx.config.root, file.moduleId).split(sep).join('/');
  }
}

export default defineConfig({
  test: {
    dir: 'src',
    testTimeout: 60_000,

    // Keeps Tesseract's answers for the run, the tests reading the same images over and over.
    globalSetup: ['src/core/node/test-reads.mts'],
    sequence: { sequencer: Balanced },
    coverage: {
      enabled: false,
      include: ['src/**/*.mts', 'src/**/*.ts', 'src/**/*.tsx'],
      exclude: ['src/**/*.d.ts'],
      reporter: ['text'],
    },
  },
});
