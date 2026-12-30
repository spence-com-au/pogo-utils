/**
 * Where an S2 cell is, held to the points Google's own S2 library puts cells at, and the country that is in, held to
 * places whose country nobody would argue.
 */

import { expect, test } from 'vitest';
import COUNTRIES from '../../countries.ts';
import { countryAt, countryOf, middleOf, NAMES } from './country.mts';

/** A cell's id as the export writes it, a signed 64-bit number, from the hexadecimal S2's own tests write one in. */
const signed = (id: string) => BigInt.asIntN(64, BigInt(id)).toString();

/**
 * Cells and where their middles are, from `TestCellIDLatLng` in
 * [golang/geo](https://github.com/golang/geo/blob/37a82b3ef9088c3d340e7c176be3befdc098e75d/s2/cellid_test.go), which
 * the S2 authors' C++ library made, and the country each is in.
 */
const PUBLISHED = [
  ['0x47a1cbd595522b39', 49.703498679, 11.770681595, 'Germany'],
  ['0x46525318b63be0f9', 55.685376759, 12.588490937, 'Denmark'],
  ['0x52b30b71698e729d', 45.486546517, -93.449700022, 'United States'],
  ['0x46ed8886cfadda85', 58.299984854, 23.049300056, 'Estonia'],
  ['0x3663f18a24cbe857', 34.36443904, 108.330699969, 'China'],
  ['0x10a06c0a948cf5d', -30.694551352, -30.048758753, null],
  ['0x2b2bfd076787c5df', -25.285264027, 133.823116966, 'Australia'],
  ['0xb09dff882a7809e1', -75.000000031, 0.000000133, 'Antarctica'],
  ['0x94daa3d000000001', -24.694439215, -47.537363213, 'Brazil'],
  ['0x87a1000000000001', 38.899730392, -99.901813021, 'United States'],
  ['0x4fc76d5000000001', 81.647200334, -55.63171294, 'Greenland'],
  ['0x3b00955555555555', 10.050986518, 78.29317061, 'India'],
  ['0x1dcc469991555555', -34.055420593, 18.551140038, 'South Africa'],
  ['0xb112966aaaaaaaab', -69.219262171, 49.670072392, 'Antarctica'],
] as const;

test.each(PUBLISHED)('%s is at %d, %d, as S2 has it, in %s', (id, latitude, longitude, country) => {
  const middle = middleOf(signed(id));

  expect(middle?.[0]).toBeCloseTo(latitude, 8);
  expect(middle?.[1]).toBeCloseTo(longitude, 8);
  expect(countryOf(signed(id))).toBe(country);
});

/** The six largest cells, each a sixth of the Earth, whose middles are on the equator or at a pole. */
const FACES = [
  ['0x1000000000000000', [0, 0]],
  ['0x3000000000000000', [0, 90]],
  ['0x5000000000000000', [90]],
  ['0x7000000000000000', [0, -180]],
  ['0x9000000000000000', [0, -90]],
  ['0xb000000000000000', [-90]],
] as const;

test.each(FACES)('the face %s has its middle at %o', (id, [latitude, longitude]) => {
  const middle = middleOf(signed(id));

  expect(middle?.[0]).toBeCloseTo(latitude, 8);

  // Every longitude is the one place at a pole.
  if (longitude !== undefined) {
    expect(middle?.[1]).toBeCloseTo(longitude, 8);
  }
});

test('a cell of any of the sizes the export has is in the country its middle is in', () => {
  // At levels 10, 20 and 30: Sapporo, Belfast and, just short of the 180th meridian, Fiji's Taveuni.
  expect(['0x5f0b290000000000', '0x5f0b299b97d00000', '0x5f0b299b97c378cb'].map((id) => countryOf(signed(id)))).toEqual(
    Array(3).fill('Japan'),
  );
  expect(['0x4861090000000000', '0x4861085631900000', '0x4861085631994549'].map((id) => countryOf(signed(id)))).toEqual(
    Array(3).fill('United Kingdom'),
  );
  expect(['0x71e01f0000000000', '0x71e01e5b03f00000', '0x71e01e5b03e7a8e9'].map((id) => countryOf(signed(id)))).toEqual(
    Array(3).fill('Fiji'),
  );

  // Johor Bahru, whose level 10 cell reaches over the strait and has its middle in Singapore.
  expect(['0x31da12dcacf00000', '0x31da130000000000'].map((id) => countryOf(signed(id)))).toEqual([
    'Malaysia',
    'Singapore',
  ]);
});

test('no cell is in no country, nor is a number that is not one', () => {
  expect(countryOf()).toBeNull();
  expect(countryOf('0')).toBeNull();
  expect(countryOf(null)).toBeNull();

  // -1 is of a seventh face, and there are six.
  expect(['-1', '', 'none', '1.5', '6.9e18'].map((id) => countryOf(id))).toEqual(Array(5).fill(null));
});

test('an id rounded by a browser that keeps no more digits is still in its country', () => {
  const rounded = PUBLISHED.map(([id, , , country]) => [String(Number(signed(id))), country] as const);

  expect(rounded.map(([id]) => countryOf(id))).toEqual(rounded.map(([, country]) => country));
});

/** Capitals and other places that a coarser map, or one of time zones, puts in a neighbour, and where codes differ. */
const PLACES = [
  ['Hanoi', 21.03, 105.85, 'Vietnam'],
  ['Dili', -8.56, 125.57, 'Timor-Leste'],
  ['Punta Cana', 18.58, -68.4, 'Dominican Republic'],
  ['Pago Pago', -14.28, -170.7, 'American Samoa'],
  ['Pristina', 42.66, 21.17, 'Kosovo'],
  ['Vatican City', 41.903, 12.453, 'Vatican City'],
  ['Simferopol', 44.95, 34.1, 'Ukraine'],
  ['Kerch', 45.35, 36.47, 'Ukraine'],
  ['Taman, over the strait from Kerch', 45.21, 36.72, 'Russia'],
  ['the north of Nicosia', 35.19, 33.36, 'Cyprus'],
  ['Hong Kong', 22.3, 114.17, 'Hong Kong'],
  ['Edinburgh', 55.95, -3.19, 'United Kingdom'],
  ['Honolulu', 21.31, -157.86, 'United States'],
  ['Las Palmas', 28.12, -15.43, 'Spain'],
  ['Ceuta', 35.89, -5.31, 'Spain'],
  ['the South Pole', -90, 0, 'Antarctica'],
  ['the North Pole', 90, 0, null],
  ['the middle of the Atlantic', 30, -40, null],
  ['the middle of the Tasman Sea', -38, 160, null],
  ['the 180th meridian in Fiji, from the west', -16.8, 179.99, 'Fiji'],
  ['the 180th meridian in Fiji, from the east', -16.8, -179.99, 'Fiji'],
] as const;

test.each(PLACES)('%s, at %d, %d, is in %s', (_, latitude, longitude, country) => {
  expect(countryAt(latitude, longitude)).toBe(country);
});

test('a country is called what the Map calls it, whose England is no country here', () => {
  const names = new Set(NAMES.values());

  expect(Object.keys(COUNTRIES).filter((name) => !names.has(name))).toEqual(['England']);
});

test('no two countries share a name, but for the places counted in another', () => {
  const names = [...NAMES.values()];

  expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual(['Ukraine', 'Cyprus']);
});

test('a country’s name can be typed between an atom’s brackets as it is', () => {
  expect([...NAMES.values()].filter((name) => /[&|,;:!()"“”]/u.test(name))).toEqual([]);
});
