/**
 * What the detail dialog works out of one of the reader's Pokémon, where the rest of it is what the export holds: its
 * CP and what it costs at the levels worth powering it up to, and how its IVs rank in each league. The sums are
 * `build.mts`'s and the wording is here.
 */

import { buildUnder, costBetween, rankIn, SPREADS, type Cost } from '../core/build.mts';
import { MAX_LEVEL, MAX_POWERED, type GameData } from '../core/game-master.mts';
import { LOCALE } from '../locale.js';
import type { Row } from '../tools/inventory/snapshot.mts';
import type { Fact, Section } from './detail.js';
import { formIn, formsByKey } from './judge.js';
import { levelText } from './results.js';

/** The CP cap of each league its IVs are ranked in. */
const LEAGUES = [
  ['Great League', 1500],
  ['Ultra League', 2500],
  ['Master League', Infinity],
] as const;

/** Where Candy XL starts, and the highest a power-up reaches. */
const LEVELS = [40, MAX_POWERED];

const number = (value: number) => value.toLocaleString(LOCALE);

/** `270,000 Stardust, 304 Candy`, leaving out what it takes none of, and no line at all for a cost of nothing. */
function costLines({ stardust, candy, candyXl }: Cost): string[] {
  const parts = [
    stardust > 0 && `${number(stardust)} Stardust`,
    candy > 0 && `${number(candy)} Candy`,
    candyXl > 0 && `${number(candyXl)} Candy XL`,
  ].filter((part) => part !== false);

  return parts.length === 0 ? [] : [parts.join(', ')];
}

/**
 * The section for `row`, or null where the game master lacks its form, whose stats every figure goes by.
 *
 * Its level is the one without a best buddy's boost, which is what it is powered up from and what stays with it once
 * another Pokémon is the buddy.
 */
export function workedOut(row: Row, data: GameData): Section | null {
  const form = row.unknownForm ? null : formIn(formsByKey(data), row);

  if (form === null) {
    return null;
  }

  const { iv, unboostedLevel: from } = row;
  const lines = (label: string, ...said: string[]): Fact => ({ kind: 'lines', label, lines: said });

  /** The CP it has at `level`, which is no cap at all. */
  const cpAt = (level: number) => `CP ${buildUnder(data, form, iv, Infinity, level)?.cp}`;

  return {
    title: 'Worked out',
    note: 'From its form, IVs and level, not read from the game.',
    facts: [
      // The last level is there for a Pokémon that has reached it too, whose CP is as high as power-ups take it.
      ...LEVELS.filter((level) => level > from || level === MAX_POWERED).map((level) =>
        lines(`Level ${level}`, cpAt(level), ...costLines(costBetween(data, { ...row, dex: form.dex }, from, level))),
      ),

      ...(row.bestBuddy ? [lines(`Level ${MAX_LEVEL}`, cpAt(MAX_LEVEL), 'While it is your buddy')] : []),

      ...LEAGUES.flatMap(([league, cap]) => {
        const ranked = rankIn(data, form, iv, cap);

        return ranked === null
          ? []
          : [
              lines(
                league,
                `Rank ${number(ranked.rank)} of ${number(SPREADS)}`,
                `Level ${levelText(ranked.build.level)}, CP ${ranked.build.cp}`,
                ...(from > ranked.build.level ? ['Its CP is already too high'] : []),
              ),
            ];
      }),
    ],
  };
}
