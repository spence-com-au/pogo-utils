/**
 * The country a Pokémon was caught in, from the [S2 cell](https://s2geometry.io/devguide/s2cell_hierarchy) the export
 * gives it: the one `@rapideditor/country-coder` has the middle of the cell in.
 *
 * The borders are 225 KB compressed, so only the Search page loads this, once there is an export open. `rowsOf`, which
 * reads an export on every page, leaves the country to `placed`.
 *
 * It can be wrong beside a border. A cell at level 10 is about 9 km across, so its middle can be over one, and the
 * borders are simplified. They reach out over the sea as well, so one caught off a coast is in the country it is off.
 * Where a border is disputed they mostly go by who holds the land, so most of Western Sahara is in Morocco.
 */

import { borders, featuresContaining } from '@rapideditor/country-coder';

import type { Row } from './snapshot.mts';

/**
 * The names that are not the borders' own, by the id each country has there. Most are the everyday name for a formal
 * one, or the spelling `countries.ts` has. The last two are places the borders hold apart: Crimea, which they put in
 * Russia, and Northern Cyprus, which they put in no country. ISO 3166 has them in Ukraine and Cyprus.
 */
const RENAMED: Readonly<Record<string, string>> = {
  BL: 'St Barthélemy',
  BS: 'Bahamas',
  CC: 'Cocos Islands',
  CI: 'Ivory Coast',
  CN: 'China',
  CY: 'Cyprus',
  DK: 'Denmark',
  FM: 'Micronesia',
  GG: 'Guernsey',
  GM: 'Gambia',
  GS: 'South Georgia and the South Sandwich Islands',
  IE: 'Ireland',
  JE: 'Jersey',
  KN: 'St Kitts and Nevis',
  LC: 'St Lucia',
  MF: 'St Martin',
  NL: 'Netherlands',
  PM: 'St Pierre and Miquelon',
  SH: 'St Helena',
  ST: 'São Tomé and Príncipe',
  TL: 'Timor-Leste',
  TR: 'Türkiye',
  UM: 'US Minor Outlying Islands',
  US: 'United States',
  VC: 'St Vincent and the Grenadines',
  VI: 'US Virgin Islands',
  Q7835: 'Ukraine',
  Q23681: 'Cyprus',
};

/**
 * The name of every country, by its id in the borders. A country is anywhere with an ISO 3166 code, or Kosovo, so Hong
 * Kong and Puerto Rico are here beside China and the United States. The codes ISO only holds in reserve are left out,
 * which keeps the Canary Islands in Spain.
 *
 * The names are fixed here rather than asked of `Intl.DisplayNames`, whose own differ from browser to browser: a search
 * saved with one in quotes has to find the same Pokémon in the next.
 */
export const NAMES: ReadonlyMap<string, string> = new Map([
  ...borders.features
    .filter(({ properties: { iso1A2, isoStatus } }) => iso1A2 && isoStatus !== 'excRes')
    .map(({ properties: { id, nameEn } }) => [id, nameEn] as const),
  ...Object.entries(RENAMED),
]);

/**
 * The curve that S2 numbers cells along visits the four quarters of a square in one of four orders, each quarter here
 * by its column's bit and then its row's. The order for the next square down is this one's with the bits that `TURNS`
 * has for the quarter flipped.
 */
const ORDERS = [
  [0b00, 0b01, 0b11, 0b10],
  [0b00, 0b10, 0b11, 0b01],
  [0b11, 0b10, 0b00, 0b01],
  [0b11, 0b01, 0b00, 0b10],
];
const TURNS = [0b01, 0b00, 0b00, 0b11];

/** Where a point of each of the six faces of the cube around the Earth is, as x, y and z from the Earth's middle. */
const FACES: readonly ((u: number, v: number) => [x: number, y: number, z: number])[] = [
  (u, v) => [1, u, v],
  (u, v) => [-u, 1, v],
  (u, v) => [-u, -v, 1],
  (u, v) => [-1, -v, -u],
  (u, v) => [v, -1, -u],
  (u, v) => [v, u, -1],
];

/** How far across a face, -1 to 1, a part of the way along its cells is. S2 bends the grid to even out their sizes. */
const across = (part: number) => (part >= 0.5 ? 4 * part ** 2 - 1 : 1 - 4 * (1 - part) ** 2) / 3;

const degrees = (radians: number) => (radians * 180) / Math.PI;

/**
 * The latitude and longitude of the middle of an S2 cell, by its 64-bit id in decimal, signed or not, or null for one
 * of a face there is none of. The top three bits are the face. Each two after them pick a quarter of what is left, and
 * a 1 follows the last, which is what says how small the cell is.
 *
 * A browser too old for the reviver in `parseSnapshot` to keep the id exact rounds it, which can leave that last 1 half
 * way through a pair. The pairs in front of it are the smallest cell still known, metres across, so the odd bit is
 * passed over.
 */
export function middleOf(cell: string): [latitude: number, longitude: number] | null {
  const bits = BigInt.asUintN(64, BigInt(cell)).toString(2).padStart(64, '0');
  const face = parseInt(bits.slice(0, 3), 2);
  const quarters = bits.slice(3, bits.lastIndexOf('1')).match(/../g) ?? [];

  let column = 0;
  let row = 0;

  // A face starts in the first of the orders or, for every other face, the second.
  let order = face % 2;

  for (const pair of quarters) {
    const visited = parseInt(pair, 2);
    const quarter = ORDERS[order]?.[visited] ?? 0;

    column = column * 2 + (quarter >> 1);
    row = row * 2 + (quarter & 1);
    order ^= TURNS[visited] ?? 0;
  }

  const cells = 2 ** quarters.length;
  const point = FACES[face]?.(across((column + 0.5) / cells), across((row + 0.5) / cells));

  if (point === undefined) {
    return null;
  }

  const [x, y, z] = point;

  return [degrees(Math.atan2(z, Math.hypot(x, y))), degrees(Math.atan2(y, x))];
}

/** The name of the country a point is in, or null for one in none, as far out at sea. */
export function countryAt(latitude: number, longitude: number): string | null {
  // The smallest place around the point comes first, so Hong Kong is found before China.
  const place = featuresContaining([longitude, latitude]).find(({ properties: { id } }) => NAMES.has(id));

  return NAMES.get(place?.properties.id ?? '') ?? null;
}

/**
 * The name of the country the middle of an S2 cell is in, or null where that is none or the export gives no cell, which
 * it writes as 0 or leaves out.
 */
export function countryOf(cell?: string | null): string | null {
  const middle = cell && /^-?[1-9]\d*$/.test(cell) ? middleOf(cell) : null;

  return middle && countryAt(...middle);
}

/** What `placed` has made of each read of an export, for the reader who leaves the Search page and comes back to it. */
const PLACED = new WeakMap<readonly Row[], readonly Row[]>();

/** An export's rows with the country of each filled in. */
export function placed(rows: readonly Row[]): readonly Row[] {
  const known = PLACED.get(rows) ?? rows.map((row) => ({ ...row, country: countryOf(row.raw.capturedS2CellId) }));

  PLACED.set(rows, known);

  return known;
}
