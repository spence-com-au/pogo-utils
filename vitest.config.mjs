import { relative, sep } from 'node:path';
import { defineConfig } from 'vitest/config';
import { BaseSequencer } from 'vitest/node';

/**
 * Seconds each of the slowest files took in a run of the whole suite, which is what `Balanced` shares the files out by.
 * The rest took 0.3s each on average, and count as that: a file missing here, or one that has slowed since, costs only
 * how evenly the shards end, not whether they run.
 */
const SECONDS = {
  'src/tools/inventory/phone-dex-entries.test.mts': 93,
  'src/tools/inventory/phone-dex-menu.test.mts': 74,
  'src/tools/inventory/phone-dex-walk.test.mts': 73,
  'src/tools/battle/run-switches.test.mts': 59,
  'src/tools/inventory/phone-dex-ends.test.mts': 55,
  'src/tools/battle/areas.test.mts': 49,
  'src/battle/demo-battle.test.ts': 48,
  'src/tools/inventory/pokedex.test.mts': 44,
  'src/tools/battle/run-baits.test.mts': 42,
  'src/tools/inventory/phone-dex-forms.test.mts': 38,
  'src/tools/battle/run-menus.test.mts': 37,
  'src/tools/battle/run-gbl.test.mts': 37,
  'src/tools/battle/run-minigame.test.mts': 30,
  'src/tools/battle/run-reads.test.mts': 28,
  'src/tools/battle/recognise.test.mts': 25,
  'src/tools/battle/run-stops.test.mts': 21,
  'src/tools/watch/cli.test.mts': 17,
  'src/tools/battle/run-shields.test.mts': 14,
  'src/tools/battle/cli.test.mts': 13,
  'src/tools/adb/lease.test.mts': 12,
  'src/tools/battle/run-faints.test.mts': 11,
  'src/tools/battle/node/stream.test.mts': 5,
  'src/tools/battle/selection.test.mts': 4,
  'src/tools/battle/menus.test.mts': 4,
  'src/pgsharp/cli.test.mts': 4,
};

/**
 * Shares the files out among `--shard`s by how long they take, where vitest's own sharding deals out equal numbers of
 * them: a few files take a minute or more and most a fraction of a second, so two of CI's three shards ran for four
 * minutes on as many files as the third ran in under two. The slowest file still to be dealt goes to whichever shard
 * has least so far, and a shard runs its slowest first, so none is started last behind the others.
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
