/** `Pictures` cut from hand-built NAL units, so each rule for where a picture begins is driven on its own. */

import { expect, test } from 'vitest';
import { type Picture, Pictures } from './pictures.mts';

/** A NAL unit behind a four-byte start code: its header byte, then the byte `Pictures` reads for a slice. */
const nal = (header: number, second: number): number[] => [0, 0, 0, 1, header, second];

const AUD = nal(0x09, 0xf0);
const SPS = nal(0x67, 0x42);
const PPS = nal(0x68, 0xce);
const SEI = nal(0x06, 0x05);

/** A slice, whose first macroblock is the picture's first when the top bit of its second byte is set. */
const slice = (first: boolean, idr = false): number[] => nal(idr ? 0x65 : 0x41, first ? 0x88 : 0x44);

/** The pictures cut from `units` pushed `chunk` bytes at a time, each chunk stamped with its offset in the stream. */
const cut = (units: number[][], chunk = Infinity): Picture[] => {
  const pictures: Picture[] = [];
  const cutter = new Pictures((picture) => pictures.push(picture));
  const bytes = Uint8Array.from(units.flat());

  for (let i = 0; i < bytes.length; i += chunk) {
    cutter.push(bytes.subarray(i, i + chunk), i);
  }

  cutter.end();

  return pictures;
};

test('leaves out the further slices of one picture', () => {
  const pictures = cut([slice(true), slice(false), slice(false), slice(true)]);

  expect(pictures.map(({ bytes }) => bytes.length)).toEqual([18, 6]);
});

test('opens a picture at an access unit delimiter', () => {
  const pictures = cut([AUD, slice(true), AUD, slice(false), AUD, slice(true)]);

  expect(pictures.map(({ bytes }) => [...bytes])).toEqual([
    [...AUD, ...slice(true)],
    [...AUD, ...slice(false)],
    [...AUD, ...slice(true)],
  ]);
});

test('opens a picture at a parameter set or SEI, and marks one with an IDR slice as a key', () => {
  const pictures = cut([SPS, PPS, SEI, slice(true, true), slice(true), SEI, slice(true)]);

  expect(pictures.map(({ key }) => key)).toEqual([true, false, false]);
  expect(pictures.map(({ bytes }) => bytes.length)).toEqual([24, 6, 12]);
});

test('gives a parameter set after the slices to the picture it leads, not to the one before', () => {
  const pictures = cut([slice(true), SPS, slice(false)]);

  expect(pictures.map(({ bytes }) => bytes.length)).toEqual([6, 12]);
});

test('cuts the same pictures however the stream arrives, stamped with when each began', () => {
  const units = [AUD, slice(true, true), AUD, slice(true), AUD, slice(true)];
  const whole = cut(units);

  expect(cut(units, 1).map(({ bytes }) => [...bytes])).toEqual(whole.map(({ bytes }) => [...bytes]));
  expect(cut(units, 12).map(({ at }) => at)).toEqual([0, 12, 24]);
  expect(whole.map(({ key }) => key)).toEqual([true, false, false]);
});

test('emits nothing for a stream with no slice, and nothing twice after `end`', () => {
  const pictures: Picture[] = [];
  const cutter = new Pictures((picture) => pictures.push(picture));

  cutter.push(Uint8Array.from([...SPS, ...PPS]), 0);
  cutter.end();
  cutter.push(Uint8Array.from(slice(true)), 1);
  cutter.end();
  cutter.end();

  expect(pictures.map(({ bytes }) => bytes.length)).toEqual([6]);
});
