/**
 * Thrown by a save whose search the game kept but did not name: it is one of the game's favourites from then on, so a
 * send has to count it. Not in `saved.mts`, so the page can tell it from other errors without loading the walk.
 */
export class Unnamed extends Error {}
