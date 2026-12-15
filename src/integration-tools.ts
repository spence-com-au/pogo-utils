/**
 * The Integrations page's tools, and which of them it opens on. Apart from the page so a test can read this without
 * loading the page.
 */

import { KEY_PREFIX } from './storage-namespace.js';
import { loadChoice, storeChoice } from './stored-choice.js';
import type { Tab } from './tabs.js';

/** The tools, in tab order, which is alphabetical by label. */
export const TOOLS = [
  { id: 'coin-bag', label: 'Coin Bag' },
  { id: 'livepokemap', label: 'Live PokeMap' },
  { id: 'pgsharp', label: 'PGSharp' },
] as const satisfies readonly Tab<string>[];

export type Tool = (typeof TOOLS)[number]['id'];

/** The tab the reader last picked. One a link opened is not kept, as the Events page does not keep a link's view. */
export const TOOL_KEY = `${KEY_PREFIX}integrations:tab`;

const isTool = (value: unknown): value is Tool => TOOLS.some(({ id }) => id === value);

/**
 * The tool a query names. One that names none, or one that is not here, opens the tab last picked, or no tab, as null,
 * before the first pick.
 */
export function toolOf(query: string): Tool | null {
  const named = new URLSearchParams(query).get('tab');

  return isTool(named) ? named : loadChoice(TOOL_KEY, isTool);
}

/** Keeps the tab picked for the next visit. */
export const storeTool = (tool: Tool) => storeChoice(TOOL_KEY, tool);
