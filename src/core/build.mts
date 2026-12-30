/**
 * What a form comes to with an IV spread, worked out from the game master: the build it makes under a CP cap, where
 * that ranks among every spread, and what powering a Pokémon up costs. Nothing here is read from the game.
 */

import { cpOf, MAX_LEVEL, MAX_POWERED, type Form, type GameData, type IVs, type PowerUpCosts } from './game-master.mts';

/** A form at one level with one IV spread, and the stats that follow: attack and defense unrounded, HP as shown. */
export interface Build {
  iv: IVs;
  level: number;
  cp: number;
  attack: number;
  defense: number;
  hp: number;
}

/** `form` with `iv` at the highest level, up to `most`, that shows no more than `cp`, or null where none is so low. */
export function buildUnder(
  data: Pick<GameData, 'cpm'>,
  form: Form,
  iv: IVs,
  cp: number,
  most = MAX_LEVEL,
): Build | null {
  const fit = data.cpm.findLast(([at, cpm]) => at <= most && cpOf(form, iv, cpm) <= cp);

  if (!fit) {
    return null;
  }

  const [level, multiplier] = fit;

  return {
    iv,
    level,
    cp: cpOf(form, iv, multiplier),
    attack: (form.attack + iv.attack) * multiplier,
    defense: (form.defense + iv.defense) * multiplier,
    hp: Math.max(10, Math.floor((form.stamina + iv.stamina) * multiplier)),
  };
}

/** What builds are ranked by, multiplied in PvPoke's order, so that two it finds level are level here too. */
export const statProduct = ({ attack, defense, hp }: Build) => hp * attack * defense;

/** Every IV there is, best first. */
const IV = Array.from({ length: 16 }, (_, index) => 15 - index);

/** How many IV spreads a form has. */
export const SPREADS = IV.length ** 3;

/**
 * Where `iv` ranks among every IV spread of `form` in a league capped at `cap`, `Infinity` for no cap, and the build it
 * makes there, or null where even level 1 is over the cap. Each spread is as `buildUnder` builds it at up to level 50,
 * so none has a best buddy's boost, and rank 1 has the greatest attack × defense × HP.
 *
 * As PvPoke's `getIVRank` has it (`src/js/pokemon/Pokemon.js`), which puts the one of two level spreads with more HP
 * first, then more defense. Its CP multipliers have more decimals than the game master's, so the two can be a few
 * places apart where spreads are all but level. It also leaves out the low IVs a legendary or an untradeable Pokémon is
 * hardly ever found with, where every spread counts here, so one of those can rank lower here.
 */
export function rankIn(data: Pick<GameData, 'cpm'>, form: Form, iv: IVs, cap: number) {
  const build = buildUnder(data, form, iv, cap, MAX_POWERED);

  if (build === null) {
    return null;
  }

  const product = statProduct(build);
  let rank = 1;
  let passed = false;

  for (const stamina of IV) {
    for (const defense of IV) {
      for (const attack of IV) {
        if (stamina === iv.stamina && defense === iv.defense && attack === iv.attack) {
          passed = true;
          continue;
        }

        const other = buildUnder(data, form, { attack, defense, stamina }, cap, MAX_POWERED);
        const theirs = other === null ? 0 : statProduct(other);

        if (theirs > product || (theirs === product && !passed)) {
          rank++;
        }
      }
    }
  }

  return { rank, build };
}

/** The Stardust, Candy and Candy XL some power-ups cost between them. */
export type Cost = Record<keyof PowerUpCosts, number>;

/** What sets the price of powering a Pokémon up, beside its level: its species, by dex number, and its kind. */
export interface Payer {
  dex: number;
  shadow: boolean;
  purified: boolean;
  lucky: boolean;
}

/**
 * What powering a Pokémon up from level `from` to `to` costs, `from` being its level without a best buddy's boost.
 *
 * Each power-up is half a level, and the game rounds what each costs up to a whole number: from 40 to 50 a shadow's
 * Candy XL comes to 360 and a purified one's to 272, where 1.2 and 0.9 of the usual 296 would be 355.2 and 266.4.
 */
export function costBetween({ powerUps }: Pick<GameData, 'powerUps'>, payer: Payer, from: number, to: number): Cost {
  const costs = powerUps.species[payer.dex] ?? powerUps;
  const kind = payer.shadow ? powerUps.shadow : payer.purified ? powerUps.purified : { stardust: 1, candy: 1 };
  const total: Cost = { stardust: 0, candy: 0, candyXl: 0 };

  // Less than a thousandth is 0.9 or 1.2 of a price falling short of being exact, not a part of one to round up.
  const charged = (price: number | undefined, multiple: number) => Math.ceil((price ?? 0) * multiple - 0.001);

  for (let level = from; level < to; level += 0.5) {
    const at = Math.floor(level) - 1;

    total.stardust += charged(costs.stardust[at], kind.stardust * (payer.lucky ? powerUps.lucky : 1));
    total.candy += charged(costs.candy[at], kind.candy);
    total.candyXl += charged(costs.candyXl[at], kind.candy);
  }

  return total;
}
