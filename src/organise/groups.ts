/**
 * An organise plan as the page lists it: groups of Pokémon that each want one thing done, under the headings they are
 * worked through by.
 */

import type { Row } from '../inventory/snapshot.mts';
import type { Plan, TagChange } from './default-strategy.js';

/** What doing a group changes in the game: a `tag`, or the star where it names none, put `on` its Pokémon or off. */
interface Change {
  on: boolean;
  tag?: string;
}

/** Pokémon that want one thing done. */
export interface Group {
  title: string;
  rows: readonly Row[];

  /** What it is ticked off by, the same for as long as it asks for the same thing. */
  key: string;

  /** What the page says of it beyond the title and its heading. */
  help?: string;

  /** What doing it changes, where it is not the reader's to decide. */
  change?: Change;
}

export interface Section {
  title: string;
  help?: string;
  groups: readonly Group[];
}

const tagged = (on: boolean, changes: readonly TagChange[]): Group[] =>
  changes.map(({ tag, rows }) => ({ key: `${on ? 'add' : 'remove'} ${tag}`, title: tag, rows, change: { on, tag } }));

/** The groups to work through, in order, less those with no Pokémon and the headings that leaves with no group. */
export const sectionsOf = (plan: Plan): Section[] =>
  [
    { title: 'Remove tags', help: 'Take each tag off its Pokémon.', groups: tagged(false, plan.remove) },
    { title: 'Add tags', help: 'Put each tag on its Pokémon.', groups: tagged(true, plan.add) },
    {
      title: 'Favourites',
      groups: [
        { key: 'favourite', title: 'Add to favourites', rows: plan.favourite, change: { on: true } },
        { key: 'unfavourite', title: 'Remove from favourites', rows: plan.unfavourite, change: { on: false } },
      ],
    },
    {
      title: 'Reserved',
      groups: [
        { key: 'name', title: 'Add a nickname', help: 'Name each after the trainer it is for.', rows: plan.name },
      ],
    },
    {
      title: 'For you to decide',
      help: 'Keep or transfer these, or trade the ones you can.',
      groups: [
        {
          key: 'spare',
          title: 'Spare 100%s',
          help: 'You have one as good or better of the same form, and you do not need several for raids or battles.',
          rows: plan.sparePerfect,
        },
        {
          key: 'unvalued',
          title: 'No trade value set',
          help: 'These are rare, but the site has no trade value for them.',
          rows: plan.unvalued,
        },
      ],
    },
  ]
    .map((section: Section) => ({ ...section, groups: section.groups.filter(({ rows }) => rows.length > 0) }))
    .filter(({ groups }) => groups.length > 0);

/** `plan` with only the Pokémon that `isShown` picks, and only the tags to create that go on any of those. */
export function narrowed(plan: Plan, isShown: (row: Row) => boolean): Plan {
  const only = (rows: readonly Row[]) => rows.filter(isShown);
  const changes = (all: readonly TagChange[]) =>
    all.map(({ tag, rows }) => ({ tag, rows: only(rows) })).filter(({ rows }) => rows.length > 0);

  const add = changes(plan.add);

  return {
    trades: plan.trades,
    add,
    remove: changes(plan.remove),
    create: plan.create.filter((created) => add.some(({ tag }) => tag === created)),
    favourite: only(plan.favourite),
    unfavourite: only(plan.unfavourite),
    name: only(plan.name),
    sparePerfect: only(plan.sparePerfect),
    unvalued: only(plan.unvalued),
    tooNew: plan.tooNew.filter(({ row }) => isShown(row)),
    transfer: only(plan.transfer),
    leftAlone: only(plan.leftAlone),
    unknown: only(plan.unknown),
  };
}

/** What could be transferred, which is a list of what no rule keeps rather than something to do. */
export const transferOf = ({ transfer }: Plan): Group => ({
  key: 'transfer',
  title: 'Could be transferred',
  rows: transfer,
});
