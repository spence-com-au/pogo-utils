/**
 * What the reader can change about the Default strategy: the tag each rule puts on, whether it makes a favourite as
 * well, and how many of each variant to keep for trade.
 */

import { REMOTE_TRADE } from '../inventory/snapshot.mts';

/**
 * What a rule's tag says of a Pokémon. A `keep` tag is a reason to hold on to it, so it is neither offered for trade
 * nor listed for transfer. A `label` says only what it is, as `Shadow` does, and is no such reason.
 */
export type Kind = 'keep' | 'label' | 'trade';

/** The rules, in the order their tags are listed in a plan, each with the tag it has until the reader names another. */
export const RULES = {
  perfect: { kind: 'keep', tag: 'Hundo' },
  livingShiny: { kind: 'keep', tag: 'Living Shiny' },
  livingCostume: { kind: 'keep', tag: 'Living Costume' },
  livingBackground: { kind: 'keep', tag: 'Living Background' },
  maxLevel: { kind: 'keep', tag: 'Max Level' },
  bestBuddy: { kind: 'keep', tag: 'Best Buddy' },
  reserved: { kind: 'keep', tag: 'Reserved' },
  trade: { kind: 'trade', tag: REMOTE_TRADE },
  shadow: { kind: 'label', tag: 'Shadow' },
  purified: { kind: 'label', tag: 'Purified' },
  dynamax: { kind: 'label', tag: 'Dynamax' },
  gigantamax: { kind: 'label', tag: 'Gigantamax' },
} as const satisfies Record<string, { kind: Kind; tag: string }>;

export type RuleId = keyof typeof RULES;

export const RULE_IDS = Object.keys(RULES) as RuleId[];

/**
 * The rules that can make a favourite: every one with a `keep` tag but `reserved`, which is the reader's to put on and
 * says nothing of what else to do.
 */
export type FavouriteRuleId =
  'perfect' | 'livingShiny' | 'livingCostume' | 'livingBackground' | 'maxLevel' | 'bestBuddy';

export interface Settings {
  favourites: Readonly<Record<FavouriteRuleId, boolean>>;

  /** Each rule's tag. A blank one turns the rule off. */
  tags: Readonly<Record<RuleId, string>>;

  /** How many of each variant to keep for trade, by its trade value. */
  quantities: Readonly<Record<'high' | 'medium' | 'low', number>>;
}

export const DEFAULTS: Settings = {
  tags: Object.fromEntries(RULE_IDS.map((id) => [id, RULES[id].tag])) as Record<RuleId, string>,

  favourites: {
    perfect: true,
    livingShiny: true,
    livingCostume: true,
    livingBackground: true,
    maxLevel: true,
    bestBuddy: true,
  },

  quantities: { high: 5, medium: 3, low: 1 },
};
