/**
 * What a species' Pokédex entry is made of: the forms in the row under its name, how each one looks, and the entry
 * tiles of the one picked, laid out as the game's own entry has them. Kept out of the page so that what an entry holds
 * is readable without a DOM around it.
 *
 * The forms and the hunts come from `entries.ts`, so they are there at once. Everything else is the game master's,
 * which the page fetches when an entry opens: until it lands an entry has the species' own picture and types, and no
 * tile for what only the game master knows of.
 */

import type { Form, GameData } from '../core/game-master.mts';
import { wornTitles } from '../pokemon/costumes.js';
import { ICON_BASE } from '../pokemon/pogo-assets.js';
import { SHINYLESS_COSTUMES } from '../pokemon/pokedex.js';
import { NEVER_TRADED, TRADED_MYTHICALS } from '../pokemon/trades.js';
import { declaredAsForms, placeOf } from '../pokemon/variants.js';
import type { Row } from '../inventory/snapshot.mts';
import { ENTRIES, HUNTS, isLeftOut, type Entry, type HuntId } from './entries.js';
import { spriteOf, type Icons } from './icons.js';
import { tileKey, type MarkList, type Marks, type TileId } from './marks.js';
import { pictureFrom, sprites } from './pictures.js';

export type Gender = 'male' | 'female';

/** How one form looks. */
interface Look {
  /** Its types, or none where the game master is not here or does not say, which leaves the page the species'. */
  types: readonly string[];

  /** The genders it comes in, empty for one with none, and null until the game master says. */
  genders: readonly Gender[] | null;

  /** Whether the species takes it only in battle, which the game draws apart from the rest. */
  battleOnly: boolean;

  /** Whether the game has a Shadow of it, which the Frustration one is given says. */
  hasShadow: boolean;

  /**
   * Its picture, in the one both genders share unless the female's is her own, and null until there is one to draw. A
   * form with one gender is drawn as that whichever is asked for.
   */
  picture: (shiny: boolean, gender: Gender | null) => string | null;
}

/** A form in the row under a species' name. */
export interface EntryForm extends Look {
  /** A `Slot.key`, whether or not the form has a shiny to be a Pokédex slot for. */
  key: string;

  /** What sets it apart from the species: `Alolan`, or nothing for the species itself. */
  label: string;

  /** Whether that is a region's name alone, which the game writes in capitals where it writes a form's `Heart Trim`. */
  regional: boolean;

  /**
   * Whether it is the one an entry opens on, which has every tile the species does: the first that is not battle-only.
   */
  main: boolean;
}

/** A form nothing is known of but that it is there. */
const UNKNOWN: Look = { types: [], genders: null, battleOnly: false, hasShadow: false, picture: () => null };

const BOTH: readonly Gender[] = ['male', 'female'];

/** The gender a form is, for a species whose genders are its forms: Meowstic's `678/FEMALE`. */
const genderIn = (key: string) => BOTH.find((gender) => key.endsWith(`/${gender.toUpperCase()}`));

/**
 * How the form at `key` looks, from the game master's own form for it.
 *
 * The dex names a few that the game master does not: the male of a species whose genders are its forms, which is its
 * ordinary form there, and Minior's Core Form, which is seven colours. Those take the first form that no other claims.
 * One the game has no artwork of its own for is drawn as `sprites` draws it, in its species' render or a pixel sprite.
 */
function lookOf(entry: Entry, key: string, data: GameData, icons: Icons): Look {
  const { dex } = entry;
  const plain = data.forms.filter((form) => form.dex === dex && !form.costume);
  const placed = plain.filter(({ form }) => placeOf(entry, form) === key);

  const found: Form | undefined =
    placed.find((one) => one.form === null) ??
    placed[0] ??
    plain.find((one) => one.icon !== null && placeOf(entry, one.form) === null);

  if (found === undefined) {
    return { ...UNKNOWN, picture: (shiny) => spriteOf(dex, shiny, icons) };
  }

  const only = genderIn(key) ?? found.onlyGender;

  return {
    types: found.types,
    genders: found.genderless ? [] : only === undefined ? BOTH : [only],
    battleOnly: found.battleOnly ?? false,
    hasShadow: found.moves.some(({ name }) => name === 'Frustration'),
    picture: (shiny, gender) => pictureFrom(found, { dex, shiny, gender: only ?? gender }, data),
  };
}

/**
 * The released forms of a species, in the order of the forms table: one declared as forms is those, and any other is
 * itself and its regional variants, as `slotsOf` divides them. A species not in the game is drawn as its first.
 *
 * Until the game master lands, the first is drawn as the species is on the grid and the rest have no picture.
 */
export function formsOf(entry: Entry, data: GameData | null, icons: Icons): readonly EntryForm[] {
  const { dex, name, species, variants } = entry;
  const parts = [{ key: String(dex), name, region: null, pokemon: species }, ...variants].filter(
    ({ pokemon }) => !declaredAsForms(pokemon),
  );
  const released = parts.filter(({ pokemon }) => pokemon.released);

  const forms = (released.length > 0 ? released : parts.slice(0, 1)).map((part, at) => ({
    key: part.key,
    label: part.name.replace(name, '').replace(/[()]/g, '').trim().replace(/ {2,}/g, ' '),
    regional: part.region !== null,
    ...(data !== null
      ? lookOf(entry, part.key, data, icons)
      : { ...UNKNOWN, ...(at === 0 && { picture: (shiny: boolean) => spriteOf(dex, shiny, icons) }) }),
  }));

  const main = forms.find(({ battleOnly }) => !battleOnly) ?? forms[0];

  return forms.map((form) => ({ ...form, main: form === main }));
}

/** The icon in a tile's corner, which `entry-icons.tsx` draws. The plain tile and a costume in the list have none. */
export type TileIcon = HuntId | 'lucky' | 'mega' | 'gigantamax' | 'shadow' | 'purified';

/**
 * One entry tile. `mark` is the Pokédex mark that registers it. The plain tile has none, being registered for any
 * species in the game, nor have a costume's, which are there only where the export holds one.
 */
export interface EntryTile {
  id: string;
  label: string;
  icon: TileIcon | null;
  mark: { list: MarkList; key: string } | null;
  registered: boolean;
  picture: string | null;

  /** Whether it is of the shiny, which turns the entry gold. */
  shiny: boolean;

  /** Whether the entry has it only while editing, as the game leaves it out until it is registered. */
  hidden: boolean;
}

/** The plain tile, which the game gives no name, called as the game master calls an ordinary form. */
export const PLAIN = 'normal';

/** What the game calls each Mega's tile, by its `Form.tempEvolution`. */
const MEGA_LABELS: Readonly<Record<number, string>> = { 1: 'Mega', 2: 'Mega X', 3: 'Mega Y', 4: 'Primal' };

/** Whether the game never trades a species, so none can be Lucky. */
const isUntradeable = ({ name, categories }: Entry) =>
  categories.includes('mythical')
    ? !TRADED_MYTHICALS.includes(name.toLowerCase())
    : NEVER_TRADED.includes(name.toLowerCase());

/**
 * When each Mega that is not in the game yet comes out, by the reader's clock. `pogo_assets` gets a Mega's artwork two
 * or three weeks ahead, so one left out of here has its tile that early. One that is out can go.
 */
const COMING_MEGAS: Readonly<Record<string, Date>> = {
  // https://leekduck.com/events/froslass-super-mega-raid-day-2027/
  'Mega Froslass': new Date(2027, 0, 9),
};

const isComing = (mega: string) => Date.now() < (COMING_MEGAS[mega]?.getTime() ?? 0);

const huntLabel = (hunt: HuntId) => HUNTS.find(({ id }) => id === hunt)?.label ?? hunt;

const plainTile = (picture: string | null): EntryTile => ({
  id: PLAIN,
  label: '',
  icon: null,
  mark: null,
  registered: true,
  picture,
  shiny: false,
  hidden: false,
});

/**
 * The tiles of `form`, in the game's order. The species' main form has them all and every other its plain and shiny
 * ones alone, as Alolan Meowth has. A shiny that is not out has no tile, nor has a Mega with no artwork or one of
 * `COMING_MEGAS`. One that is `hidden` is among them, for the page to leave out.
 */
export function tilesOf({
  entry,
  form,
  gender,
  data,
  marks,
}: {
  entry: Entry;
  form: EntryForm;
  gender: Gender | null;
  data: GameData | null;
  marks: Marks;
}): readonly EntryTile[] {
  if (!entry.released) {
    return [];
  }

  const ordinary = form.picture(false, gender);
  const plain = plainTile(ordinary);

  const hunted = (hunt: HuntId): EntryTile[] => {
    const slot = entry.slots[hunt].find(({ key }) => hunt !== 'shiny' || key === form.key);
    const shiny = hunt === 'shiny';

    if (slot === undefined) {
      return [];
    }

    const registered = marks[hunt].has(slot.key);

    return [
      {
        id: hunt,
        label: huntLabel(hunt),
        icon: hunt,
        mark: { list: hunt, key: slot.key },
        registered,
        picture: form.picture(shiny, gender),
        shiny,
        hidden: !registered && isLeftOut(entry, hunt),
      },
    ];
  };

  if (!form.main) {
    return [plain, ...hunted('shiny')];
  }

  const other = (id: TileId, icon: TileIcon, label: string, picture = ordinary): EntryTile => {
    const key = tileKey(entry.dex, id);

    return {
      id,
      label,
      icon,
      mark: { list: 'tiles', key },
      registered: marks.tiles.has(key),
      picture,
      shiny: false,
      hidden: false,
    };
  };

  const megas = data?.megas.filter(({ dex }) => dex === entry.dex) ?? [];
  const gigantamax = data?.gigantamaxIcons[entry.dex];

  return [
    plain,
    ...hunted('shiny'),
    ...hunted('perfect'),
    ...(isUntradeable(entry) ? [] : [other('lucky', 'lucky', 'Lucky')]),
    ...hunted('xxl'),
    ...hunted('xxs'),
    ...megas.flatMap(({ species, tempEvolution = 1, icon }) =>
      icon === null || isComing(species)
        ? []
        : [other(`mega-${tempEvolution}`, 'mega', MEGA_LABELS[tempEvolution] ?? 'Mega', ICON_BASE + icon)],
    ),
    ...(gigantamax === undefined ? [] : [other('gigantamax', 'gigantamax', 'G-Max', ICON_BASE + gigantamax.icon)]),
    ...(form.hasShadow ? [other('shadow', 'shadow', 'Shadow'), other('purified', 'purified', 'Purified')] : []),
  ];
}

/** An entry tile that takes a mark, as the grid's tile for its species stands for it. */
export interface Markable extends Pick<EntryTile, 'icon'> {
  mark: NonNullable<EntryTile['mark']>;

  /** What the species is drawn as in its place, for a tile that is not of the species as it always looks. */
  picture: string | null;
}

/** What nobody has marked, for asking what there is to mark. */
const NONE: ReadonlySet<string> = new Set();
const UNMARKED: Marks = { shiny: NONE, xxl: NONE, xxs: NONE, perfect: NONE, tiles: NONE };

/**
 * The entry tiles of each species that are no hunt's, by dex number: what the grid has to register in the modes that
 * are none either. They are Lucky alone until the game master lands.
 */
export const otherTiles = (
  data: GameData | null,
  icons: Icons,
  entries: readonly Entry[] = ENTRIES,
): ReadonlyMap<number, readonly Markable[]> =>
  new Map(
    entries.map((entry) => {
      const tiles = formsOf(entry, data, icons)
        .filter(({ main }) => main)
        .flatMap((form) => tilesOf({ entry, form, gender: null, data, marks: UNMARKED }));

      const markable = tiles.flatMap(({ icon, mark, picture }) =>
        mark?.list === 'tiles' ? [{ icon, mark, picture: picture === tiles[0]?.picture ? null : picture }] : [],
      );

      return [entry.dex, markable];
    }),
  );

/** A costume the export holds, by the title Search has for it. */
export interface EntryCostume {
  title: string;

  /**
   * What tells it from the entry form's others in the reader's order: the game master's name for it, which a title
   * given to it later leaves be, behind `form/` where it is a form. Pikachu has two called `Gofest 2022`, one of each.
   */
  key: string;

  /** What the entry has in place of the form's tiles once it is picked: its plain tile, then its shiny's. */
  tiles: readonly [EntryTile, ...EntryTile[]];
}

/** When a Pokémon became the reader's: a traded one still has the day its first trainer caught it as `caught`. */
const gotAt = ({ caught, tradedAt }: Row) => tradedAt ?? caught;

/**
 * About when the Pokédex began to record costumes. One account still has a `Holiday 2016` from that event, the first
 * with a costume, and the game lists it behind `Halloween 2017`, as of one caught later. `Anniversary`, the next to
 * come out, in late February 2017, is listed as of its own event. So this could be any day between the two.
 */
const COSTUMES_RECORDED = Date.UTC(2017, 1);

/**
 * When a costume was registered, as near as the Pokémon caught in it tell. The export does not say, its `pokedex`
 * having an empty object for each species, so this is too late where the first one has been transferred.
 */
function registeredAt(wore: readonly Row[]): number {
  const got = wore.map(gotAt);
  const recorded = got.filter((at) => at >= COSTUMES_RECORDED);

  return Math.min(...(recorded.length > 0 ? recorded : got));
}

/** The species `dex` is and every one it can become, by the name a row has for each. */
function lineFrom(dex: number, { forms }: GameData): ReadonlySet<string | null> {
  const line = new Set<string | null>(forms.filter((form) => form.dex === dex).map(({ species }) => species));

  // This goes on to each species it adds.
  for (const from of line) {
    for (const { species, evolutions } of forms) {
      if (species === from) {
        evolutions.forEach((into) => line.add(into.species));
      }
    }
  }

  return line;
}

/**
 * The costumes the export holds on `form`, in the game's order, as it lists a costume only once it is registered. Each
 * has its plain tile, and its shiny's where that is out or the export holds one, which is out whatever the checklist
 * says. `pictureOf` is `sprites` over `data`, and both are null until the game master lands.
 *
 * The game's order is the one the account registered them in, but with every one that is a form after the ones its enum
 * numbers, whose `costumeEvolves` is not null. Its `PokedexEntryProto` lists the two apart, as `captured_costumes` and
 * `captured_forms`. Two accounts looked at have Bulbasaur's `Jan 2020` and `Spring 2020` in opposite orders, and both
 * have `Fall 2019`, a form and the first of the three to come out, last.
 *
 * A Pokémon keeps its costume and the day it was caught as it evolves, so a Raichu counts towards when Pikachu's
 * costume was registered. One that was traded does not, since it may have evolved before the trade.
 */
export function costumesOf({
  entry,
  form,
  gender,
  data,
  rows,
  pictureOf,
}: {
  entry: Entry;
  form: EntryForm;
  gender: Gender | null;
  data: GameData | null;
  rows: readonly Row[] | null;
  pictureOf: ReturnType<typeof sprites> | null;
}): readonly EntryCostume[] {
  if (data === null || rows === null || pictureOf === null) {
    return [];
  }

  const worn = new Map<string, Row[]>();
  const wearing = rows
    .filter((row) => {
      if (row.dex !== entry.dex || row.costume?.length !== 1) {
        return false;
      }

      const place = placeOf(entry, row.form);

      return place === null ? form.main : place === form.key;
    })
    .sort((a, b) => gotAt(a) - gotAt(b));

  for (const row of wearing) {
    const [title = ''] = wornTitles(row);

    worn.set(title, [...(worn.get(title) ?? []), row]);
  }

  const line = lineFrom(entry.dex, data);
  const evolved = rows.filter(
    ({ dex, species, costume, tradedAt }) =>
      dex !== entry.dex && costume?.length === 1 && tradedAt === null && line.has(species),
  );

  const inOrder = [...worn]
    .map(([title, held]) => {
      const [first] = held as [Row, ...Row[]];
      const isForm = first.costumeEvolves === null;
      const grown = evolved.filter(
        (row) =>
          row.form === first.form &&
          row.costume?.[0] === first.costume?.[0] &&
          (row.costumeEvolves === null) === isForm,
      );

      return { title, held, first, isForm, at: registeredAt([...held, ...grown]) };
    })
    .sort((a, b) => Number(a.isForm) - Number(b.isForm) || a.at - b.at);

  // By the picture both genders share, which is the one `costumeIcons` names. A costume with none yet is drawn as the
  // form without it, so it matches nothing there and its shiny is not taken to be out.
  const shinyIsOut = (row: Row) => {
    const picture = pictureOf({ ...row, shiny: false, max: null, gender: null });

    return data.costumeIcons.some(({ icon }) => picture === ICON_BASE + icon && !SHINYLESS_COSTUMES.includes(icon));
  };

  return inOrder.map(({ title, held, first, isForm }) => {
    const registered = held.some(({ shiny }) => shiny);
    const picture = (shiny: boolean) => pictureOf({ ...first, shiny, max: null, gender });

    const shinyTile: EntryTile = {
      id: 'shiny',
      label: huntLabel('shiny'),
      icon: 'shiny',
      mark: null,
      registered,
      picture: picture(true),
      shiny: true,
      hidden: false,
    };

    return {
      title,
      key: `${isForm ? 'form/' : ''}${first.costume?.[0]}`,
      tiles: [plainTile(picture(false)), ...(registered || shinyIsOut(first) ? [shinyTile] : [])],
    };
  });
}
