/**
 * Orders by code unit rather than through `localeCompare`, whose collation varies with the ICU build — a runner on a
 * different Node would reorder a committed file having changed nothing in it.
 */
export const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
