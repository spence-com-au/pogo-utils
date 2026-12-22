/**
 * What `pnpm shot` takes, worked out before a browser opens: the address of each shot and the file it lands in. Apart
 * from the script so a test can read it without serving anything.
 */

import { HOME, PAGES } from '../../page-table.ts';

/** Where `master` is deployed, which is where a _before_ shot is taken. */
export const DEPLOYED = 'https://spence.com.au/pogo-utils/';

/** Whether a shot shows `master` as deployed or the branch as built. */
export type State = 'before' | 'after';

/**
 * The two widths a pull request shows, each at the height of a screen of its kind. The phone is a recent iPhone's
 * width, which is where the layout's narrow rules take over.
 */
export const SIZES = {
  desktop: { width: 1280, height: 800, mobile: false },
  phone: { width: 390, height: 844, mobile: true },
} as const;

export type Size = keyof typeof SIZES;

/**
 * The locale and zone every shot is taken in. A headless browser is otherwise en-US and the machine's zone, so a date
 * reads `Sep 13, 2020` in one shot and `13 Sept 2020` in the other and the pair shows a change nobody made.
 */
export const LOCALE = 'en-AU';
export const ZONE = 'Australia/Sydney';

export interface Shot {
  size: Size;
  url: string;
  file: string;
}

/**
 * The address of a fragment route on the site at `base`. `route` is the fragment with or without its `#/`, so both
 * `search` and `#/pokedex?q=pika` are taken. An unknown page is refused here rather than shot, since the site would
 * quietly draw the Events page in its place.
 */
export function urlOf(base: string, route: string): string {
  const path = route.replace(/^#?\/?/, '') || HOME;
  const page = path.split('?')[0] ?? '';

  if (!PAGES.some(({ name }) => name === page)) {
    throw new Error(`no page is called ${JSON.stringify(page)}`);
  }

  return new URL(`#/${path}`, base).href;
}

/**
 * The file a shot is written to: `search-before-phone.png`, `-dark` added for a dark one. The state is in the name so
 * the two halves of a pair never write over each other, and the name is held to letters, digits and dashes so it
 * cannot climb out of the directory it is joined to.
 */
export function fileOf(name: string, state: State, size: Size, dark = false): string {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(name)) {
    throw new Error(`a name is letters, digits and dashes, not ${JSON.stringify(name)}`);
  }

  return `${name}-${state}-${size}${dark ? '-dark' : ''}.png`;
}

/**
 * The button that folds and opens the panel `--open` names, as the fold button every folding panel has controls its
 * `<panel>Body`. The name is held to a word, since it goes into a selector a quote would break out of; whether the page
 * has such a panel is only known once it is drawn.
 */
export function foldOf(panel: string): string {
  if (!/^[a-z][a-z0-9-]*$/i.test(panel)) {
    throw new Error(`a panel is named in letters, digits and dashes, not ${JSON.stringify(panel)}`);
  }

  return `button.fold[aria-controls="${panel}Body"]`;
}

/** Every shot one run takes, a desktop and a phone of one route. `name` defaults to the route's page. */
export function plan({
  base,
  route,
  name,
  state,
  dark = false,
}: {
  base: string;
  route: string;
  name?: string;
  state: State;
  dark?: boolean;
}): Shot[] {
  const url = urlOf(base, route);
  const called = name ?? new URL(url).hash.slice(2).split('?')[0] ?? HOME;

  return (Object.keys(SIZES) as Size[]).map((size) => ({ size, url, file: fileOf(called, state, size, dark) }));
}
