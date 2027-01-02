/** What a vend changed in `data/game-master.json`, in the terms of the game rather than of its 30,000 lines. */

import type { Form, GameData } from '../game-master.mts';
import { changesOf, itemised } from './vended-file.mts';
import { isDeepStrictEqual } from 'node:util';

/** A game master as a vend finds it, which one written before a field was added lacks that field of. */
type Held = Partial<GameData>;

/** One kind of thing the game master lists, named one by one where any of `fields` has changed. */
interface Kind {
  what: string;
  fields: readonly (keyof GameData)[];
  entriesOf(data: Held): Map<string, object>;
  nameOf?(key: string, value: object): string;
}

/** A form as a report names it: `Ninetales (Alola)`, or `Ninetales` for the ordinary one. */
export const formCalled = ({ species, form }: Pick<Form, 'species' | 'form'>) =>
  form === null ? species : `${species} (${form})`;

const byForm = (forms: readonly Form[] = []) => new Map(forms.map((form) => [formCalled(form), form]));

/**
 * Each move by its name, with its numbers and every kind of move that goes by it: Water Gun is a fast move and a
 * charged one, and Weather Ball a charged move of five types.
 */
function byMove({ moves = [], combat = {} }: Held) {
  const kindsOf = (wanted: string) =>
    moves
      .filter(({ name }) => name === wanted)
      .map(({ fast, type }) => [fast ? 'fast' : 'charged', type].filter(Boolean).join(' '));

  return new Map(
    [...new Set([...moves.map(({ name }) => name), ...Object.keys(combat)])].map((name) => [
      name,
      { ...combat[name], kinds: kindsOf(name) },
    ]),
  );
}

const KINDS: readonly Kind[] = [
  { what: 'form', fields: ['forms', 'species'], entriesOf: ({ forms }) => byForm(forms) },
  { what: 'Mega', fields: ['megas'], entriesOf: ({ megas }) => byForm(megas) },
  { what: 'move', fields: ['moves', 'combat'], entriesOf: byMove },
  {
    what: 'background',
    fields: ['backgrounds', 'backgroundNames', 'backgroundImages', 'backgroundEffects', 'profileBackgrounds'],
    entriesOf: (data) =>
      new Map(
        Object.entries(data.backgrounds ?? {}).map(([number, kind]) => [
          number,
          {
            kind,
            name: data.backgroundNames?.[Number(number)],
            picture: data.backgroundImages?.[Number(number)],
            effect: data.backgroundEffects?.[Number(number)],
            profile: data.profileBackgrounds?.includes(Number(number)),
          },
        ]),
      ),
    nameOf: (number, { name }: { name?: string }) => `${name} (${number})`,
  },
  {
    what: 'costume',
    fields: ['costumes'],
    entriesOf: ({ costumes = {} }) => new Map(Object.entries(costumes)),
    nameOf: (number, { name }: { name?: string }) => `${name} (${number})`,
  },
  {
    what: 'costume icon',
    fields: ['costumeIcons'],
    entriesOf: ({ costumeIcons = [] }) => new Map(costumeIcons.map((one) => [one.icon, one])),
  },
];

/**
 * A line for each form, Mega, move, background and costume that `next` adds to `previous`, drops or holds differently,
 * and one for every other field that changed, so that no change goes unmentioned.
 */
export function gameMasterChanges(previous: Held, next: Held): string[] {
  const explained = new Set<string>();

  const lines = KINDS.flatMap(({ what, fields, entriesOf, nameOf }) => {
    const changes = changesOf(what, entriesOf(previous), entriesOf(next), nameOf);

    if (changes.length > 0) {
      fields.forEach((field) => explained.add(field));
    }

    return changes;
  });

  const others = (Object.keys({ ...previous, ...next }) as (keyof GameData)[]).filter(
    (field) => !explained.has(field) && !isDeepStrictEqual(previous[field], next[field]),
  );

  return [...lines, ...itemised('changed field', others)];
}
