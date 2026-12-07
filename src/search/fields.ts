/**
 * The row fields a `field OP value` comparison can read.
 *
 * One entry per field the page exposes. The three IV fields carry the raw 0-15 values the export records, where the
 * game's own `{N}attack` / `{N}-defense` ranges read the bar-bucketed 0-4 scale — so `individualAttack > 12` is a
 * question `attack3-` cannot ask. `cp` and `hp` read the row's own numbers, which the export always carries.
 *
 * The registry is deliberately small: the grammar is here for the IV-sum case the atom form could not cover, and the
 * two straightforward row scalars come for free. Growing the set is one entry per field — a name and a reader — with
 * no change to the parser, the judge or `clauses.ts`.
 *
 * Lookups are case-insensitive. The map is keyed by the lowercased name on insertion so a reader can type
 * `individualAttack`, `INDIVIDUALATTACK` or `individualattack` and reach the same entry, while the pill preserves the
 * original camelCase on screen.
 */

import { type Row } from '../tools/inventory/snapshot.mts';

/** One row field a comparison can read. */
export interface Field {
  /** The field's name as it appears on the pill, in the original case. */
  name: string;

  /** The field's value for one row. */
  read: (row: Row) => number;
}

const REGISTRY: readonly Field[] = [
  { name: 'individualAttack', read: (row) => row.iv.attack },
  { name: 'individualDefense', read: (row) => row.iv.defense },
  { name: 'individualStamina', read: (row) => row.iv.stamina },
  { name: 'cp', read: (row) => row.cp },
  { name: 'hp', read: (row) => row.hp },
];

/** Every field by its lowercased name, for the parser, the judge and the fragment reader. */
export const FIELDS: ReadonlyMap<string, Field> = new Map(REGISTRY.map((field) => [field.name.toLowerCase(), field]));

/** The registered field for a typed name, or null where no field is registered under it. */
export const fieldOf = (name: string): Field | null => FIELDS.get(name.toLowerCase()) ?? null;
