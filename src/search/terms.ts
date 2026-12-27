/**
 * Every term the builder can put in a search string, filed under categories the way the page lays them out. One table,
 * so a term is added, corrected or relabelled in a single place and the page, the query writer and the shareable link
 * all follow.
 *
 * `term` is what goes in the string, verbatim and lowercased, because that is what the game reads, where `label` is
 * what the term says: `4*` is a term no label would spell that way. `id` is what a link carries (`Tshiny` in the `q=`
 * of `toFragment`), so it is stable in a way a label is not, and need not match the term, as `remote` does not match
 * `remoteraid`.
 *
 * `exclusive` and `exhaustive` are the two facts `optimise.js` shortens a clause by: at most one term is ever true, and
 * at least one always is. Neither follows from the other — Type is exhaustive and not exclusive, where Appraisal is
 * both and Size only exclusive — and each buys a reduction of its own, which is why they are two fields. Generation
 * carries neither, though a species is in exactly one: its terms are dex spans, which `optimise.js` folds into the one
 * span covering them, and declaring the fact would only let the weaker reduction win.
 *
 * `background` is the union of the two backdrops, which costs that category the exclusivity above: `background`
 * overlaps both of them, so `background&!locationbackground` is the Event backdrops and a search a reader would want.
 *
 * A category's `hue` tints its words in the Search box. Hues rather than the palette's tokens, these being categories
 * of the page's own; `theme.css` owns the colours that carry meaning across pages. Fifteen hues is as far as that
 * carries: the widest gap left on the wheel is 30°, so a sixteenth would land within 15° of a neighbour and stop saying
 * which category it is.
 *
 * Which is why the four categories that read a *type* share one. A hue names a category and all four of them are the
 * eighteen types — what separates them is the operator, and that is in each term's own label rather than in its colour.
 */

import { GENERATIONS, LAST_DEX } from '../pokemon/generations.js';
import { capitalise } from '../pokemon/names.js';
import POKEMON, { speciesNamed } from '../pokemon/pokedex.js';
import { nameOf } from '../pokemon/species.js';
import { ALOLA, GALAR, HISUI, PALDEA } from '../pokemon/regions.js';
import type Pokemon from '../pokemon/pokemon.js';
import type { GroupField, SortKey } from './view.js';

/**
 * Whether the game reads a term as written as a tag's whole name as well: `gbl` found 116 in the game on 2026-12-11
 * (#1606), the 91 caught in GO Battle League and the 25 tagged `GBL`. Letters alone, since the game reads `@special`,
 * `#`, `4*` and `1-151` by rules of their own, and no search has checked a spelling with a space in it.
 */
export const readsAsTag = (written: string) => /^\p{Letter}+$/u.test(written);

/** What the game names the move in a second charged slot still locked, as the community phrase list gives it. */
export const NO_SECOND_MOVE = 'move_name_0000';

export interface Term {
  id: string;
  term: string;
  label: string;

  /**
   * Other words a reader may type to find the term: a label this label succeeds, or a word that names the thing the
   * label does. The Region terms carry the adjective, since someone looking for a regional form usually says
   * "Alolan Vulpix" rather than "Alola Vulpix". The game reads `term` either way, so the term and the query are
   * unchanged — the alias only steers the box's completions.
   */
  aliases?: readonly string[];

  /**
   * Other words the game reads as this term, so a query typed or pasted with one arrives as the term. Read and never
   * written: the term still writes `term`, and `IDS_BY_TERM` is the one reader. Where `aliases` are words a reader
   * might look for a term by, these are words the game itself takes, each resting on a source that says so.
   */
  spellings?: readonly string[];

  /**
   * Why the page leaves the term to the game: what the game reads to answer it that the export does not carry. The
   * judge still answers it where the export settles it anyway, as `megaevolve` is no on a species with no Mega, and
   * is unsure on the rest, which has the page refuse the search, give this as the reason and say to run it in the game.
   * A term without one is yes or no on every Pokémon the bundled game data knows all of, as `settles.test.ts` holds
   * the judge to.
   */
  leftToGame?: string;

  /**
   * What a pill holding the term says after its category's name, where that is not the label. The four type categories
   * set it, so a pill reads `Weak to: Water` rather than `Weak to: < Water`.
   */
  pill?: string;

  /** What is worth knowing about this term alone, said on its row in the list in place of the category's `help`. */
  help?: string;
}

export interface Category {
  id: string;
  label: string;
  hue: number;

  /**
   * Whether a pill puts the category's `label` in front of each of its terms, for a category whose labels say little on
   * their own: a pill reading `Kanto` could be a nickname, where `Region: Kanto` says what it asks. A label that
   * already holds the category's name, as `Any Background` does, is left as it is. A category whose labels say what
   * they are — `Shiny`, `Gen 1` — is not named, so its pills stay short.
   */
  namedOnPill?: true;

  /**
   * What is worth knowing about every term in the category that has no `help` of its own, said under the category's
   * name in the list.
   */
  help?: string;

  terms: readonly Term[];
  exclusive?: boolean;
  exhaustive?: boolean;
}

export interface Range {
  id: string;
  prefix: string;
  label: string;
  max: number;
  min?: number;

  /**
   * The phrase after the span rather than in front of it, which the three IV ranges are the whole of: `hp{N}` is the
   * stat where `{N}hp` is the IV, and the game reads `4hp`, `3-defense` and `-1attack` alike. A field rather than a
   * second kind of range, since every reader of one already wraps a span in its prefix and now wraps it in both.
   */
  suffix?: string;

  /**
   * What each value is called where the game names them, indexed by the value itself: a range carrying these draws
   * named dropdowns in place of its two number boxes, so it has to run from 0 to `max` for an index to be a value.
   * `terms.test.js` holds whichever ranges have them to that.
   */
  levels?: readonly string[];

  /**
   * Whether only some species hold a value at all, so that a span over the whole range still asks for those. The
   * community phrase list gives "Dynamax returns only dynamax species", `maxmove1-` as what "finds everything useable
   * in Max Battles" and `mega` — "a shortcut of `mega0-`" — as the way to find a Mega Evolution. Every other range is
   * one every Pokémon has a value in, so there a span from the floor to the ceiling cannot change what a query matches.
   */
  sparse?: boolean;

  /**
   * Whether the game reads a bare `{phrase}{N}` as every value up to `{N}` rather than `{N}` alone, which both
   * references say of distance: Niantic's "Type distance 1000 to find all your Pokémon caught within a 1,000 km
   * radius" and the community phrase list's "'distance{N}' = 'distance-{N}'". So `parse.js` reads a bare one as the
   * span open below, and `tree.js` writes a single value with both its ends.
   */
  bareIsCeiling?: boolean;

  /** Why the page leaves the range to the game, as a term's `leftToGame` says. */
  leftToGame?: string;

  /** Other words a reader may type to find the range, as a term's `aliases` are. */
  aliases?: readonly string[];

  /** What its number means, where the label does not say, said on its row in the list as a term's `help` is. */
  help?: string;
}

/**
 * A starting point: a query read the way a typed one is, and where it wants its finds laid out a certain way, the
 * fields to group them by and the order to put them in. A built-in that names neither leaves the reader's own
 * (`builtInView` in `query.ts`).
 *
 * A misspelt word in a query reads as a name pill rather than failing, and the exclusion it meant goes missing in
 * silence, so `query.test.js` pins the names each built-in's query holds and fails on one nobody listed.
 *
 * `id` is what a reader's hidden built-ins, their order and their pick to send are stored by (`HIDDEN_KEY`,
 * `ORDER_KEY` and `PICKED_KEY` in `filters.ts`), so a renamed one leaves its old id in `RENAMED_BUILT_INS` there, or it
 * shows again to everyone who hid it, goes to the end for everyone who moved it and drops out of every pick.
 */
export type BuiltInFilter = {
  id: string;
  label: string;
  note: string;
  query: string;
  group?: readonly GroupField[];
  sort?: readonly SortKey[];
};

/**
 * The eighteen types. Listed in the games' own order rather than alphabetically, which is the order a player has seen
 * them in every type chart since 1999 — sorting them A-Z would put Bug before Fire and read as a list of words rather
 * than as the chart.
 */
const TYPES = [
  'normal',
  'fire',
  'water',
  'electric',
  'grass',
  'ice',
  'fighting',
  'poison',
  'ground',
  'flying',
  'psychic',
  'bug',
  'rock',
  'ghost',
  'dragon',
  'dark',
  'steel',
  'fairy',
];

/**
 * The eighteen types under one of the four operators that read them, as a category's worth of terms. The game spells
 * each reading as a mark in front of the type — nothing for the type a Pokémon is, `<` for what hurts it, `>` for what
 * it can hurt and `@` for a move it carries — so one function writes all four and no type name is transcribed four
 * times.
 *
 * **The mark is in the label as well as in the term.** All four categories share a hue, the wheel having no room for a
 * sixteenth: the mark is what tells a reader that the row in the list is `<fire` and not `fire`, which the colour can
 * no longer say. A pill names the category in words instead, `Weak to: Fire`, which says the same to a reader who has
 * not learnt the marks. `id` is the category's own prefix, ids being flat across every category and `fire` belonging to
 * the first.
 */
const typeTerms = (id: string, mark: string): Term[] =>
  TYPES.map((type) => ({
    id: `${id}${type}`,
    term: `${mark}${type}`,
    label: `${mark} ${capitalise(type)}`.trim(),
    pill: capitalise(type),
  }));

/** Why the four kinds of raid are left to the game, which still read no on a Pokémon from no raid at all. */
const RAID_KIND = 'The export says a Pokémon came from a raid, not which kind of raid.';

export const CATEGORIES: readonly Category[] = [
  {
    id: 'status',
    label: 'Status',
    hue: 8,
    terms: [
      { id: 'shiny', term: 'shiny', label: 'Shiny' },
      { id: 'lucky', term: 'lucky', label: 'Lucky' },
      { id: 'costume', term: 'costume', label: 'Costume' },

      /**
       * The tag on a Pokémon's summary page that gives its name in other languages. Niantic's Duolingo news post:
       * "Certain Pokémon from the event-themed Timed Research will have a new feature on its summary page–the language
       * tag!" Filed with what a Pokémon has rather than where it came from, though the community phrase list gives it
       * as "Caught from Duolingo research."
       */
      {
        id: 'languagetag',
        term: 'languagetag',
        label: 'Language Tag',
        leftToGame: 'The export carries no language tag.',
        help: 'Has a tag that gives its name in other languages, from Duolingo research.',
      },
      {
        id: 'candyxl',
        term: 'candyxl',
        label: 'Over Level 40',
        help: 'Misses a Best Buddy boosted past 40.',
      },
      {
        id: 'hypertraining',
        term: 'hypertraining',
        label: 'Hyper Training',
        help: 'Finds Pokémon still in training, not finished ones.',
      },
      { id: 'defender', term: 'defender', label: 'In a Gym' },
    ],
  },
  {
    id: 'rarity',
    label: 'Rarity',
    hue: 70,
    exclusive: true,
    terms: [
      { id: 'legendary', term: 'legendary', label: 'Legendary' },
      { id: 'mythical', term: 'mythical', label: 'Mythical' },

      /**
       * Niantic's FAQ: "Ultra Beasts: Enter ultra beasts or ultrabeast to see Ultra Beasts that you have caught." The
       * community phrase list gives `'ultra beasts'` beside `ultrabeast` too.
       */
      { id: 'ultrabeast', term: 'ultrabeast', label: 'Ultra Beast', spellings: ['ultra beasts'] },
    ],
  },
  {
    id: 'rocket',
    label: 'Team GO Rocket',
    hue: 292,
    exclusive: true,
    terms: [
      { id: 'shadow', term: 'shadow', label: 'Shadow' },
      { id: 'purified', term: 'purified', label: 'Purified' },
    ],
  },
  {
    id: 'mega',
    label: 'Mega and Max',
    hue: 95,
    terms: [
      {
        id: 'megaevolve',
        term: 'megaevolve',
        label: 'Can Mega Evolve',
        leftToGame: 'Needs the Mega Energy to evolve it now, which the export does not carry.',
        help: 'Needs enough Mega Energy to evolve now, which the page cannot check.',
      },
      { id: 'dynamax', term: 'dynamax', label: 'Can Dynamax', aliases: ['dmax'], help: 'Leaves out Gigantamax.' },
      { id: 'gigantamax', term: 'gigantamax', label: 'Can Gigantamax', aliases: ['gmax'] },
    ],
  },
  {
    id: 'appraisal',
    label: 'Appraisal',
    namedOnPill: true,
    hue: 145,
    exclusive: true,
    exhaustive: true,
    help: 'The appraisal’s star rating: 4 ★ is 100%.',
    terms: [
      { id: 'star0', term: '0*', label: '0 ★' },
      { id: 'star1', term: '1*', label: '1 ★' },
      { id: 'star2', term: '2*', label: '2 ★' },
      { id: 'star3', term: '3*', label: '3 ★' },
      { id: 'star4', term: '4*', label: '4 ★', aliases: ['hundo', 'perfect'] },
    ],
  },
  {
    id: 'evolution',
    label: 'Evolution',
    hue: 265,
    terms: [
      {
        id: 'evolve',
        term: 'evolve',
        label: 'Can Evolve Now',
        leftToGame: 'Needs the candy to evolve it now, which the export does not carry.',
      },
      {
        id: 'evolvenew',
        term: 'evolvenew',
        label: 'New to the Pokédex',
        leftToGame:
          'Needs the candy to evolve it now and the species in your Pokédex, which the export does not carry.',
        help: 'Evolves into a species you have not registered.',
      },
      {
        id: 'item',
        term: 'item',
        label: 'Needs an Evolution Item',
        leftToGame: 'Needs the candy to evolve it, which the export does not carry.',
      },
      { id: 'tradeevolve', term: 'tradeevolve', label: 'Evolves Free After Trade' },
      { id: 'evolvequest', term: 'evolvequest', label: 'Needs a Buddy Task' },
      {
        id: 'fusion',
        term: 'fusion',
        label: 'Can Fuse',
        help: 'Can fuse with another Pokémon or already has, such as Kyurem.',
      },
      { id: 'eggsonly', term: 'eggsonly', label: 'Baby' },
    ],
  },
  {
    id: 'moves',
    label: 'Moves',
    hue: 120,
    terms: [
      {
        id: 'special',
        term: '@special',
        label: 'Exclusive Move',
        help: 'Has a move no regular TM teaches, such as Return or an Elite TM move.',
      },
      {
        id: 'adventureeffect',
        term: 'adventureeffect',
        label: 'Adventure Effect',
        help: 'Has a move with a power to use on the map, such as Roar of Time.',
      },
      {
        id: 'weather',
        term: '@weather',
        label: 'Weather Boosted',
        leftToGame: 'Needs the weather where you are now, which the export does not carry.',
        help: 'Has a move boosted by the weather where you are now.',
      },

      /**
       * The game fills a locked second charged slot with `NO_SECOND_MOVE`, which is what `@3move` matches. The two
       * spellings are the community phrase list's own. The judge compares any other start of the name with the slot, as
       * `@3mo` is the start of Moonblast too.
       */
      {
        id: 'secondmove',
        term: '@3move',
        label: 'No Second Charged Move',
        spellings: ['@3mov', `@3${NO_SECOND_MOVE}`],
        help: 'Rule it out to find Pokémon with a second move.',
      },
    ],
  },
  {
    id: 'origin',
    label: 'Origin',
    hue: 200,

    /*
     * Three of these the game does not answer the way the label reads, per the community phrase list: EX Raid, Primal
     * Raid and From Team GO Rocket. They stay in the catalogue — the game takes all three — but the help of each says
     * so, this page's output being what a mass transfer is run from, and says whose claim it is: none of the three was
     * checked against the game, and `primalraid` is a bug Niantic can fix out from under the sentence.
     */
    terms: [
      { id: 'traded', term: 'traded', label: 'Traded' },
      { id: 'hatched', term: 'hatched', label: 'Hatched' },
      { id: 'raid', term: 'raid', label: 'Raid' },
      { id: 'remote', term: 'remoteraid', label: 'Remote Raid', leftToGame: RAID_KIND },
      {
        id: 'exraid',
        term: 'exraid',
        label: 'EX Raid',
        leftToGame: RAID_KIND,
        help: 'The community phrase list reports that this finds nothing now.',
      },
      { id: 'megaraid', term: 'megaraid', label: 'Mega Raid', leftToGame: RAID_KIND },
      {
        id: 'primalraid',
        term: 'primalraid',
        label: 'Primal Raid',
        leftToGame: RAID_KIND,
        help: 'The community phrase list reports that this is broken.',
      },
      { id: 'research', term: 'research', label: 'Research' },
      { id: 'party', term: 'party', label: 'Party Play' },
      {
        id: 'rocket',
        term: 'rocket',
        label: 'From Team GO Rocket',
        help:
          'The community phrase list reports that this misses Shadows from raids or research, which `Shadow` or ' +
          '`Purified` finds.',
      },
      { id: 'gbl', term: 'gbl', label: 'GO Battle League' },
      { id: 'snapshot', term: 'snapshot', label: 'Photobomb', help: 'Caught from a GO Snapshot.' },
    ],
  },
  {
    id: 'background',
    label: 'Background',
    namedOnPill: true,
    hue: 220,
    terms: [
      { id: 'locationbackground', term: 'locationbackground', label: 'Location' },
      { id: 'specialbackground', term: 'specialbackground', label: 'Event' },
      {
        id: 'profilebackground',
        term: 'profilebackground',
        label: 'Profile',
        help: 'The Location and Event backgrounds also visible on the trainer profile.',
      },

      /**
       * `background` is the union of the two kinds above, so as an inclusion it says nothing picking both does not. It
       * earns its place on the other side: ruling it out is one clause where refusing both is two, and a search string
       * has a reader typing it on a phone. Compact does not write it in place of both, since the game reads each of the
       * three as a tag's name as well, and `background` would find a Pokémon tagged so where the two would not.
       * `profilebackground` is a subset of `background` rather than a third kind beside Location and Event — a Profile
       * backdrop is already one of those two.
       */
      { id: 'background', term: 'background', label: 'Any Background', help: 'Matches Location and Event alike.' },
    ],
  },
  {
    id: 'kept',
    label: 'Favourites and Tags',
    hue: 35,
    help: 'Worth ruling out before a mass transfer.',
    terms: [
      /**
       * The community phrase list's `favorite` row: "NOTE: 'favourite' also works in all languages." The spelling the
       * term's own label uses, so the one a reader here is likeliest to type.
       */
      { id: 'favorite', term: 'favorite', label: 'Favourite', spellings: ['favourite'] },

      /**
       * A tag is searched by the name its owner gave it, so `#` — the game's "has any tag at all" — is the one search
       * for the tags a reader named that a term can offer without knowing what they called theirs. Ruling it out
       * writes `!#`, the untagged half, which is what makes one term enough for both.
       */
      { id: 'tagged', term: '#', label: 'Tagged' },

      /**
       * The one tag the game names itself. Niantic's FAQ 5312: "you will automatically unlock a special Remote Trade
       * tag that you can use to mark the Pokémon you want to offer in trade with your Forever Friends."
       *
       * Written behind a `#`, which the community phrase list reads as "Pokemon tagged with tag {tag}" and nothing
       * else. Its bare `{tag}` row finds the tag too, so a typed `remote trade` arrives as this term, but a bare word
       * is matched against names as well, and a nickname's twelve characters are just enough to spell this one. The
       * list's `remotetrade` is not a spelling of it: that row is in its Friends table, a different search box, and
       * finds the friends you have a Remote Trade open with rather than any Pokémon.
       *
       * The game finds the tag by its English name: checked in the game on 2026-12-11 (#1606), `#remote trade` found
       * the 735 Pokémon the export marks `markedRemoteTradable`, which the rows carry as a tag called `Remote Trade`. A
       * game in another language names it in that language — a Japanese one calls it リモート交換 — which no English
       * term finds.
       */
      { id: 'remotetrade', term: '#remote trade', label: 'Remote Trade Tag', spellings: ['remote trade'] },
    ],
  },
  {
    id: 'gender',
    label: 'Gender',
    namedOnPill: true,
    hue: 344,
    exclusive: true,

    /*
     * No `exhaustive`, though the three read as though every Pokémon were one of them. The community phrase list says
     * "Eternatus is not considered to be any of the three options", and the game bears it out: `eternatus & male`,
     * `eternatus & female` and `eternatus & genderunknown` each find nothing. So declaring the fact would license
     * `optimise.js` to write `male,genderunknown` as the shorter `!female` — taking in the Eternatus the reader's own
     * search left out.
     */
    terms: [
      { id: 'male', term: 'male', label: 'Male' },
      { id: 'female', term: 'female', label: 'Female' },
      { id: 'genderunknown', term: 'genderunknown', label: 'Unknown', aliases: ['Genderless'] },
    ],
  },
  {
    id: 'size',
    label: 'Size',
    namedOnPill: true,
    hue: 52,
    exclusive: true,
    help: 'Most Pokémon are none of these, so ruling one out barely narrows a search.',
    terms: [
      { id: 'xxs', term: 'xxs', label: 'XXS' },
      { id: 'xs', term: 'xs', label: 'XS' },
      { id: 'xl', term: 'xl', label: 'XL' },
      { id: 'xxl', term: 'xxl', label: 'XXL' },
    ],
  },
  {
    id: 'form',
    label: 'Region',
    namedOnPill: true,
    hue: 320,

    /*
     * No `exclusive`, though ten regions read as though nothing could be two of them. The community phrase list
     * names the exception outright — Kanto through Unova "permanently exclude regional forms", which "also makes
     * Hisuian Decidueye the only pokemon which can be found by searching for two regions together", Decidueye
     * being an Alola species. So `alola&hisui` matches one Pokémon, and declaring the fact would license
     * `optimise.js` to write `alola&!hisui` as `alola` — dropping exactly that one, quietly. Kalos is unchecked
     * against regional forms: `homeOf`'s generation-7 cutoff drops them from `kalos` as well, by inference from
     * the same rule rather than the source. The four confirmed pairings and `kalos&hisui` all keep empty either
     * way: `johto&hisui` misses Hisuian Typhlosion because `johto` already does.
     */
    help:
      '`kanto` leaves out regional variants, so it is narrower than Gen 1: `1-151` matches an Alolan ' +
      'Vulpix and `kanto` does not. `johto` through `unova` work the same way. `alola` leaves out Meltan and Melmetal.',

    terms: [
      { id: 'kanto', term: 'kanto', label: 'Kanto', aliases: ['Kantonian'] },
      { id: 'johto', term: 'johto', label: 'Johto', aliases: ['Johtonian'] },
      { id: 'hoenn', term: 'hoenn', label: 'Hoenn', aliases: ['Hoennian'] },
      { id: 'sinnoh', term: 'sinnoh', label: 'Sinnoh', aliases: ['Sinnohian'] },
      { id: 'unova', term: 'unova', label: 'Unova', aliases: ['Unovan'] },
      { id: 'kalos', term: 'kalos', label: 'Kalos', aliases: ['Kalosian'] },
      { id: 'alola', term: 'alola', label: 'Alola', aliases: [ALOLA] },
      { id: 'galar', term: 'galar', label: 'Galar', aliases: [GALAR] },
      { id: 'hisui', term: 'hisui', label: 'Hisui', aliases: [HISUI] },
      { id: 'paldea', term: 'paldea', label: 'Paldea', aliases: [PALDEA] },
    ],
  },
  {
    id: 'type',
    label: 'Type',
    namedOnPill: true,
    hue: 175,
    exhaustive: true,
    terms: typeTerms('', ''),
  },
  {
    id: 'weakto',
    label: 'Weak to',
    namedOnPill: true,
    hue: 175,
    help: 'Counts both of its types, so a Fire and Water Pokémon is not `<water`.',
    terms: typeTerms('weak', '<'),
  },
  {
    id: 'strongagainst',
    label: 'Strong against',
    namedOnPill: true,
    hue: 175,
    help:
      'Has a move that is super effective against this type. The community phrase list reports that the second ' +
      'charged move is not counted.',
    terms: typeTerms('strong', '>'),
  },
  {
    id: 'movetype',
    label: 'Move type',
    namedOnPill: true,
    hue: 175,

    /*
     * Exhaustive and not exclusive, for the same reason Type above is: every Pokémon has a move and every move has one
     * of these eighteen types, so all eighteen asked for at once is a search for everything — which is the reduction
     * the flag buys. Several at once is ordinary, a moveset being two or three moves of two or three types.
     *
     * Neither fact is stated for the two categories above it. Whether every species is weak to something, and which
     * types a moveset can reach, are both answers out of the type chart, and nothing in this repository holds one.
     */
    exhaustive: true,

    /*
     * In slot 4 these are no more than the start of a move's name, as `@4special` and `@4weather` are. Slot 4 holds the
     * move of the Mega a Pokémon is in, and in the game `@4psychic` finds nothing on a Mega Mewtwo Y, whose Future
     * Sight+ is a Psychic move (#1483). So `judge.ts` reads them as names, and no mega move's name starts with a type.
     */
    terms: typeTerms('move', '@'),
  },
  {
    id: 'generation',
    label: 'Generation',
    hue: 240,

    /**
     * A generation is not a search term — there is no `gen1` — so each term is the dex span it covers, which is why
     * these are terms rather than one of the numeric ranges below. `pokemon/generations.js` owns the boundaries; this
     * is the only place that renders them as the `1-151` the game reads.
     */
    terms: GENERATIONS.map(({ number, first, last }) => ({
      id: `gen${number}`,
      term: `${first}-${last}`,
      label: `Gen ${number}`,
    })),
  },
];

/**
 * What each buddy level is called, indexed by the number the game searches it as: `buddy3` is a Great Buddy. The game
 * names only the top four — the community phrase list spells the first two "0 = never buddies, 1 = buddies, never
 * leveled up" — so the first two are named here in the same shape as the four after them. The pill's dropdowns are
 * drawn from these, which is the only place a reader meets a buddy level without already knowing what the number means.
 *
 * Level 1 is *Buddy*: a Pokémon that has been your buddy but has not reached Good. Level 0 is *Not a Buddy*, which
 * reads as the level rather than the history — it is not the phrase list's *never buddies*, because the game puts some
 * Pokémon that have walked as a buddy there too: on one account checked over adb, `buddy0` found 58 more than the
 * Pokémon that never walked, so a reader picking *never a buddy* got Pokémon they once walked (#1613).
 */
const BUDDY_LEVELS: readonly string[] = [
  'Not a Buddy',
  'Buddy',
  'Good Buddy',
  'Great Buddy',
  'Ultra Buddy',
  'Best Buddy',
];

/**
 * The words a reader after what they caught lately may type, which find Age and Catch Date. `days`, `weeks` and
 * `months` are plural since `wanted` looks for what was typed anywhere in a word, so `week` finds `weeks`.
 */
export const TIME_WORDS: readonly string[] = ['today', 'yesterday', 'days', 'weeks', 'months'];

/**
 * What the rows of the three ranges of appraisal bars say, to tell each from the atom for the same IV: `4attack` is the
 * game's own search, where `attack(14)` is not one it has.
 */
const BARS_HELP = "The appraisal's bars, from `0` to `4`. The game can search by these.";

/** What the rows of the two counts of unlocked Max moves say. */
const UNLOCKED_HELP = 'How many of its three Max moves are unlocked, from `1` to `3`.';

/** What the rows of the three Max move levels say. */
const MAX_MOVE_HELP = 'The level of one of its three Max moves, from `1` to `3`.';

/**
 * The numeric ranges, each written as its prefix and a span: `cp100-2000`. A bound left empty is left open rather than
 * filled from the range's own `min` or `max`, so one box filled writes `cp3000-`; `tree.js` says why.
 *
 * `max` bounds the input so a typo cannot write a range nothing can match, and is the ceiling the game itself has where
 * there is one — the dex ends where the last of `GENERATIONS` does, and no Pokémon reaches 500 HP.
 *
 * **Where the game documents no ceiling, `max` is generous rather than tight.** `bounded` below *clamps* rather than
 * refuses, so a ceiling set under what a search can really ask for turns that search into a different one in silence:
 * the three counts take five digits, which is past any storage or candy total the game can hold, where a figure chosen
 * to look plausible would have rewritten a real `countcandy50000`. Age takes five too, rather than a round number of
 * years: a Pokémon caught at launch in July 2016 goes on getting older, and a ceiling it passes clamps `age3700-` into
 * a search for younger ones as well. So does CP, which looks like it has a ceiling and does not: a perfect Crowned
 * Zacian at level 50 is 5629 CP by the game master's own stats, and a Mega Mewtwo Y is past 7000.
 *
 * The year takes the same reading: a ceiling a few years out would turn `year2031` into `year2030` the day the game
 * reached it. 2099 is past any year a Pokémon is caught in, so the clamp never lands on a real search.
 *
 * `megalevel`'s ceiling of 4 is Super Max, the fourth and highest level, which the game added on 2026-02-20 and
 * Niantic's own [FAQ 3331] documents outright: "Super Max Level can only be unlocked by using the Pokémon's Mega
 * Energy". Bulbapedia had listed it before, with the community phrase list's `1/2/3/4 = Base/High/Max/Super Max`
 * row carrying `// Super Max not personally confirmed yet.` in its own source beside it. Unchecked is whether the
 * game's storage search reads `mega4` as Super Max rather than refusing it.
 *
 * [FAQ 3331]: https://niantic.helpshift.com/hc/en/6-pokemon-go/faq/3331-how-can-i-increase-a-pokemon-s-mega-level/
 *
 * Buddy and Mega level belong here rather than among the terms above: they are levels, so a reader wants a span of them
 * — `Good Buddy or better` is `buddy2-`, the lower end picked and the upper left open — which is how the references
 * spell them too, Niantic's own list saying "enter `buddy0–5`" and Bulbapedia giving that very `buddy2-` as its
 * example. The Max move levels and the two counts of unlocked Max moves are here for the same reason, and all five
 * start at 1: a Max species has its attack unlocked from the first, so `{N}` counts from one and `dynamax0` is a
 * search for nothing.
 *
 * A level is also the *only* buddy search: those two references and the community phrase list all document `buddy{N}`,
 * and not one carries a flag for the buddy you have out, so there is no bare `buddy` among the terms above — the game
 * would read one as a nickname.
 *
 * `candykm` sits beside it as the other reading of the buddy. Its ceiling of 20 is what the community phrase list
 * documents outright — "Currently used km distances: 1, 3, 5, 20" — and the widest walk the game asks for a candy. The
 * row is not `sparse`: every species has a value, and a span of the whole asks for all of storage — `candykm1-20` is
 * one the writer drops. The valid distances leave gaps a number box does not refuse, so a `candykm2` composes and
 * matches nothing; naming the four would mean indexing names by the value, 21 slots with only four filled, where the
 * number boxes cost nothing to type a span into.
 *
 * A prefix that is the start of another prefix needs no ordering, `pill` in `parse.js` requiring the *tail* to be a
 * span: `countcandy248-` is not a `count` search, because `candy248-` is not a number.
 */
const RANGE_TABLE = [
  { id: 'cp', prefix: 'cp', label: 'CP', max: 99999 },
  { id: 'hp', prefix: 'hp', label: 'HP', max: 500 },
  { id: 'dex', prefix: '', label: 'Dex Number', min: 1, max: LAST_DEX },
  { id: 'ivattack', prefix: '', suffix: 'attack', label: 'Attack IV Bars', max: 4, help: BARS_HELP },
  { id: 'ivdefense', prefix: '', suffix: 'defense', label: 'Defence IV Bars', max: 4, help: BARS_HELP },
  { id: 'ivhp', prefix: '', suffix: 'hp', label: 'HP IV Bars', max: 4, help: BARS_HELP },
  {
    id: 'buddylevel',
    prefix: 'buddy',
    label: 'Buddy Level',
    max: 5,
    levels: BUDDY_LEVELS,
    leftToGame: 'The export marks a Best Buddy, not the levels below Best.',
  },
  {
    id: 'candykm',
    prefix: 'candykm',
    label: 'Buddy Candy Distance',
    min: 1,
    max: 20,
    help: 'The kilometres you walk it as your buddy for a candy: `1`, `3`, `5` or `20`.',
  },
  {
    id: 'megalevel',
    prefix: 'mega',
    label: 'Mega Level',
    max: 4,
    sparse: true,
    leftToGame: 'The export gives one Mega level however many Megas it has taken, and on some none.',
  },
  { id: 'dynamaxmoves', prefix: 'dynamax', label: 'Dynamax Moves', min: 1, max: 3, sparse: true, help: UNLOCKED_HELP },
  {
    id: 'gigantamaxmoves',
    prefix: 'gigantamax',
    label: 'Gigantamax Moves',
    min: 1,
    max: 3,
    sparse: true,
    help: UNLOCKED_HELP,
  },
  { id: 'maxmove', prefix: 'maxmove', label: 'Max Attack Level', min: 1, max: 3, sparse: true, help: MAX_MOVE_HELP },
  { id: 'maxguard', prefix: 'maxguard', label: 'Max Guard Level', min: 1, max: 3, sparse: true, help: MAX_MOVE_HELP },
  {
    id: 'maxspirit',
    prefix: 'maxspirit',
    label: 'Max Spirit Level',
    min: 1,
    max: 3,
    sparse: true,
    help: MAX_MOVE_HELP,
  },
  {
    id: 'count',
    prefix: 'count',
    label: 'Quantity',
    min: 1,
    max: 99999,
    help:
      'Counts every one you have of its species, shiny or not and in any form. To count only what a search finds, ' +
      'group by Species.',
  },
  {
    id: 'countcandy',
    prefix: 'countcandy',
    label: 'Candy',
    max: 99999,
    leftToGame: 'Needs the candy you have, which the export does not carry.',
  },
  {
    id: 'countcandyxl',
    prefix: 'countcandyxl',
    label: 'Candy XL',
    max: 99999,
    leftToGame: 'Needs the Candy XL you have, which the export does not carry.',
  },
  {
    id: 'age',
    prefix: 'age',
    label: 'Age',
    max: 99999,
    aliases: TIME_WORDS,
    help: 'Counts the days since it was caught: `0` is the last 24 hours.',
  },
  {
    id: 'distance',
    prefix: 'distance',
    label: 'Kilometres from Current Location',
    max: 40000,
    bareIsCeiling: true,
    leftToGame: 'Needs where you are in the game, which the export does not carry.',
  },
  { id: 'year', prefix: 'year', label: 'Year Caught', min: 2016, max: 2099 },
] as const satisfies readonly Range[];

export const RANGES: readonly Range[] = RANGE_TABLE;

/**
 * Whichever id the table above carries, as the union of the literals rather than `string` — the same reading
 * `router.js` takes of its own `PAGES`, and for the same reason: `SHORTCUTS` below, `spanOf` in `clauses.ts` and the
 * IV bar rows in `atoms.ts` each name a range by its id, and one misspelled there is a type error rather than a pill
 * that writes nothing or a caveat that never fires.
 *
 * Off the table before `RANGES` widens it, which is the whole of why there are two names for one list. `as const`
 * makes each row its own type, so a union of them has `min`, `suffix` and `levels` only where the row that reached it
 * did — and every reader of `RANGES` wants the one `Range` the annotation gives them.
 *
 * `satisfies` on the table rather than the annotation alone doing the checking, because an excess-property check fires
 * on a *fresh* object literal and these rows are no longer fresh by the time `RANGES` is assigned: without the clause
 * a row written `level:` for `levels` compiled, and drew number boxes for a range meant to have names.
 */
export type RangeId = (typeof RANGE_TABLE)[number]['id'];

/**
 * The phrases the game reads as a span rather than as the word they look like, each beside the range and the floor it
 * stands for. The community phrase list calls them shortcuts and lists four: `mega` for `mega0-`, `count` for
 * `count2-`, and `dynamax` and `gigantamax` for `dynamax1-` and `gigantamax1-`.
 *
 * The floor rather than the span, so the string is derived through the writer in `tree.js` wherever one is wanted and
 * nothing here can drift from what a pill of that range composes.
 *
 * Two of the four are also terms above, where the term's own word *is* the shortcut — so a typed `dynamax` arrives as
 * the term rather than as a span, both spellings asking the same thing and the term's being shorter. That leaves the
 * reading below for `mega` and `count`, and leaves all four to the caveat in `clauses.js`.
 *
 * `finds` is what the game finds, in the caveat's words, for a longer word that starts with the phrase and is swallowed
 * by it, and null for a phrase that swallows none. All four did; the list records `mega` as patched in spring 2026 and
 * the other three as remaining affected, which is what makes this a field.
 *
 * Read on the way in and never written on the way out. A reader pasting the game's own `count` gets the pill it stands
 * for, which is the courtesy `parse.js` already pays `cp3000-0`; composing one back would hand that reader a string
 * that is itself a shortcut, where the span spelled out is the one spelling nothing can swallow.
 */
export const SHORTCUTS: readonly { phrase: string; range: RangeId; from: number; finds: string | null }[] = [
  { phrase: 'mega', range: 'megalevel', from: 0, finds: null },
  { phrase: 'count', range: 'count', from: 2, finds: 'every Pokémon you have two or more of' },
  { phrase: 'dynamax', range: 'dynamaxmoves', from: 1, finds: 'every Pokémon that can Dynamax' },
  { phrase: 'gigantamax', range: 'gigantamaxmoves', from: 1, finds: 'every Pokémon that can Gigantamax' },
];

/**
 * The four shapes a span is written in, as one pattern: `100`, `100-200`, `100-` and `-200`. A match with neither bound
 * is not a span at all — a lone `-`, or the empty tail a text that is only a prefix leaves — so both readers check for
 * one before trusting the capture groups.
 *
 * One pattern because the two readers of it — `parse.js` and `optimise.js` — sit on either side of `tree.js`, which
 * writes these and reads none: `optimise.js` reads a dex pill back *through that writer*, so a copy loosened on its own
 * would silently stop recognising what the writer had just produced. What the readers do with an open end is still
 * theirs to decide, and they differ: `parse.js` leaves it open, where a span in `optimise.js` is a closed interval and
 * closes it against the dex.
 *
 * The bound after the dash sits inside the dash's own capture group, so a run of digits with no dash can only be the
 * first bound. With both bounds free to stand alone, a long run ending in anything but a digit is tried at every split
 * between them, which costs the square of its length on every render of a name pill read out of a shared link.
 */
export const SPAN = /^(\d+)?(?:(-)(\d+)?)?$/;

/**
 * Whether a catalogue entry matches the word being typed into the Search box, by its label, one of its aliases or the
 * word the game reads. The aliases cover labels this one succeeds, so typing `alolan` still finds the `Alola` term.
 *
 * The entry is passed as an object so a caller cannot forget the aliases, which few entries have.
 */
export const wanted = (
  sought: string,
  entry: { label: string; term: string; aliases?: readonly string[] },
): boolean => {
  const want = sought.trim().toLowerCase();

  if (want === '') {
    return true;
  }

  const inside = (text: string) => text.toLowerCase().includes(want);

  return inside(entry.label) || inside(entry.term) || (entry.aliases ?? []).some(inside);
};

/**
 * A number inside a range's own limits, which is the whole of what `max` above bounds.
 *
 * Three builders make a span pill — the number boxes, a fragment a stranger wrote and a typed query, which is also how
 * a built-in filter's query is read — and a pill out of any of them has to be one the others could have made.
 * Otherwise the bound changes under the reader: a typed `9hp` composed `9hp`, and the link that string wrote read back
 * as `4hp`.
 */
export const bounded = (value: number, range: Range) => Math.min(Math.max(value, range.min ?? 0), range.max);

/**
 * Each species with a legacy move, beside that move, as [p337](https://www.p337.info/pokemongo/pages/legacy-moves/)
 * listed them on 2026-11-13. A legacy move is one not even an Elite TM teaches any more, so only a Pokémon taught it
 * before then holds it. `@special` finds these and every Elite TM move besides, and the game master records what a
 * species can learn now rather than what it once could, so the list is kept by hand.
 *
 * Beldum's Struggle is the one row p337 does not list. The game master taught it Struggle
 * [on 2024-09-16](https://github.com/alexelgt/game_masters/commit/65e9bcc2d0e2410e4d7c6f3f796f2632aa8da743) and Iron
 * Head in its place
 * [the next day](https://github.com/alexelgt/game_masters/commit/7d251d5ee2eb7f841e6ab2d72e448f62e11100d0), with no
 * Elite TM move.
 *
 * `@1acid` rather than `@acid`, because the game completes a move's name: `@acid` takes in Acid Spray, which Muk learns
 * now. `@1` is the fast slot, which holds Acid and never Acid Spray.
 *
 * No form is named, the search having no way to ask for one. That costs nothing for Dialga and Palkia: the game master
 * teaches no form of either Roar of Time or Spacial Rend, by a TM, an Elite TM or a change of form, so every one that
 * holds it is legacy. `data/game-master.json` lists both on the Origin Formes only because `GRANTED` in
 * `src/core/node/templates.mts` adds what those in storage hold. But a Therian Tornadus, Thundurus or Landorus taught
 * its storm by an Elite TM shows beside the Incarnate ones that are legacy.
 */
export const LEGACY_MOVES: readonly (readonly [Pokemon, string])[] = [
  [speciesNamed('PIKACHU'), '@grass knot'],
  [speciesNamed('GRIMER'), '@1acid'],
  [speciesNamed('MUK'), '@1acid'],
  [speciesNamed('KOFFING'), '@1acid'],
  [speciesNamed('WEEZING'), '@1acid'],
  [speciesNamed('CHANSEY'), '@psybeam'],
  [speciesNamed('STARYU'), '@quick attack'],
  [speciesNamed('STARMIE'), '@quick attack'],
  [speciesNamed('PORYGON'), '@quick attack'],
  [speciesNamed('PICHU'), '@quick attack'],
  [speciesNamed('SHEDINJA'), '@bite'],
  [speciesNamed('BELDUM'), '@struggle'],
  [speciesNamed('DIALGA'), '@roar of time'],
  [speciesNamed('PALKIA'), '@spacial rend'],
  [speciesNamed('TORNADUS'), '@bleakwind storm'],
  [speciesNamed('THUNDURUS'), '@wildbolt storm'],
  [speciesNamed('LANDORUS'), '@sandsear storm'],
  [speciesNamed('PAWMI'), '@brick break'],
];

/** Each species' name as the typeahead writes it, lower case, for the built-in filters that name one. */
const NAMES = new Map(Object.entries(POKEMON).map(([constant, species]) => [species, nameOf(constant).toLowerCase()]));

/**
 * The search for every row of `LEGACY_MOVES`, said the way a reader would: each move with the species that hold it as a
 * legacy move, `(grimer,muk,koffing,weezing & @1acid)`, any one of which will do. The box draws these pairs as they
 * are, and `bySpecies` in `clauses.ts` writes them out as clauses the game takes.
 */
function legacySearch(): string {
  const byMove = new Map<string, string[]>();

  for (const [pokemon, move] of LEGACY_MOVES.toSorted(([one], [two]) => one.dex - two.dex)) {
    byMove.set(move, [...(byMove.get(move) ?? []), NAMES.get(pokemon) ?? String(pokemon.dex)]);
  }

  return [...byMove].map(([move, names]) => `(${names.join(',')} & ${move})`).join(', ');
}

/**
 * The species whose Therian Forme can still be taught the storm `LEGACY_MOVES` lists for it, by an Elite TM, so only
 * an Incarnate one holding it carries a legacy move — the over-match the search above has to accept, having no way to
 * ask for a form.
 */
const THERIAN_LEARNS = new Set(['TORNADUS', 'THUNDURUS', 'LANDORUS'].map((constant) => speciesNamed(constant).dex));

/** Each species' `LEGACY_MOVES`, by lowercased move name, the `@` and the fast-slot `1` stripped. */
const LEGACY_BY_DEX = new Map<number, Set<string>>();

for (const [{ dex }, term] of LEGACY_MOVES) {
  const moves = LEGACY_BY_DEX.get(dex) ?? new Set<string>();

  moves.add(term.replace(/^@1?/, '').toLowerCase());
  LEGACY_BY_DEX.set(dex, moves);
}

/** Whether `move`, held by a Pokémon of `dex` in `form`, is one only a Pokémon taught it before now can have. */
export const isLegacyMove = (dex: number | null, form: string | null, move: string): boolean =>
  dex !== null &&
  !(form === 'Therian' && THERIAN_LEARNS.has(dex)) &&
  (LEGACY_BY_DEX.get(dex)?.has(move.toLowerCase()) ?? false);

/**
 * The built-in filters: starting points, each a plain state the builder loads and the reader then edits, or a search
 * a reader names with `filter(…)`. The point of pressing one is to land mid-way through a query rather than to hand
 * over a finished one.
 *
 * Each earns its place by being tedious, risky or hard to find to click together. Safe to transfer rules out most kinds
 * of Pokémon worth keeping, each of which matters, and forgetting any single one of them is how a shiny ends up as
 * candy. Nundo is three spans, each set to 0 in its own pair of boxes, and Special moves rules out two moves and a
 * species, each a name typed by hand. Apex is two species and three terms that no label on the page puts together, the
 * community phrase list's own `249-250&shadow,purified&research`: `research` is what tells the Apex forms from a Shadow
 * Lugia or Ho-Oh caught in a raid. Legacy moves is a run of species each with a move of its own, a list nobody keeps in
 * their head. A start a reader could have clicked together out of two terms they can find by name saves them nothing
 * and costs every reader a button to read past, so the terms carry those.
 *
 * A species is named rather than numbered, so the pills a built-in filter lays out say what it is for: `lugia` reads as
 * the Pokémon where `249` reads as nothing. Compact writes the dex number where that is no longer.
 */
export const BUILT_IN_FILTERS: readonly BuiltInFilter[] = [
  /**
   * No search, only a way of laying every Pokémon out: a card for each way one can look, with how many there are, in
   * Pokédex order. Seven fields picked from the Group list and an order picked from another is a lot to click back
   * together each time. Its empty query is the empty search (`builtInTree` in `query.ts`).
   */
  {
    id: 'allpokemon',
    label: 'All Pokémon',
    note: 'Every Pokémon, one card for each variant, in Pokédex order.',
    query: '',
    group: ['species', 'form', 'costume', 'shiny', 'alignment', 'max', 'background'],
    sort: [{ by: 'number', reversed: false }],
  },
  {
    id: 'apex',
    label: 'Apex',
    note: 'Apex Lugia and Ho-Oh.',
    query: 'lugia,ho-oh & shadow,purified & research',
  },
  {
    id: 'legacymoves',
    label: 'Legacy moves',
    note: 'Moves you can no longer get, even with an Elite TM.',
    query: legacySearch(),
  },
  {
    id: 'nundo',
    label: 'Nundo',
    note: 'Attack, defence and HP IVs all 0.',
    query: '0attack & 0defense & 0hp',
  },

  /**
   * Most of what is worth keeping, ruled out, for a mass transfer to be run from: one bracket behind a `!`, holding a
   * term apiece for most of it and a bracketed `&` for what a Pokémon is kept only for having together.
   *
   * **High IVs.** Two IVs at 15 and the third at 11 or more is kept, and a hundo is that with all three at 15, so no
   * `4*` stands beside them. The game ignores a negation on an IV term, so `clauses.ts` sends each of the three ways
   * round, ruled out, as the bars left over: `!(4attack&4defense&3-hp)` goes out as `0-3attack,0-3defense,0-2hp`.
   * 15, 15 and 11 make 41, a 3★ at least, so a Lucky, a Purified, a Legendary or an Ultra Beast that good is kept by
   * the same groups and needs none of its own. One below that is not kept, so the note warns of the Lucky, the
   * Legendary and the Ultra Beast, and of the 96% that 15/14/14 is, the best IVs the search finds.
   *
   * **Shadows** are kept from 3★ up, `shadow & 3*` taking the 3★ and the high-IV groups the hundo.
   *
   * **A Best Buddy** and no level below it: `buddy5` is the one level the export marks, so local search settles it.
   * `clauses.ts` names the game's own failure, where a level search finds only the buddy out.
   *
   * **The only one of a species**, by Pokédex number as the game counts: `count1`. With two or more, it keeps none of
   * them, there being no search for the best of each, and it counts no form apart, so the note tells the reader to
   * check first.
   *
   * `hypertraining` finds a Pokémon only while it is in training, and `candyxl` any over level 40, powered up or not.
   *
   * `languagetag` is left to the game, the export carrying no language tag, so local search is unsure of every Pokémon
   * nothing else rules out and the Search page lists nothing for this filter. Those Pokémon cannot be caught again,
   * which is worth more than the list.
   */
  {
    id: 'transfer',
    label: 'Safe to transfer',
    note:
      'Leaves out shinies, costumes, 4 ★ and some other rare ones. It can still hold Legendary, Ultra Beast and ' +
      'Lucky Pokémon, 3 ★ up to 96% and every one you have of a species or form, so check before you transfer.',
    query: `!(${[
      'shiny',
      '(xxl,xxs)',
      'buddy5',
      'hypertraining',
      'candyxl',
      'mythical',
      '@special',
      'background',
      'costume',
      'defender',
      'gigantamax',
      'languagetag',
      'count1',
      '#',
      'favorite',
      '(shadow & 3*)',
      '((4attack&4defense&3-hp), (4attack&3-defense&4hp), (3-attack&4defense&4hp))',
    ].join(', ')})`,
  },

  /**
   * Return and Frustration are special to the game and not worth finding on their own, so they are ruled out where they
   * are the only special move there is. A Pokémon never has both, purifying a Shadow being what swaps the one for the
   * other, so any other special move is its fast move or its other charged move, and then both charged moves are.
   */
  {
    id: 'specialmoves',
    label: 'Special moves',
    note: 'Exclusive moves that cannot be learnt with regular TMs.',
    query: '@special & ((!@return & !@frustration), @1special, (@2special & @3special)) & !smeargle',
  },

  /**
   * Niantic blocks a trade when the Pokémon is Shadow, has already been traded — which takes in every Lucky, since the
   * only way to a Lucky is through a trade — or is of a species the game never trades. Those are Zygarde, Eternatus and
   * every Mythical but Meltan and Melmetal, which are named back in.
   *
   * No `!defender`, though a Pokémon in a Gym cannot be traded while it is there: a defender lifts the moment it is
   * knocked out or recalled, where the three above do not. A filter is one a reader applies and leaves on,
   * so a clause that would strike a defender out one minute and let it back in the next is a state the search should
   * not carry.
   *
   * The species were read off `isTradable` in the raw game master's `pokemonSettings`, which 22 species lack. The field
   * is also missing from seven forms of species that can be traded: Black and White Kyurem, Dusk Mane, Dawn Wings and
   * Ultra Necrozma, Crowned Sword Zacian and Crowned Shield Zamazenta. The game has no search term for any of them, so
   * they still get through. Pecharunt is a Mythical that has the field, and is not named back in while it is not in the
   * game.
   *
   * Hardcoded rather than derived: `data/game-master.json` leaves `isTradable` out, so a species Niantic makes
   * tradeable stays excluded until this string is updated.
   */
  {
    id: 'tradeable',
    label: 'Tradeable',
    note: 'Filters out most Pokémon that cannot be traded.',
    query: '!shadow & !traded & !zygarde & !eternatus & !mythical,meltan,melmetal',
  },
];

/**
 * Every range by id, for the readers that are handed one and need the range behind it: the pill writer, the pill
 * labeller, the pill renderer, the link reader, the shortcut a typed phrase stands for, the built-in filter builder,
 * `clauses.js`'s caveat patterns and the optimiser's own `dex` lookup. Each had scanned `RANGES` for itself, and no
 * lookup by id goes any other way now — which is what makes the duplicate `id` that `terms.test.js` refuses worth
 * refusing: `parse.js` walks `RANGES` in order where every reader here takes the last row of a repeated id, so two
 * rows sharing one would have a typed `hp300-` read against one row's bounds and written against another's.
 *
 * Keyed by `string` rather than by `RangeId`, since what a fragment or a typed query hands over is whatever a stranger
 * wrote.
 */
export const RANGES_BY_ID: ReadonlyMap<string, Range> = new Map(RANGES.map((range) => [range.id, range]));

/**
 * Every term by id, for the link reader and the query writer — both are handed ids and need the term behind one.
 */
export const TERMS_BY_ID: ReadonlyMap<string, Term> = new Map(
  CATEGORIES.flatMap((category) => category.terms).map((term) => [term.id, term]),
);

/**
 * What a pill holding each term says, by the term's id: its `pill` or label, after its category's `label` where the
 * category is `namedOnPill` and the text does not already hold it. All pill wording is built here, from the category's
 * one name.
 */
export const PILLS_BY_ID: ReadonlyMap<string, string> = new Map(
  CATEGORIES.flatMap(({ label: category, namedOnPill, terms }) =>
    terms.map(({ id, label, pill }) => {
      const text = pill ?? label;
      const named = namedOnPill === undefined || text.toLowerCase().includes(category.toLowerCase());

      return [id, named ? text : `${category}: ${text}`] as const;
    }),
  ),
);

/**
 * Every term's id by the text the game reads it as, for the query reader and the optimiser. The game tells no term from
 * the same word typed, so a typed `dark` is the Dark type, and so is a name pill holding it. A term's `spellings` are
 * keys here beside its `term`, the game reading `favourite` as it reads `favorite`.
 */
export const IDS_BY_TERM: ReadonlyMap<string, string> = new Map(
  CATEGORIES.flatMap((category) => category.terms).flatMap((term) =>
    [term.term, ...(term.spellings ?? [])].map((text) => [text, term.id] as const),
  ),
);

/**
 * The words the site uses for what in-game search calls something else, each with the game's own: a Pokémon's details
 * say "Genderless" and "Defence". They are kept apart from a term's `spellings`, as no source says that the game takes
 * either, so only the Search box reads them, and it writes the game's word.
 *
 * `defence` has to be as long as `defense`, since `complete.ts` finds where an atom's value starts by the length of the
 * atom's name.
 */
export const SITE_WORDS: ReadonlyMap<string, string> = new Map([
  ['genderless', 'genderunknown'],
  ['defence', 'defense'],
]);

/**
 * The move slots the game numbers after an `@`, and what each holds: the rows the completions offer for a move in one
 * slot, and the name a pill holding one gives it.
 */
export const SLOTS: readonly (readonly [string, string])[] = [
  ['1', 'Fast Move'],
  ['2', 'First Charged Move'],
  ['3', 'Second Charged Move'],
  ['4', 'Plus Move'],
];

const SLOT_NAMES = new Map(SLOTS);

/** What the two other marks typed in front of the reader's own text ask for: a tag, and a species with its family. */
const MARKS = new Map([
  ['#', 'Tag'],
  ['+', 'Family'],
]);

/**
 * What a pill holding the reader's own text says: the text, after what its mark asks for in words where it opens with
 * one, as `PILLS_BY_ID` names a term's category. A pill reading `@1acid` leans on the reader knowing `@1` is the fast
 * slot, where `Fast Move: acid` says so; `@hydro pump` is `Move: hydro pump`, `#keepers` is `Tag: keepers` and
 * `+eevee` is `Family: eevee`. What follows the mark is the reader's own, so it stays as typed.
 *
 * Text the game reads as a term is that term, as `judge.ts` has it: a link can carry `@fire` as a name rather than
 * the term, and the pill says `Move type: Fire`, the term's own, rather than call it a move. Digits alone after an
 * `@` are left as they are, the game reading `@14` as the dex number 4 (`judge.ts`), which is no move. So is a mark
 * with nothing after it, which asks for nothing yet.
 */
export function pillForName(text: string): string {
  const typed = text.trim();
  const term = IDS_BY_TERM.get(typed.toLowerCase());

  if (term !== undefined) {
    return PILLS_BY_ID.get(term) ?? text;
  }

  const [, slot = '', move = ''] = /^@([1-4]?)(.*)$/.exec(typed) ?? [];

  if (/\D/.test(move.trim())) {
    return `${SLOT_NAMES.get(slot) ?? 'Move'}: ${move.trim()}`;
  }

  const mark = MARKS.get(typed.charAt(0));
  const rest = typed.slice(1).trim();

  return mark === undefined || rest === '' ? text : `${mark}: ${rest}`;
}
