/**
 * The recogniser against frames of real Team Leader battles, recorded off a Pixel 4 XL and scaled to the stream's
 * 360×760. Each still is named for the frame kind it shows, so the expectation is the name's first word; among them are
 * the near misses that set the thresholds — the map's notification, the fade into a battle, the shield going up —
 * which is what keeps a loosened threshold from passing unnoticed.
 *
 * `charge.h264` is five seconds of one battle re-encoded at the stream's size, run through the decoder a battle runs
 * on rather than a still: a fight, a charged move coming ready, and its throw — the button dimming for a tenth of a
 * second, still the fight, and then fading out with its name, a charged move under way for a third of a second before
 * the screen gives way to the throw: 13 frames that half-second samples of the same footage stepped over.
 */

import { createReadStream, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import type { Image } from '../../core/png.mts';
import {
  banner,
  blank,
  buttonFill,
  countdown,
  darkened,
  fleeButton,
  LAYOUTS,
  opponentShields,
  ownShields,
  pokemonLeft,
  readyButtons,
  recognise,
  type FrameKind,
} from './recognise.mts';
import { streamSize } from './record-command.mts';
import { decodeFrames } from './node/stream.mts';
import { fixture, lowered } from './node/test-fixture.mts';
import { FIRST_BALL, painted } from './node/test-run.mts';

const FIXTURES = fileURLToPath(new URL('fixtures/', import.meta.url));

const pngs = readdirSync(FIXTURES)
  .filter((name) => name.endsWith('.png'))
  .map((name) => name.replace(/[.]png$/, ''));

// The screens between battles, which `menus.test.mts` reads, are `other` to the stream: none may be taken for a battle,
// which would have them swiped at.
const menus = pngs.filter((name) => name.startsWith('menu-'));
const stills = pngs.filter((name) => !menus.includes(name));

test.each(stills)('%s', (name) => {
  const expected = name.split('-')[0];

  expect(recognise(fixture(name))).toBe(expected);
});

test.each(menus)('%s is other', (name) => {
  expect(recognise(fixture(name))).toBe('other');
});

/**
 * Our own Protect Shield filling the screen, its pink where the prompt's shield is and either side of it, as the camera
 * flies out through it with the HUD still fading in.
 */
test.each([
  [360, 760],
  [360, 802],
])('a %i×%i screen all of our own shield’s pink is no shield prompt', (width, height) => {
  const pink = [226, 159, 240, 255];
  const data = Uint8Array.from({ length: width * height * 4 }, (_, i) => pink[i % 4] ?? 0);

  expect(recognise({ width, height, data })).toBe('other');
});

/** A stat change's white glow, which shows through the prompt's panel, over all of it to one side of the shield. */
test.each([
  ['left', 0, 0.38],
  ['right', 0.62, 1],
])('the shield prompt is told with a white glow over the %s of its panel', (_, left, right) => {
  const prompt = fixture('shield-pixel8');
  const { width, height } = prompt;
  const data = prompt.data.slice();

  for (let y = height - Math.round(0.6 * width); y < height; y++) {
    data.fill(255, (y * width + Math.round(left * width)) * 4, (y * width + Math.round(right * width)) * 4);
  }

  expect(recognise({ width, height, data })).toBe('shield');
});

test('covers every frame kind', () => {
  const frameKinds: FrameKind[] = ['battle', 'charged', 'playing', 'shield', 'switch', 'other'];

  expect(new Set(stills.map((name) => name.split('-')[0]))).toEqual(new Set(frameKinds));
});

// Which buttons are lit, by x: one move's centred, two moves' either side, and a Mega's three further out, Psystrike's
// the right of Mega Mewtwo Y's. The Kyogre frames are its belly behind the centred button's place, white on the rim and
// inside and outside it alike, which the rim alone read as ready.
test.each([
  ['charged-shadow-sneak', [0.499]],
  ['charged-avalanche', [0.499]],
  ['charged-two-right', [0.69]],
  ['charged-two-both', [0.31, 0.69]],
  ['charged-deep-sky', [0.69]],
  ['charged-pixel8', [0.499]],
  ['charged-pixel8-mega-psystrike', [0.783]],
  ['battle-pixel8', []],
  ['battle-pixel8-mega-unlit', []],
  ['battle-two-unlit', []],
  ['playing-minigame-kyogre-great', []],
  ['playing-minigame-kyogre-excellent', []],
])('%s has buttons lit at %j', (name, xs) => {
  const lit = readyButtons(fixture(name));

  expect(lit.map(([x]) => x)).toEqual(xs);
});

/**
 * The opponent's countdown, which every shield prompt carries on both phones, and a throw made with none of our shields
 * left shows on its own: `other-pixel8-countdown`, and `other-pixel8-countdown-wing` with Galarian Moltres's wing
 * behind part of it. No other still has it. The switch prompt carries one too and is left out: `recognise` reads it as
 * `switch` first, and the run asks for the countdown only of a frame `recognise` reads as `other`.
 */
const countdowns = pngs.filter((name) => name.startsWith('shield-') || name.startsWith('other-pixel8-countdown'));

/** How far down a Pixel 8 Pro and a Pixel 11 Pro XL draw the top of a battle, and as far as it is looked for. */
const ROWS = [8, 21, 24];

/** The stills with the top of the battle as high as any phone draws it, a Pixel 11 Pro XL's being as low as any. */
const high = stills.filter((name) => !name.includes('pixel11'));

test.each(high.filter((name) => /^(battle|charged|playing)-/.test(name)))(
  '%s reads as it does with the top of the battle drawn lower',
  (name) => {
    const told = (on: Image) => ({
      frameKind: recognise(on),
      left: pokemonLeft(on),
      theirs: opponentShields(on),
      ours: ownShields(on),
      flee: fleeButton(on),
    });
    const image = fixture(name);

    for (const rows of ROWS) {
      expect(told(lowered(image, rows)), `${rows} rows lower`).toEqual(told(image));
    }
  },
);

test.each(high.filter((name) => /^(shield|other)-/.test(name)))(
  '%s shows the countdown drawn lower only where one is drawn',
  (name) => {
    for (const rows of ROWS) {
      expect(countdown(lowered(fixture(name), rows)), `${rows} rows lower`).toBe(countdowns.includes(name));
    }
  },
);

/**
 * Each button by its x, with what its move cost as the frame was recorded: every one unlit tells the same energy, on
 * either phone and in each layout.
 */
test.each<[string, Record<number, number>, number]>([
  ['battle-lugia-foliage-split', { 0.499: 60 }, 35],
  ['battle-latias', { 0.499: 55 }, 24],
  ['battle-tap-ring', { 0.31: 75, 0.69: 45 }, 5],
  ['battle-two-unlit', { 0.31: 75, 0.69: 45 }, 10],
  ['battle-one-shield', { 0.31: 55, 0.69: 40 }, 30],
  ['battle-pixel8-moltres-wing', { 0.31: 55, 0.69: 45 }, 36],
  ['battle-pixel8-palkia-star', { 0.31: 55, 0.69: 35 }, 32],
  ['battle-pixel8-xerneas-super-effective', { 0.31: 50, 0.69: 45 }, 6.5],
  ['battle-pixel8-mega-unlit', { 0.214: 75, 0.499: 80, 0.783: 45 }, 10],
  ['battle-pixel8-mega-mewtwo-y', { 0.214: 75, 0.499: 80, 0.783: 45 }, 36.5],
  ['charged-deep-sky', { 0.31: 75 }, 50],
])('%s shows our energy by how full its buttons are', (name, costs, energy) => {
  const xs = name === 'charged-deep-sky' ? LAYOUTS[1] : Object.keys(costs).map(Number);

  for (const [x, cost] of Object.entries(costs)) {
    expect(Math.abs((buttonFill(fixture(name), Number(x), xs) ?? NaN) * cost - energy), `at ${x}`).toBeLessThan(1.5);
  }
});

test.each([
  'battle-charizard-magmar',
  'battle-countdown-one',
  'battle-countdown-two',
  'battle-lugia-foliage-beside-split',
])('%s shows no fill, its buttons empty', (name) => {
  expect(LAYOUTS[1].map((x) => buttonFill(fixture(name), x, LAYOUTS[1]))).toEqual([undefined, undefined]);
});

test.each(pngs.filter((name) => !name.startsWith('switch-')))('%s shows the countdown only where it is up', (name) => {
  expect(countdown(fixture(name))).toBe(countdowns.includes(name));
});

/**
 * The button to flee the battle, wherever it is drawn clear of PGSharp's timer, which lies over the top of it on most
 * of the Pixel 4 XL's stills and over the middle of it on the Pixel 8 Pro's but Mega Mewtwo Y's, taken with the timer
 * hidden, and is on none of the Pixel 11 Pro XL's: through the fight, under cloud and a night sky, through `Get Ready!`
 * and the banners, and back after Avalanche's minigame, fading in under a day sky and a night one before its disc is
 * white. The minigame's stills hide it.
 */
const fleeing = [
  'battle-lugia-foliage-beside-split',
  'battle-lugia-foliage-split',
  'battle-overcast',
  'battle-pixel8-mega-mewtwo-y',
  'battle-pixel8-mega-unlit',
  'battle-pixel11',
  'battle-pixel11-mega-clipped',
  'battle-pixel11-mega-psystrike',
  'battle-pixel11-melmetal',
  'battle-pixel11-moltres',
  'battle-pixel11-moltres-tinted',
  'battle-pixel11-next',
  'battle-pixel11-panel-edge',
  'battle-pixel11-sliver',
  'battle-pixel11-their-bar',
  'battle-pixel11-their-bar-next',
  'battle-pixel11-zacian',
  'battle-sliver-trail',
  'battle-tap-ring-start',
  'battle-tap-ring',
  'charged-pixel8-mega-psystrike',
  'other-mewtwo-foliage-letters',
  'other-two-bars',
  'playing-banner-avalanche',
  'playing-banner-gardevoir',
  'playing-banner-ursaluna',
  'playing-dragonite-bench-card',
  'playing-flee-avalanche',
  'playing-flee-fading-avalanche',
  'playing-latios-left-end-noisy',
  'playing-pixel11-fading-in',
  'playing-ready-cloud',
  'playing-ready-zamazenta',
  'playing-slate-night',
  'playing-zamazenta-swept',
];

test.each(pngs)('%s shows the button to flee only where it is drawn clear', (name) => {
  expect(fleeButton(fixture(name))).toBe(fleeing.includes(name));
});

/**
 * A line of text where a charged move's banner is drawn: the banners, in either place, under cloud and a night sky and
 * on both phones, one fading in over Avalanche's bubbles left drawn after its minigame, and `Get Ready!`; the line a
 * move striking puts over a bar, `NOT VERY EFFECTIVE`, and `Go, Garchomp!` or `Go, Zamazenta!` as one is sent in. Not
 * the minigame's rating, twice as tall, nor its bubbles.
 */
const lines = [
  'battle-pixel8-moltres-body',
  'battle-pixel8-moltres-wing',
  'battle-sliver-trail',
  'charged-pixel8-xerneas-foliage-high',
  'playing-banner-avalanche-bubbles',
  'playing-banner-avalanche',
  'playing-banner-gardevoir',
  'playing-banner-pixel8-charizard',
  'playing-banner-pixel8-greninja',
  'playing-banner-pixel8-groudon',
  'playing-banner-quaquaval',
  'playing-banner-swampert',
  'playing-banner-ursaluna',
  'playing-banner',
  'playing-dragonite-bench-card',
  'playing-kabutops-below-bench-card',
  'playing-latios-left-end-noisy',
  'playing-pixel11-fading-in',
  'playing-ready-cloud',
  'playing-ready-pixel8-palkia',
  'playing-ready-zamazenta',
  'playing-shield-blocked',
  'playing-shield-going-up',
  'playing-slate-night',
];

test.each(stills)('%s shows a line where the banner is drawn only where one is', (name) => {
  expect(banner(fixture(name))).toBe(lines.includes(name));
});

// The black between a battle's end and its result, and no other still, however dark.
test.each(pngs)('%s is blank only where the game draws nothing', (name) => {
  expect(blank(fixture(name))).toBe(name === 'other-pixel8-black');
});

/**
 * `other-pixel8-black` with a white square `side` pixels across near its foot at the left, where PGSharp's star sits.
 */
function starred(side: number) {
  const image = fixture('other-pixel8-black');
  const top = Math.round(0.86 * image.height);

  for (let y = top; y < top + side; y++) {
    image.data.fill(255, y * image.width * 4, (y * image.width + side) * 4);
  }

  return image;
}

// The star, 126 of a Pixel 4 XL's 1440 across, is 32 of the stream's 360: black still, where twice that across is not.
test('is blank with PGSharp’s star over the black, and not with more drawn on it', () => {
  expect(blank(starred(32))).toBe(true);
  expect(blank(starred(64))).toBe(false);
});

// The Pixel 8 Pro's party screen with the whole game drawn darker, and no other still, however dark or fading.
test.each(pngs)('%s is darkened only where the game is drawn darker than the status bar', (name) => {
  const shade = darkened(fixture(name));

  expect(shade !== undefined).toBe(name.startsWith('menu-pixel8-party-dimmed'));
});

test('measures the darkening against the status bar’s white', () => {
  expect(darkened(fixture('menu-pixel8-party-dimmed'))).toBeCloseTo(224 / 255, 2);
});

test('follows a charged move coming ready and being thrown through the decoder', async () => {
  const runs: FrameKind[] = [];

  for await (const frame of decodeFrames(
    createReadStream(FIXTURES + 'charge.h264'),
    streamSize({ width: 1440, height: 3040 }),
  )) {
    const frameKind = recognise(frame);

    if (runs.at(-1) !== frameKind) {
      runs.push(frameKind);
    }
  }

  expect(runs).toEqual(['battle', 'charged', 'battle', 'playing', 'other']);
});

test.each([
  ['battle-latias', 2],
  ['battle-night', 2],
  ['playing-shield-blocked', 1],
  ['battle-two-unlit', 0],
  ['charged-two-both', 2],
  ['battle-pixel8', 2],
])('%s: the opponent has %i shields left', (name, shields) => {
  expect(opponentShields(fixture(name))).toBe(shields);
});

test.each([
  ['battle-latias', 2],
  ['battle-pixel8', 2],
  ['playing-banner', 1],
  ['battle-two-unlit', 1],
  ['battle-one-shield', 1],
  ['charged-shadow-sneak', 0],
  ['playing-shields-spent', 0],
])('%s: we have %i shields left', (name, shields) => {
  expect(ownShields(fixture(name))).toBe(shields);
});

test('our shields go unread where the shield prompt hides the HUD', () => {
  expect(ownShields(fixture('shield-glaceon'))).toBeNull();
});

test.each<[string, number | null, number | null]>([
  ['battle-latias', 3, 3],
  ['battle-one-shield', 2, 3],
  ['battle-crunch-salamence', 3, 2],
  ['charged-shadow-sneak', 2, 1],
  ['battle-pixel8', 3, 3],
  ['switch-pixel8', 2, 3],
  ['playing-slate-night', 3, 3],
  ['playing-banner-pixel8-groudon', 3, 3],
  ['shield-glaceon', null, null],
  ['shield-pixel8', null, null],
])('%s: we have %s Pokémon left and the opponent %s', (name, own, opponent) => {
  expect(pokemonLeft(fixture(name))).toEqual({ own, opponent });
});

/**
 * Our first Poké Ball painted the colours one gone grey showed in recordings of the Pixel 11 Pro XL, whose video can
 * keep some of the red it was, and the colour of one still red under a notification, which is no faint.
 */
test.each<[string, number[], number | null]>([
  ['as the game draws it', [105, 65, 68], 2],
  ['tinted red', [126, 76, 74], 2],
  ['tinted orange', [114, 66, 40], 2],
  ['under a notification', [95, 98, 75], null],
])('a Poké Ball %s, %j, leaves %s Pokémon', (_, colour, own) => {
  expect(pokemonLeft(painted(fixture('battle-latias'), colour, FIRST_BALL)).own).toBe(own);
});
