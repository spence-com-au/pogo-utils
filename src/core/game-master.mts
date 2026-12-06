/**
 * What the game itself knows about every species, form and move, from its decoded game master and English string table.
 *
 * The screen says a Pokémon's form only by implication, but it follows from numbers that are shown: HP is a pure
 * function of the base stamina, the stamina IV and the level's CP multiplier, so given PGSharp's overlay a form is
 * whichever base stats reproduce the HP. That separates only forms differing in stamina, where CP would also catch a
 * difference in Attack or Defense — but CP is the one number that does not survive OCR, and read wrongly it rules out
 * the right form rather than merely failing to choose. Types carry most of the rest, and what is left is an
 * alternative to report rather than one to pick.
 *
 * The tables and the arithmetic over them, which a browser runs as readily as Node. Where the tables come from is
 * `node/download.mts` for the CLIs and the vended `data/game-master.json` for the corpus and the pages.
 */

import { fold } from './ocr.mts';

/** The four bands the game records, each of which `src/search/terms.ts` has a search for. */
export type Size = 'XXL' | 'XL' | 'XS' | 'XXS';

export interface Form {
  dex: number;
  species: string;
  costume: boolean;
  types: string[];
  attack: number;
  defense: number;
  stamina: number;

  /**
   * Where the game draws the line between one size band and the next, in metres: the six `sizeSettings` bounds from
   * XXS's floor to XXL's ceiling, which `fitsHeight` reads. Null for the forms the game master gives none.
   */
  heights: readonly [number, number, number, number, number, number] | null;

  /** `Alola`, `Paldea Aqua`, or null for the ordinary form, as the overlay spells it. */
  form: string | null;

  /**
   * The file `pogo_assets` holds this form's artwork under, or null where it holds none — the only thing that
   * separates forms whose stats and types are identical.
   *
   * A null is a statement about the game rather than a gap in the data: the game master lists every form Niantic's
   * data knows where the directory holds the ones the game draws, so a form with no icon is one no artwork could ever
   * have narrowed.
   */
  icon: string | null;

  /**
   * The same artwork in the shiny colouring, or null where `pogo_assets` holds none — the three Copy 2019 clones of the
   * Kanto starters, which no shiny was ever drawn for. A form is matched against both, a shiny's colours being as far
   * from the ordinary icon as another form's are.
   */
  shiny: string | null;

  /**
   * Every move this form can hold: the ordinary pools, the elite ones a legacy Pokémon may carry, Rayquaza's
   * untradeable Dragon Ascent, the Frustration and Return a shadow or purified one has, and what a change into the form
   * hands over, as Black Kyurem's Freeze Shock, or a grant kept by hand where the game master records no change, as
   * Origin Forme Palkia's Spacial Rend. Reading a move against this rather than all 329 is the difference between
   * choosing among three and among hundreds.
   */
  moves: readonly Move[];

  /**
   * The candy each of this form's evolutions costs, which the detail screen's `EVOLVE` row prints and which is all that
   * separates Sinistea's Phony form, at 50, from its Antique one, at 400. Empty where the game master records none — a
   * statement about the game master rather than the screen: a costumed Pikachu has no branch of its own and its screen
   * still offers to evolve it for 50.
   */
  evolveCandy: readonly number[];

  /**
   * The family this form's species sits in, which every form and species in an evolutionary line shares: `FAMILY_EEVEE`
   * for Eevee and every Eeveelution, every costume Eevee wears and every regional Jolteon. This is what the game's
   * `+<name>` phrase picks out — `+eevee` finds nine species in all — so it is the id the game master gives and not
   * the species' own.
   */
  family: string;

  /**
   * Every branch this form could evolve into, each with the target species and what settles the evolution: an item to
   * use, a trade that costs nothing to evolve after, and a buddy task the game gates it behind. Empty for a form the
   * game master records no branch for — a terminal evolution, as Vaporeon, and the costumed forms a species has no
   * branch of its own for.
   */
  evolutions: readonly Evolution[];

  /**
   * Whether the game hands this form out only as a shadow, which purifying one keeps: Lugia's and Ho-Oh's Apex forms,
   * `LUGIA_S` and `HO_OH_S`, from the Apex event. They share every number the ordinary form has, so a Pokémon that is
   * neither shadow nor purified is the one thing that can rule them out.
   */
  shadowOnly: boolean;

  /**
   * The charged move a Mega holds beside the two it was taught, which it always has: Mega Mewtwo Y's Future Sight+, the
   * game drawing it a third button. Absent on every other form, and on the 44 Megas the game master gives none.
   */
  megaMove?: string;

  /**
   * Whether the species takes this form only in battle, as Minior's Meteor shell and Aegislash's Blade: what a change
   * of form mid-battle turns it into. The Pokédex draws one apart from the rest, under `BATTLE-ONLY FORM`. Absent on
   * every other form.
   */
  battleOnly?: true;

  /**
   * Whether the form has no gender, as Porygon and Mew: the Pokédex draws it an empty ring where every other draws ♂,
   * ♀ or both. Absent on every other form, and on every Mega, which nothing reads it of.
   */
  genderless?: true;
}

export interface Move {
  name: string;
  fast: boolean;
}

/**
 * One branch a form could evolve into, named by the target species: Slowpoke's Slowbro or Slowking, Eevee's eight. The
 * game master records the requirement the game puts between a Pokémon and the branch — an item, a trade or a buddy
 * task — and these three carry it, each the one thing that answers an Evolution term.
 */
export interface Evolution {
  /** The target species' name, as `Form.species` spells it: `Slowking`, `Gengar`, `Espeon`. */
  species: string;

  /** Whether an evolution item is needed, as Slowking needs a King's Rock. */
  item: boolean;

  /** Whether the game frees the evolution of its candy cost once the Pokémon has been traded, as Haunter to Gengar. */
  trade: boolean;

  /** Whether a buddy task gates the evolution, as Eevee's Espeon and Umbreon are. */
  quest: boolean;
}

/**
 * A costume the game draws a species in, which the `costume` column names. Two kinds, one list: the game master's own
 * `isCostume` forms, whose artwork is `pm25.fGOFEST_2026_CAP_RED.icon.png`, and the older costumes the game master has
 * no form for at all and `pogo_assets` draws as `pm25.cHOLIDAY_2016.icon.png` — Pikachu's Santa hat, Ash's cap and 32
 * more of its own. Neither shows in the Pokédex, which is what keeps them out of `form`.
 */
export interface Costume {
  dex: number;

  /** `Gofest 2026 Cap Red` for a form, as `Form.form` spells it; `Holiday 2016` for one the game master lacks. */
  name: string;

  icon: string;
  shiny: string | null;
}

/** A move as trainer battles have it, which is not as raids do: Aqua Tail is 55 power here and 50 there. */
export interface CombatMove {
  type: string;
  power: number;

  /** What the move does to its user's energy: what a fast move gains, and what a charged move costs, as a negative. */
  energy: number;

  /**
   * How many half-second turns a fast move takes, from one to five: the game master's `durationTurns`, which counts the
   * turns after the first and is left out where there are none. A charged move is 1, its time being the minigame's.
   */
  turns: number;

  /** The stat stages the move changes, and the chance it does: the game master's `buffs`. Absent where it changes none. */
  buffs?: Buffs;
}

/**
 * Stat stages a move moves, from −4 to +4, on its user (`own`) and on its target (`their`), each left out where it
 * stays put, and the chance that all of them happen at once: Ancient Power raises both of its user's by 1 a tenth of
 * the time, Close Combat drops its user's defense by 2 every time.
 */
export interface Buffs {
  chance: number;
  ownAttack?: number;
  ownDefense?: number;
  theirAttack?: number;
  theirDefense?: number;
}

/** Level 51 is a best buddy's; nothing is ever higher. */
export const MAX_LEVEL = 51;

export interface GameData {
  forms: Form[];
  costumes: Costume[];
  moves: Move[];
  species: string[];
  types: string[];

  /**
   * Every move's name by the number the game names it, which is what PGSharp's export names a Pokémon's moves by: the
   * `V0219_MOVE_QUICK_ATTACK` template's number against `Quick Attack`. A table of its own rather than a field on
   * `Move`, which the form pools repeat thousands of times over in the vended copy. Only `pnpm inventory scan`, turning
   * the export into rows, reads it.
   */
  moveNumbers: Record<number, string>;

  /**
   * Every Mega Evolution and Primal Reversion, each a form of its own and named as the game names it, `Mega Mewtwo Y`
   * and `Primal Kyogre`: its own stats and types, its base form's moves and its `megaMove`. Apart from `forms`, which
   * `pnpm inventory` identifies a Pokémon in storage against and has never been checked against a Mega; a trainer
   * battle fields them, in `Master League: Mega`.
   */
  megas: Form[];

  /** Every level from 1 to `MAX_LEVEL` in half steps, against its CP multiplier. */
  cpm: [number, number][];

  /**
   * Every move's trainer-battle numbers, by its name. A table of its own rather than fields on `Move`, which the form
   * pools repeat 10,000 times over in the vended copy.
   */
  combat: Record<string, CombatMove>;

  /** What a move of the first type multiplies its damage by against a Pokémon of the second, by type name. */
  effectiveness: Record<string, Record<string, number>>;

  /**
   * The stardust a power-up costs, by whole level from 1, and what a shadow's, a purified Pokémon's and a lucky one's
   * cost is that times.
   */
  powerUp: { stardust: number[]; shadow: number; purified: number; lucky: number };
}

export interface IVs {
  attack: number;
  defense: number;
  stamina: number;
}

/**
 * The CP the game shows, which the scanner works out rather than reads: CP is white over the artwork and the one number
 * on the detail screen that does not survive OCR, coming back as `ce1385` on one species and as nothing at all on
 * another, where the overlay hands over the level and the IVs that determine it exactly. Derived it also agrees with
 * the screen where reading it did not — 635 for a level 31 Shroomish at 10/7/10, against a `CP 635` that read as null.
 */
export function cpOf(form: Form, iv: IVs, multiplier: number): number {
  const a = form.attack + iv.attack;
  const d = form.defense + iv.defense;
  const s = form.stamina + iv.stamina;

  return Math.max(10, Math.floor((a * Math.sqrt(d) * Math.sqrt(s) * multiplier * multiplier) / 10));
}

/** What a move of `type` multiplies its damage by against a Pokémon of the `defender`'s types. */
export function effectiveness(data: Pick<GameData, 'effectiveness'>, type: string, defender: readonly string[]) {
  return defender.reduce((product, against) => product * (data.effectiveness[type]?.[against] ?? 1), 1);
}

/** The CP multiplier for a level, or null where nothing is at that level — the half steps stop at 51. */
export function multiplierOf(data: GameData, level: number): number | null {
  return data.cpm.find(([l]) => l === level)?.[1] ?? null;
}

export function hpOf(form: Form, iv: IVs, multiplier: number): number {
  return Math.max(10, Math.floor((form.stamina + iv.stamina) * multiplier));
}

/**
 * Every level at which this form with these IVs shows exactly this maximum HP. Usually a handful of adjacent half
 * levels rather than one, since `hpOf` floors and neighbouring multipliers are close enough to land on the same
 * integer; the level the overlay states is what picks among them.
 */
export function levelsOf(data: GameData, form: Form, iv: IVs, hp: number): number[] {
  return data.cpm.filter(([, m]) => hpOf(form, iv, m) === hp).map(([level]) => level);
}

/** The bands `Form.heights` bounds, smallest first, with no badge for the middle one. */
export const BANDS = ['XXS', 'XS', null, 'XL', 'XXL'] as const;

/**
 * Which of `BANDS` a height falls in by the form's bounds: 2, the middle band, is the ordinary size, which draws no
 * badge. -1 where the height is outside every band or the form has no bounds. A height on an edge goes to the smaller
 * band.
 */
export function bandOf(form: Form, height: number): number {
  const heights = form.heights;

  if (!heights) {
    return -1;
  }

  return BANDS.findIndex((_, index) => {
    const low = heights[index];
    const high = heights[index + 1];

    return low !== undefined && high !== undefined && height >= low && height <= high;
  });
}

/**
 * How far the printed height can be from the one the game banded, which prints to the centimetre and rounds rather than
 * truncating: `smoliv.png` reads 0.15m under an XXS badge, Smoliv's XXS band being 0.147 to 0.15, which truncated
 * would print as 0.14.
 */
const PRINTED = 0.005;

/**
 * Whether a form can be this tall and wear this badge, `null` being no badge and so the middle band. A band is
 * `heights[i]` to `heights[i + 1]`: Pikachu's 0.196, 0.2, 0.3, 0.5, 0.6 and 0.7 are 0.49, 0.5, 0.75, 1.25, 1.5 and
 * 1.75 times its 0.4m. Every badged form sits in the band its badge names, and each of the five measured in no other
 * but `smoliv.png`, on the edge of XXS and XS. An edge is taken as belonging to
 * both bands it divides, which side the game puts it on being unmeasured.
 *
 * True for a form the game master gives no bands, which no height can rule out.
 */
export function fitsHeight(form: Form, height: number, size: Size | null): boolean {
  const band = BANDS.indexOf(size);
  const low = form.heights?.[band];
  const high = form.heights?.[band + 1];

  return low === undefined || high === undefined || (height >= low - PRINTED && height <= high + PRINTED);
}

/**
 * Whether a form can be this tall whatever badge it wears, from XXS's floor to XXL's ceiling: what a height is held to
 * where the badge over it may have been missed. True for a form the game master gives no bands.
 */
export const fitsAnyBand = (form: Form, height: number) => BANDS.some((size) => fitsHeight(form, height, size));

/**
 * Levenshtein distance over folded text, so case, accents and OCR's stray punctuation cost nothing. `within` measures
 * `a` against the nearest stretch of `b` rather than all of it, which costs nothing for what it leaves off either end:
 * `TIVE` is no distance within SUPER EFFECTIVE.
 *
 * An `m` for an `rn` is one edit rather than two, the font's `r` and `n` running together: the Pixel 8 Pro's HUD reads
 * Xerneas as `Xemeas`, which at two edits is too far from any species for its six letters.
 */
export function distance(a: string, b: string, within = false): number {
  const s = fold(a).replaceAll(' ', '');
  const t = fold(b).replaceAll(' ', '');
  let before: number[] = [];
  let previous = Array.from({ length: t.length + 1 }, (_, i) => (within ? 0 : i));

  for (let i = 1; i <= s.length; i++) {
    const current = [i];

    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      const merged =
        s[i - 1] === 'm' && t.slice(j - 2, j) === 'rn'
          ? (previous[j - 2] ?? Infinity) + 1
          : t[j - 1] === 'm' && s.slice(i - 2, i) === 'rn'
            ? (before[j - 1] ?? Infinity) + 1
            : Infinity;

      current.push(Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, (previous[j - 1] ?? 0) + cost, merged));
    }

    before = previous;
    previous = current;
  }

  return within ? Math.min(...previous) : (previous[t.length] ?? 0);
}

/**
 * The candidate nearest to what OCR read, if it is near enough to be a misreading rather than a different word: a
 * quarter of the length, so `Pikachv` is Pikachu and `Sparky` is not Sparkling anything.
 */
export function closest<T>(text: string, candidates: readonly T[], name: (c: T) => string, slack = 0.25): T | null {
  const length = fold(text).replaceAll(' ', '').length;

  if (length < 3) {
    return null;
  }

  let best: T | null = null;
  let bestDistance = Infinity;

  for (const candidate of candidates) {
    const d = distance(text, name(candidate));

    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }

  return bestDistance <= Math.max(1, Math.floor(length * slack)) ? best : null;
}
