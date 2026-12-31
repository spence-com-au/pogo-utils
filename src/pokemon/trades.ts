/**
 * Which species can be traded, for the Search page's Tradeable filter, the Pokédex's Lucky tiles and the Remote Trades
 * Organise offers.
 */

/**
 * The species the game never trades, beside the Mythicals, each as its search term. Read off `isTradable` in the raw
 * game master's `pokemonSettings`, which 22 species lack, and hardcoded rather than derived: `data/game-master.json`
 * leaves the field out, so a species Niantic makes tradeable stays here until it is taken out by hand.
 */
export const NEVER_TRADED: readonly string[] = ['zygarde', 'eternatus'];

/**
 * The Mythicals it does trade, kept as `NEVER_TRADED` is. Pecharunt has the field too, and is not here while it is not
 * in the game.
 */
export const TRADED_MYTHICALS: readonly string[] = ['meltan', 'melmetal'];
