/**
 * A species' types, as its Pokédex entry shows them, and the colour of each. The round icon over the name is
 * `icons.ts`'s, with the game's other pictures.
 */

/**
 * The types of each species' forms by dex number, as `build:sprites` reads them: first those of the form in its
 * picture, which its entry opens on, then those of any other form in the row under its name that differ. A species
 * missing from it — the table not yet arrived, or Basculegion, which the game master holds no form for — simply has
 * none shown, and a search for a type finds it by name alone.
 *
 * A new shape wants a new file name. A tab left open over a deploy reads the new file with the old code, and GitHub
 * Pages has a browser keep the old file for ten minutes, where a missing one only leaves an entry without its types.
 */
export type Types = Readonly<Record<string, readonly (readonly string[])[]>>;

/**
 * The game's own type colours, as its type icons and the bands on a Pokémon's detail screen paint them. Keyed by the
 * type's name as the game master spells it.
 */
export const TYPE_COLOURS: Readonly<Record<string, string>> = {
  Normal: '#a0a29f',
  Fire: '#fba54c',
  Water: '#539ddf',
  Grass: '#5fbd58',
  Electric: '#f2d94e',
  Ice: '#75d0c1',
  Fighting: '#d3425f',
  Poison: '#b763cf',
  Ground: '#da7c4d',
  Flying: '#a1bbec',
  Psychic: '#fa8581',
  Bug: '#92bc2c',
  Rock: '#c9bb8a',
  Ghost: '#5f6dbc',
  Dragon: '#0c69c8',
  Dark: '#595761',
  Steel: '#5695a3',
  Fairy: '#ee90e6',
};

/** The colour of a disc for a type the table does not hold: the entry's own ink, by its token. */
const NO_TYPE = 'var(--on-sky)';

/**
 * The colour behind a type's icon, for one that does not arrive. Only handed to a custom property, as it can be one.
 */
export const colourOf = (type: string) => TYPE_COLOURS[type] ?? NO_TYPE;
