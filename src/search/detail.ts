/**
 * What the Search page's detail dialog says about one of the reader's Pokémon: everything the export holds that its
 * card has no room for, in the sections the dialog draws, where its arrows step to and which Pokémon it stays on. Kept
 * out of the page so the wording and the stepping are tested without a DOM.
 *
 * All but one section is what the export holds. A figure worked out from the game master — a CP at another level, a
 * league rank — is a different promise, that the working is right, so those are `worked-out.ts`'s, in a section that
 * says so. The country it was caught in is worked out too, by `country.mts` from the export's S2 cell, so beside a
 * border it can be the one across it.
 *
 * A row or a section with nothing to say is left out rather than drawn empty: a Pokémon with no tags shows no Tags
 * row, and one with no moves recorded shows no Moves section.
 */

import type { GameData, IVs } from '../core/game-master.mts';
import type { Origin, Row, Slot, Team } from '../inventory/snapshot.mts';
import { LOCALE } from '../locale.js';
import { wornTitles } from '../pokemon/costumes.js';
import { formWords } from '../pokemon/forms.js';
import { toHash } from '../router.js';
import { eventTitle } from './events.js';
import { labelOf } from './groups.js';
import { maxMovesOf } from './judge.js';
import { levelText, shownName, withForm, type Figure } from './results.js';
import { isLegacyMove } from './terms.js';
import { workedOut } from './worked-out.js';

/** One move as the card and the dialog list it, marked where `isLegacyMove` says it can no longer be learned. */
export interface Move {
  name: string;
  legacy: boolean;
}

/**
 * One row of a section. Most are a line of text; the few the dialog draws its own way say so by their kind, which
 * keeps the drawing in the page and the deciding here.
 */
export type Fact =
  | { kind: 'text'; label: string; text: string }
  | { kind: 'ivs'; label: string; ivs: IVs }
  | { kind: 'moves'; label: string; moves: Move[] }
  | { kind: 'pills'; label: string; pills: string[] }
  | { kind: 'lines'; label: string; lines: string[] };

export interface Section {
  title: string;

  /** What the reader has to know of all its rows, drawn under the title. */
  note?: string;

  facts: Fact[];
}

/**
 * The status marks a card carries, each with the words a screen reader is given for its corner icon. Lucky is not among
 * them: it stays as the sprite's gold ring, so it is not drawn in the overlays beside it.
 */
export function badgesOf(row: Row): { kind: string; label: string }[] {
  return [
    row.shiny && { kind: 'shiny', label: 'Shiny' },
    row.shadow && { kind: 'shadow', label: 'Shadow' },
    row.purified && { kind: 'purified', label: 'Purified' },
    row.max === 'dynamax' && { kind: 'dynamax', label: 'Dynamax' },
    row.max === 'gigantamax' && { kind: 'gigantamax', label: 'Gigantamax' },
    row.background !== 'none' && {
      kind: 'background',
      label: row.backgroundName === null ? 'Background' : `Background: ${row.backgroundName}`,
    },
  ].filter((badge) => badge !== false);
}

/** Two decimal places, as the game shows a weight and a height. */
const measured = (value: number, unit: string) => `${value.toFixed(2)} ${unit}`;

/** The size badge as the game prints it, and the middle band, which draws none, in words. */
const SIZES: Record<NonNullable<Row['size']>, string> = {
  XXS: 'XXS',
  XS: 'XS',
  average: 'Average',
  XL: 'XL',
  XXL: 'XXL',
};

/** The gender in words. `none` is a Pokémon the export leaves unset, which says nothing worth a row. */
const GENDERS: Record<NonNullable<Row['gender']>, string | null> = {
  male: 'Male',
  female: 'Female',
  genderunknown: 'Genderless',
  none: null,
};

/**
 * How it was caught, in the game's words where it has them. A Pokémon the game recorded no origin for, and one caught
 * a way newer than `ORIGINS`, show no row.
 */
const ORIGIN_NAMES: Record<Origin, string> = {
  wild: 'Wild',
  egg: 'Egg',
  raid: 'Raid',
  quest: 'Research',
  vsseeker: 'GO Battle League',
  invasion: 'Team GO Rocket',
  photobomb: 'Photobomb',
  tutorial: 'Tutorial',
  postcard: 'Postcard',
  station: 'Power Spot',
  incense: 'Incense',
  disk: 'Lure Module',
  breadbattle: 'Max Battle',
  stampcollection: 'Stamp Rally',
};

const originOf = (row: Row): string | null =>
  row.origin === null || row.origin === 'none' ? null : ORIGIN_NAMES[row.origin];

/**
 * How a date is written: the site's way and in the reader's time zone on the page, which leaves both out, and pinned in
 * the tests, which would otherwise read a different day on a machine a few hours either side of UTC.
 */
export interface Dating {
  locale?: string;
  timeZone?: string;
}

/** A day, as when it was caught or traded, in English as the words beside it are. */
export const dayOf = (at: number, { locale = LOCALE, timeZone }: Dating = {}) =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone }).format(at);

const text = (label: string, value: string | null): Fact[] =>
  value === null || value === '' ? [] : [{ kind: 'text', label, text: value }];

/** A row that is there only when its flag is set, since a row saying No for each would bury the ones that say Yes. */
const flag = (label: string, set: boolean, value = 'Yes'): Fact[] =>
  set ? [{ kind: 'text', label, text: value }] : [];

/**
 * The costume in full where the export settled on one, and every costume it might be where it named an enum the game
 * master gives several names. The card shows only a settled one; this is the place to say which it could be.
 */
function costumeOf(row: Row): string | null {
  const titles = wornTitles(row);

  return titles.length > 1 ? `One of: ${titles.join(', ')}` : (titles[0] ?? null);
}

/**
 * Which background it shows, `MLB Chicago White Sox 2025`, or its kind where the game data has no name for the card, as
 * its results group names it. Nothing for no background.
 */
const backgroundOf = (row: Row): string | null =>
  row.background === 'none' ? null : (labelOf(row, ['background'])[0]?.text ?? null);

/**
 * The fast and the charged moves `row` holds, for its card and the dialog alike. An empty slot is left out, but one
 * whose move the game data does not know yet says so, since without it the Pokémon would look as if it lacked the move.
 */
export function movesOf({ dex, form, slots: [fast, ...charged] }: Row): { fast: Move[]; charged: Move[] } {
  const listed = (slots: readonly Slot[]): Move[] =>
    slots
      .filter((slot) => slot !== null)
      .map((slot) =>
        typeof slot === 'number'
          ? { name: 'Unknown move', legacy: false }
          : { name: slot, legacy: isLegacyMove(dex, form, slot) },
      );

  return { fast: listed([fast]), charged: listed(charged) };
}

/** Those moves in words, the fast ones first, each legacy one marked as in `Grass Knot (legacy)`. */
export function moveWords(row: Row): string[] {
  const { fast, charged } = movesOf(row);

  return [...fast, ...charged].map(({ name, legacy }) => (legacy ? `${name} (legacy)` : name));
}

const moves = (label: string, held: Move[]): Fact[] =>
  held.length === 0 ? [] : [{ kind: 'moves', label, moves: held }];

/**
 * Its Max moves with the level of each, as `maxmove{N}`, `maxguard{N}` and `maxspirit{N}` find it by. One still locked
 * is left out.
 */
function maxMoveWords(row: Row): string | null {
  const levels = maxMovesOf(row);

  if (levels === 'none') {
    return null;
  }

  return Object.entries({ Attack: levels.attack, Guard: levels.guard, Spirit: levels.spirit })
    .filter(([, level]) => level > 0)
    .map(([name, level]) => `${name} ${level}`)
    .join(', ');
}

/** The ball it was caught in. The export gives a hatched Pokémon a Poké Ball too, which nobody threw. */
const ballOf = ({ ball, hatched }: Row): string | null => (hatched || ball === 'none' ? null : ball);

/** The number a Primal Reversion has in `megaEvolved`, as the `tempEvolution` of its form in the game master. */
const PRIMAL = 4;

/**
 * Whether it has Mega Evolved, and to what level where the export gives one: it gives none for a species with a Mega X
 * and Y, as `megaLevel` says. A Groudon or Kyogre takes Primal Reversion instead, whose level the game calls its
 * [Primal Level](https://pokemongo.com/en/news/primal-reversion-2023).
 */
function megaOf({ megaEvolved, megaLevel }: Row): Fact[] {
  const [label, level] = megaEvolved.includes(PRIMAL)
    ? ['Primal Reversion', 'Primal Level']
    : ['Mega Evolved', 'Mega Level'];

  return flag(label, megaEvolved.length > 0, megaLevel === null ? 'Yes' : `${level} ${megaLevel}`);
}

/** A battle team by its league and the name it was given: `Great League · Bulky`. */
const teamTitle = ({ league, name }: Team) => (league === null ? name : `${league} · ${name}`);

/** How far it has walked as the buddy, with the Candy that earned where it earned any. */
const walkedOf = ({ walkedKm, buddyCandy }: Row) =>
  `${walkedKm.toLocaleString(LOCALE)} km${buddyCandy > 0 ? `, ${buddyCandy.toLocaleString(LOCALE)} Candy` : ''}`;

/** How many Trainer Battles it has been in, and how many of them were won. */
const battlesOf = ({ battles: { total, won } }: Row) =>
  `${total.toLocaleString(LOCALE)}, won ${won.toLocaleString(LOCALE)}`;

/** When it was traded and who it came from, or the day alone where the export does not name them. */
function tradeOf({ tradedAt, tradedFrom }: Row, dating: Dating): string | null {
  if (tradedAt === null) {
    return null;
  }

  const day = dayOf(tradedAt, dating);

  return tradedFrom === null ? day : `${day}, from ${tradedFrom}`;
}

/**
 * The dialog's sections for `row`, in the order it draws them, each holding at least one row. What is worked out needs
 * the game `data`, and is left out without it.
 */
export function sectionsOf(row: Row, data: GameData | null, dating: Dating = {}): Section[] {
  const { fast, charged } = movesOf(row);
  const worked = data && workedOut(row, data);

  const sections: Section[] = [
    {
      title: 'Identity',
      facts: [
        ...text('Nickname', row.nickname),
        ...text('Species', withForm(row.species ?? 'Unknown', row.form)),
        ...text('Gender', row.gender === null ? null : GENDERS[row.gender]),
        ...text('Types', row.types.join(' / ')),
        ...text('Costume', costumeOf(row)),
        ...text('Background', backgroundOf(row)),
      ],
    },
    {
      title: 'Stats',
      facts: [
        { kind: 'ivs', label: 'IVs', ivs: row.iv },
        ...text('Level', levelText(row.level)),
        ...text('HP', String(row.hp)),
        ...text('Weight', measured(row.weight, 'kg')),
        ...text('Height', measured(row.height, 'm')),
        ...text('Size', row.size === null ? null : SIZES[row.size]),
      ],
    },
    ...(worked ? [worked] : []),
    {
      title: 'Moves',
      facts: [...moves('Fast', fast), ...moves('Charged', charged), ...text('Max moves', maxMoveWords(row))],
    },
    {
      title: 'History',
      facts: [
        ...text('Caught', dayOf(row.caught, dating)),

        // The export has where a hatched Pokémon's Egg was picked up, and not where it hatched.
        ...text(row.hatched ? 'Egg from' : 'Caught in', row.country),

        ...text('Origin', originOf(row)),
        ...text('Ball', ballOf(row)),
        ...text(row.events.length > 1 ? 'Events' : 'Event', row.events.map(eventTitle).join(', ')),

        ...text('Traded', tradeOf(row, dating)),

        // An egg origin already says so, but a Pokémon hatched before the game recorded origins has only this.
        ...flag('Hatched', row.hatched && row.origin !== 'egg'),
        ...flag('Party Play', row.party, 'Caught in a party'),
        ...flag('Best Buddy', row.bestBuddy),
        ...flag('Power-ups', row.powerUps > 0, String(row.powerUps)),
        ...flag('Walked as buddy', row.walkedKm > 0, walkedOf(row)),
        ...flag('Trainer Battles', row.battles.total > 0, battlesOf(row)),
        ...text(row.teams.length > 1 ? 'Battle teams' : 'Battle team', row.teams.map(teamTitle).join(', ')),
        ...megaOf(row),
      ],
    },
    {
      title: 'Status',
      facts: [
        ...(row.tags.length === 0 ? [] : [{ kind: 'pills' as const, label: 'Tags', pills: row.tags }]),
        ...flag('Gym', row.defender, 'Defending a gym'),
        ...flag('Hyper Training', row.training, 'In training'),
        ...(row.notes.length === 0 ? [] : [{ kind: 'lines' as const, label: 'Notes', lines: row.notes }]),
      ],
    },
  ];

  return sections.filter(({ facts }) => facts.length > 0);
}

/**
 * Where an arrow steps to from `at` in a list of `count`: the neighbour `by` away, or null past either end and for a
 * Pokémon no longer in the list, which a new search can leave open.
 */
export function stepFrom(at: number, by: number, count: number): number | null {
  const to = at + by;

  return at < 0 || to < 0 || to >= count ? null : to;
}

/** What says which Pokémon is open: the row it was opened from, or its id alone where its history entry says it. */
export type OpenMon = Pick<Row, 'id'>;

/**
 * The Pokémon `open`, in `rows` as they are now: the row it was opened from until the export is read again, and then
 * the one with its id. Not the one with its `index`, which moves as a Pokémon listed before it comes or goes.
 * Null once no row has its id, and where several share it, since nothing then says which of them was opened.
 */
export function foundAgain(open: OpenMon, rows: readonly Row[]): Row | null {
  const pressed = rows.find((row) => row === open);

  if (pressed) {
    return pressed;
  }

  const [found, ...others] = rows.filter(({ id }) => id === open.id);

  return found === undefined || others.length > 0 ? null : found;
}

/** The Pokédex entry for the species, which the Pokédex opens on from its `n`. */
export const pokedexLink = (dex: number) => toHash('pokedex', `n=${dex}`);

/**
 * What a screen reader is told a Pokémon's card is, the card being the button that opens the dialog: the name, the
 * species and form where a nickname hides them, the costume where the export settled on one, the CP, the `figure` it is
 * sorted by where the card shows one and the marks drawn as pictures round the sprite. The moves come last, so a
 * listener can go on to the next card before them.
 */
export const cardLabel = (row: Row, marks: readonly string[], figure: Figure | null = null) =>
  [
    shownName(row, formWords),
    ...(row.nickname !== null && row.species !== null ? [withForm(row.species, row.form, formWords)] : []),
    ...(row.costume?.length === 1 ? wornTitles(row) : []),
    `CP ${row.cp}`,
    ...(figure === null ? [] : [`${figure.label} ${figure.text}`]),
    ...(row.lucky ? ['Lucky'] : []),
    ...marks,
    ...(row.favourite ? ['Favourite'] : []),
    ...moveWords(row),
  ].join(', ');
