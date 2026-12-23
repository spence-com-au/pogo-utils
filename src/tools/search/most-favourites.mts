/**
 * The most favourites the game keeps: holding a recent search with twelve saved on a Pixel 8 Pro toasts "You have too
 * many search queries favorited" and saves nothing. Not in `saved.mts`, so `src/search/send.ts` can refuse a send past
 * it without the page loading the walk.
 */
export const MOST_FAVOURITES = 12;
