/** The results of the Search page as the page draws them, for a test of what they do with a search and an export. */

import { h, type ComponentProps } from 'preact';

import { useInventory } from '../inventory-store.js';
import { useFound } from '../pages/search-hooks.js';
import { Results as Drawn } from '../pages/search-results.js';

type Props = ComponentProps<typeof Drawn>;

export function Results(props: Omit<Props, keyof ReturnType<typeof useFound>>) {
  return h(Drawn, { ...props, ...useFound(props.tree, props.filters, useInventory().rows, props.judge) });
}
