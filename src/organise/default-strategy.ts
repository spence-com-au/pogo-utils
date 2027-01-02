/**
 * The Default strategy: the tags, favourites and nicknames that keep the reader's storage in order, worked out from an
 * export and the settings as the changes still to make by hand in the game.
 *
 * **The strategy owns the tags its settings name.** It asks for one to come off a Pokémon that no longer fits its rule,
 * and leaves every other tag alone. A tag of the reader's own is a reason to keep a Pokémon, as a `keep` tag is, and so
 * is a favourite of their own.
 *
 * **It settles.** Each choice of one Pokémon over another goes by what the changes do not touch, or else by which has
 * the tag already, so an export written once every change is made asks for no tag, favourite or nickname more.
 *
 * What a Pokémon is worth in trade and whether it is meta-relevant are the caller's to answer.
 */

import { byCodeUnit } from '../code-unit.js';
import { ENTRY_BY_DEX, type Flag } from '../pokedex/entries.js';
import { formOf } from '../pokedex/held.js';
import { FITS } from '../pokedex/owned.js';
import { wornTitles } from '../pokemon/costumes.js';
import { NEVER_TRADED } from '../pokemon/trades.js';
import { ivTotal } from '../search/atoms.js';
import { starsOf } from '../search/judge.js';
import { REMOTE_TRADE, type Row } from '../inventory/snapshot.mts';
import { MADE_FORMS } from './made-forms.js';
import { RULE_IDS, RULES, type FavouriteRuleId, type RuleId, type Settings } from './settings.js';

export interface Inputs {
  rows: readonly Row[];
  settings: Settings;
  isMeta: (row: Row) => boolean;

  /** The name of every tag in the account, one that no Pokémon has included. */
  tags: readonly string[];

  /** The time, in milliseconds since 1970. */
  now: number;

  /** What a Pokémon is worth in trade, or null where nothing says. */
  tradeValue: (row: Row) => keyof Settings['quantities'] | null;
}

/** A tag, and the Pokémon to put it on or take it off. */
export interface TagChange {
  tag: string;
  rows: readonly Row[];
}

export interface Plan {
  remove: readonly TagChange[];
  add: readonly TagChange[];
  favourite: readonly Row[];
  unfavourite: readonly Row[];

  /** The tags to make in the game before they can be put on a Pokémon. */
  create: readonly string[];

  /** The reserved Pokémon with no nickname, to be given the name of the trainer each is for. */
  name: readonly Row[];

  /** The spare hundos, for the reader to decide on. */
  sparePerfect: readonly Row[];

  /** The rare Pokémon that could be traded, but that nothing gives a trade value. */
  unvalued: readonly Row[];

  /** The Pokémon caught too lately for a Remote Trade that hold a place for one, and when each can have the tag. */
  tooNew: readonly { row: Row; from: number }[];

  /** What no rule keeps. It can hold the only one the reader has of a form, a Lucky or one with a legacy move. */
  transfer: readonly Row[];

  /**
   * What no rule keeps either, but `transfer` leaves out: the rare Pokémon that no Remote Trade takes or, with the
   * trade rule off, every rare one and every one worth trading.
   */
  leftAlone: readonly Row[];

  /** Whether the trade rule is on. */
  trades: boolean;

  /** The Pokémon of a species, form or costume that the game data does not know, which no rule is asked of. */
  unknown: readonly Row[];
}

/** The rules that ask only what a Pokémon is, and nothing of the others. */
const ASKS: Partial<Record<RuleId, (row: Row) => boolean>> = {
  perfect: FITS.perfect,
  maxLevel: ({ unboostedLevel }) => unboostedLevel >= 50,
  bestBuddy: ({ bestBuddy }) => bestBuddy,
  shadow: ({ shadow }) => shadow,
  purified: ({ purified }) => purified,
  dynamax: ({ max }) => max === 'dynamax',
  gigantamax: ({ max }) => max === 'gigantamax',
};

/** The fewest stars a meta-relevant Pokémon has for it to be worth having several of. */
const GOOD = 3;

/** How long after it is caught a Pokémon can be in a Remote Trade. */
const REMOTE_TRADE_AFTER = 30 * 24 * 60 * 60 * 1000;

const RARE: readonly Flag[] = ['legendary', 'mythical', 'ultraBeast'];

/**
 * Whether the game data does not know what a Pokémon is. Search sets one aside for an unknown move as well, which no
 * rule here asks about: doing the same would hand its places to the next best until the move is known.
 */
const isUnknown = ({ dex, unknownForm, costume }: Row) =>
  dex === null || unknownForm || costume === null || costume.length > 1;

const categoriesOf = ({ dex }: Row) => (dex === null ? undefined : ENTRY_BY_DEX.get(dex))?.categories ?? [];

const isCostumed = ({ costume }: Row) => costume?.length !== 0;
const hasBackground = ({ raw }: Row) => raw.locationCard !== 0;
const isPlain = (row: Row) => !isCostumed(row) && !hasBackground(row);

const isRare = (row: Row) =>
  row.shiny || !isPlain(row) || categoriesOf(row).some((category) => RARE.includes(category));

/**
 * Whether a Remote Trade could ever take a Pokémon, by the list in
 * [Niantic's announcement](https://pokemongo.com/en/news/pgo-remote-trade-2025) of those it does not. That has every
 * Mythical, where an ordinary trade takes Meltan and Melmetal. What passes, as defending a Gym or being the buddy does,
 * is left out.
 */
const isTradeable = (row: Row) =>
  !row.shadow &&
  row.tradedAt === null &&
  !categoriesOf(row).includes('mythical') &&
  !NEVER_TRADED.includes(row.species?.toLowerCase() ?? '') &&
  !MADE_FORMS[row.species ?? '']?.includes(row.form ?? '');

const keyOf = (...parts: readonly unknown[]) => parts.join('\n');

/**
 * The form a Pokémon is, as the Pokédex divides a species for the shiny hunt. Where the export does not settle which,
 * it goes by the export's own name for the form, so that it stands in for none of the others.
 */
function formKey(row: Row): string {
  const entry = row.dex === null ? undefined : ENTRY_BY_DEX.get(row.dex);

  return (entry && formOf(entry, row)) ?? `${row.number}?${row.raw.formName}`;
}

const costumeKey = (row: Row) => keyOf(formKey(row), ...wornTitles(row));
const backgroundKey = (row: Row) => keyOf(formKey(row), row.raw.locationCard);

/**
 * What the best perfect Pokémon is the best of: a form, with its Shadow, Dynamax and Gigantamax ones each apart, as
 * powering up an ordinary one makes it none of those. A costume or a background has a rule of its own to keep one by.
 */
const perfectKey = (row: Row) => keyOf(formKey(row), row.shadow, row.max);

/** What a trader tells a Pokémon by, so that one can be traded in place of another. */
const tradeVariantKey = (row: Row) => keyOf(costumeKey(row), row.raw.locationCard, row.shiny, row.max);

function groupsOf(rows: readonly Row[], key: (row: Row) => string): Row[][] {
  const groups = new Map<string, Row[]>();

  for (const row of rows) {
    const group = groups.get(key(row));

    if (group === undefined) {
      groups.set(key(row), [row]);
    } else {
      group.push(row);
    }
  }

  return [...groups.values()];
}

/**
 * `rows` with the highest first by each of `figures` in turn, a yes above a no, then the oldest catch first. The id
 * settles two caught at once.
 */
const ranked = (rows: readonly Row[], figures: readonly ((row: Row) => number | boolean)[]) =>
  rows.toSorted(
    (one, two) =>
      figures.reduce((order, figure) => order || Number(figure(two)) - Number(figure(one)), 0) ||
      one.caught - two.caught ||
      byCodeUnit(one.id, two.id),
  );

/** The best of each group that `key` puts `rows` in, `chosen` settling two alike, as by which was the best already. */
const bestOf = (
  rows: readonly Row[],
  key: (row: Row) => string,
  chosen: (row: Row) => number | boolean,
  before: readonly ((row: Row) => boolean)[] = [],
) =>
  groupsOf(rows, key).flatMap((group) =>
    ranked(group, [...before, ({ shiny }) => shiny, ivTotal, ({ unboostedLevel }) => unboostedLevel, chosen]).slice(
      0,
      1,
    ),
  );

export function defaultStrategy({ rows, tags, settings, now, tradeValue, isMeta }: Inputs): Plan {
  // The game reads a tag's name in any case, as `taggedAs` in `judge.ts` does, so names that differ in nothing else are
  // one tag. It goes by the name it has in the account, where it is in there.
  const spelt = new Map(
    [...RULE_IDS.map((rule) => settings.tags[rule].trim()), ...tags, REMOTE_TRADE].map((tag) => [
      tag.toLowerCase(),
      tag,
    ]),
  );
  const named = (tag: string) => spelt.get(tag.toLowerCase()) ?? tag;

  const tagOf = (rule: RuleId) => named(settings.tags[rule].trim());
  const isTagged = (row: Row, tag: string) => row.tags.some((one) => named(one) === tag);
  const has = (rule: RuleId) => (row: Row) => isTagged(row, tagOf(rule));

  // Whether the tag says a rule chose a Pokémon before. One that two rules share does not say which of them did.
  const isChosen = (rule: RuleId) => (row: Row) =>
    has(rule)(row) && !RULE_IDS.some((other) => other !== rule && tagOf(other) === tagOf(rule));

  const makesFavourite = (rule: RuleId) => settings.favourites[rule as FavouriteRuleId] ?? false;

  const reserved = rows.filter(has('reserved'));
  const others = rows.filter((row) => !has('reserved')(row));
  const known = others.filter((row) => !isUnknown(row));

  const fits = new Map(known.map((row) => [row, new Set<RuleId>()]));
  const fitsAny = (row: Row, test: (rule: RuleId) => boolean) => [...(fits.get(row) ?? [])].some(test);

  // A rule is off with a blank tag, and with the reserved one, which only the reader puts on.
  const isOn = (rule: RuleId) => !['', tagOf('reserved')].includes(tagOf(rule));

  const fit = (rule: RuleId, fitting: readonly Row[]) => {
    if (isOn(rule)) {
      fitting.forEach((row) => fits.get(row)?.add(rule));
    }
  };

  for (const [rule, asks] of Object.entries(ASKS) as [RuleId, (row: Row) => boolean][]) {
    fit(rule, known.filter(asks));
  }

  fit('livingShiny', bestOf(known.filter(FITS.shiny), formKey, isChosen('livingShiny'), [isPlain]));
  fit('livingCostume', bestOf(known.filter(isCostumed), costumeKey, isChosen('livingCostume')));
  fit('livingBackground', bestOf(known.filter(hasBackground), backgroundKey, isChosen('livingBackground')));

  // Whether a Pokémon loses the tag of a rule that makes favourites. A favourite with none of those tags is the
  // reader's own, and stays.
  const losesTag = (row: Row) =>
    RULE_IDS.some(
      (rule) => makesFavourite(rule) && has(rule)(row) && !fitsAny(row, (other) => tagOf(other) === tagOf(rule)),
    );

  // Whether a perfect Pokémon is a favourite by a rule that does not ask for the best of its form.
  const isFavouriteAnyway = (row: Row) =>
    fitsAny(row, (rule) => makesFavourite(rule) && (rule !== 'perfect' || isMeta(row)));

  // Of two perfect ones alike, the best is one the reader made a favourite, then one a rule does. Going by the star
  // alone, the next export could choose another, as the changes put it on the second and can take it off a third.
  const standing = (row: Row) => (isFavouriteAnyway(row) ? 1 : row.favourite && !losesTag(row) ? 2 : 0);

  const perfect = known.filter(FITS.perfect);
  const bestPerfect = new Set(bestOf(perfect, perfectKey, standing));
  const sparePerfect = new Set(perfect.filter((row) => !bestPerfect.has(row) && !isMeta(row)));

  const favourited = (row: Row) =>
    fitsAny(row, (rule) => makesFavourite(rule) && !(rule === 'perfect' && sparePerfect.has(row)));

  // With no other rule to keep it a favourite.
  const unfavourited = (row: Row) => row.favourite && !favourited(row) && losesTag(row);

  // Not one that fits a rule which makes favourites, as nothing says whether that rule or the reader made it one. The
  // rule's tag keeps it instead, but for a spare hundo, which would otherwise stay one the reader is never asked about.
  const isOwnFavourite = (row: Row) => row.favourite && !losesTag(row) && !fitsAny(row, makesFavourite);

  const owned = [...new Set(RULE_IDS.filter((rule) => rule !== 'reserved').map(tagOf))].filter((tag) => tag !== '');
  const isTheirs = (tag: string) => !owned.includes(named(tag));
  const isKept = (row: Row, but?: RuleId) =>
    row.tags.some(isTheirs) ||
    isOwnFavourite(row) ||
    fitsAny(row, (rule) => rule !== but && RULES[rule].kind === 'keep');

  const trades = isOn('trade');
  const loose = known.filter((row) => !isKept(row) && !(starsOf(row) >= GOOD && isMeta(row)));
  const values = new Map(loose.map((row) => [row, tradeValue(row)]));
  const tooNew: { row: Row; from: number }[] = [];

  const readyFrom = ({ caught }: Row) => caught + REMOTE_TRADE_AFTER;
  const isReady = (row: Row) => isChosen('trade')(row) || readyFrom(row) <= now;

  const offered = loose.filter((row) => trades && values.get(row) !== null && isTradeable(row));

  // What a Pokémon is worth can go by more than its trade variant, so copies of one can be worth more or less than each
  // other, and each value has a quantity of its own.
  for (const copies of groupsOf(offered, (row) => keyOf(tradeVariantKey(row), values.get(row)))) {
    const value = copies[0] && values.get(copies[0]);
    const kept = ranked(copies, [isChosen('trade')]).slice(0, value ? settings.quantities[value] : 0);

    fit('trade', kept.filter(isReady));
    tooNew.push(...kept.filter((row) => !isReady(row)).map((row) => ({ row, from: readyFrom(row) })));
  }

  const waiting = new Set(tooNew.map(({ row }) => row));
  const left = loose.filter((row) => !fits.get(row)?.has('trade') && !waiting.has(row));
  const isUntold = (row: Row) => isRare(row) && (!isTradeable(row) || values.get(row) === null);

  // With the trade rule off, nothing says how many to keep of what is worth trading, so all of them are.
  const isSpare = (row: Row) => (trades ? !isUntold(row) : !isRare(row) && values.get(row) === null);

  const wants = (row: Row, tag: string) => fitsAny(row, (rule) => tagOf(rule) === tag);
  const changes = (changed: (row: Row, tag: string) => boolean) =>
    owned
      .map((tag) => ({ tag, rows: known.filter((row) => changed(row, tag)) }))
      .filter((change) => change.rows.length > 0);

  const add = changes((row, tag) => wants(row, tag) && !isTagged(row, tag));

  return {
    trades,
    create: add.map(({ tag }) => tag).filter((tag) => tag !== REMOTE_TRADE && !tags.includes(tag)),
    remove: changes((row, tag) => !wants(row, tag) && isTagged(row, tag)),
    add,
    favourite: known.filter((row) => !row.favourite && favourited(row)),
    unfavourite: known.filter(unfavourited),
    name: reserved.filter(({ nickname }) => nickname === null),
    sparePerfect: known.filter(
      (row) => fits.get(row)?.has('perfect') && sparePerfect.has(row) && !isKept(row, 'perfect'),
    ),
    unvalued: trades ? left.filter((row) => isUntold(row) && isTradeable(row)) : [],
    tooNew,
    transfer: left.filter(isSpare),
    leftAlone: left.filter((row) => !isSpare(row) && !(trades && isTradeable(row))),
    unknown: others.filter(isUnknown),
  };
}
