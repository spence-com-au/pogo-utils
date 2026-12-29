/**
 * Send to phone's way from the map to the main menu: whether a dialog is open over the screen, whether a tap on the
 * menu's button left the map as it was, a step from the map towards the menu, and bringing the game to the front where
 * it is not already there. Runs in Node and in the browser alike, reaching the phone only through a `Device`.
 */

import { GAME_PACKAGE, type Device } from '../../core/adb.mts';
import { centre, findLine, fold, ocr, type Line } from '../../core/ocr.mts';
import { crop, difference, luminance, median, rgb, type Image } from '../../core/png.mts';
import { BOTTOM, place, type Point } from '../battle/layout.mts';
import { settled } from './settled.mts';

/**
 * A button only a dialog over a detail screen carries: `CANCEL` on the power-up sheet, `YES` on the evolve prompt. The
 * detail screen itself prints neither as a line of its own, nor does the game's Pokémon storage, nor does the map read
 * either anywhere on the captures committed.
 */
const DIALOG_BUTTON = /^(cancel|yes)$/;

/**
 * The power-up sheet's title, `POWER UP: PERSIAN`, which reads where its `CANCEL` may not. The button is pale teal on
 * the sheet's white, 172 against 251, and OCR reads no line below the candy cost on `fixtures/dialog-power-up.png`,
 * while the title is grey on the same white, 126 against 254, and reads on all three sheets captured (#967). Matched
 * unfolded, since its capitals and colon are what tell it from the detail screen's own `POWER UP` pill and from the
 * move `Power-Up Punch`, which `fold` makes `power up punch` as it makes the title `power up persian`.
 */
const POWER_UP_TITLE = /^POWER UP:/;

/**
 * The luminance between a detail screen's white panel and the same panel under a dialog's scrim, as `scrimmed` takes
 * it: across the detail screens and storage committed, the margin's median is 224 or brighter at both heights, scrolled
 * or not, where the scrim the game drew over a Dynamax Sableye (`fixtures/dialog-mega-level.png`) brings its foot down
 * to 95 and the map reads 86 at the name's height.
 */
const PANEL_LIT = 160;

/**
 * The column a detail screen's panel is judged lit or not down, as a fraction of the screen's width: its empty left
 * margin, which holds no control at all. On the committed captures, at 1008 and 1440 wide alike, the panel's edge is at
 * 0.026 of the width and every button, card and move row starts at 0.07 or later.
 */
const MARGIN = 0.043;

/** The median luminance of the panel's margin over the rows from `from` to `to`, as fractions of the screen height. */
function margin(image: Image, from: number, to: number): number {
  const x = Math.round(image.width * MARGIN);
  const rows = Array.from({ length: Math.round(image.height * (to - from)) }, (_, row) =>
    luminance(...rgb(image, x, Math.round(image.height * from) + row)),
  );

  return median(rows);
}

/**
 * Whether a dialog's scrim is drawn over a detail screen's panel, which is how a dialog is told whatever its button
 * says: the game's `OK` is white on a pale green pill that OCR reads no line for at all. The margin is the panel's lit
 * at the name's height, which the scrim fades in below, and unlit at the foot, which it covers. The first is what keeps
 * this to a detail screen, the map's margin being as dark there as the scrim is; the second is what a screen with no
 * dialog never is, the margin holding no control to darken it.
 */
const scrimmed = (image: Image) => margin(image, 0.4, 0.5) > PANEL_LIT && margin(image, 0.8, 0.9) < PANEL_LIT;

/**
 * Whether a dialog is open over the screen, such as one the game raises on its own as `New Mega Level available!` is,
 * by its button or the power-up sheet's title where either reads, and by its scrim where neither does. A dialog's own
 * buttons sit where the screen's do, and the main menu's tap could land on its confirm, so it is asked before that tap.
 */
export const dialogOpen = (lines: readonly Line[], image: Image) =>
  lines.some((l) => DIALOG_BUTTON.test(fold(l.text)) || POWER_UP_TITLE.test(l.text)) || scrimmed(image);

/**
 * The middle of the button a pop-up the game puts over the map is put off with: `LATER` under `A mysterious Pokémon has
 * appeared!` (`fixtures/popup-encounter.png`) and `MAYBE LATER` under the Weekly Challenge
 * (`fixtures/popup-challenge.png`). `dialogOpen` takes neither for a dialog, and what Back does to either has not been
 * seen, where this is the button a trainer taps.
 *
 * It is white, and read off the white text alone, black on white, since over the whole screen as it is Tesseract finds
 * no `LATER` on the first. At half the size, the text being large: a third of the time over a quarter of the pixels.
 */
async function laterOn(image: Image): Promise<Point | undefined> {
  const width = Math.floor(image.width / 2);
  const height = Math.floor(image.height / 2);
  const data = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = Math.min(...rgb(image, x * 2, y * 2)) >= 235 ? 0 : 255;

      data.set([value, value, value, 255], (y * width + x) * 4);
    }
  }

  const later = findLine(await ocr({ width, height, data }), /^(maybe ?)?later$/);

  if (later === undefined) {
    return undefined;
  }

  const [left, top] = centre(later);

  return [left * 2, top * 2];
}

/**
 * The POKÉDEX button's label, which the main menu is known by: OCR reads no POKÉMON off it on the Pixel 8 Pro's
 * `fixtures/menu.png`, where it reads POKÉDEX. As a line of its own, since the map can hold the word too.
 */
export const menuLabel = (lines: readonly Line[]) => findLine(lines, /^pokedex$/);

/** The Poké Ball on the map that opens the main menu, near its top: across, and widths from the foot of the screen. */
const MAIN_MENU: Point = [0.5, -0.19];

/**
 * The patch of the screen the main menu's Poké Ball is drawn in, as fractions of the screen from where `MAIN_MENU` taps
 * it: drawn alike over any map, where a screen opened over the map draws something else. The tap is above the patch's
 * middle, the button reaching further below it than above.
 */
const MENU_BUTTON = { left: -0.05, top: -0.01, width: 0.1, height: 0.06 };

/**
 * How much of `MENU_BUTTON` may change, by over 32 in a channel, with the map still showing. Between three places on
 * the map that share nothing but the button, no more than 0.17 did, the scenery behind its corners; from any of them to
 * a 1440x3040 capture of a menu, a pop-up, a detail screen or a dialog, 0.61 or more did.
 */
const BUTTON_KEPT = 0.4;

/**
 * Whether the main menu's button tapped at `tap` is drawn as it was, which a tap the phone dropped leaves it, and the
 * map with it. What lets a walk from the map tap the button again where the menu did not open, and only there.
 */
function buttonKept(before: Image, after: Image, tap: Point): boolean {
  const button = (image: Image) =>
    crop(
      image,
      (tap[0] + MENU_BUTTON.left) * image.width,
      (tap[1] + MENU_BUTTON.top) * image.height,
      MENU_BUTTON.width * image.width,
      MENU_BUTTON.height * image.height,
    );

  return difference(button(before), button(after), 0, 1, 32) < BUTTON_KEPT;
}

/** What `towardsMenu` moves with, each given the time the walk gives one to land. */
export interface Moves {
  tap: (point: Point) => Promise<void>;

  /** Android's Back. */
  back: () => Promise<void>;
  say: (message: string) => void;
}

/**
 * One step from the map towards the main menu, for a walk that has looked and found none of its own screens up, which
 * `image` and its `lines` are. A pop-up over the map is put off with its LATER, since it takes the menu's tap and does
 * nothing with it (#1046); a dialog is closed with Back; and otherwise the Poké Ball is tapped. A tap that left the
 * button as it was was dropped, and the walk's next step taps again (#1058); one that opened something else, as the
 * stop a walking avatar carries under the Poké Ball, leaves a screen whose controls nothing here knows, and every
 * further tap there would be a guess, so it fails. Both are judged once the screen has settled, since a menu still
 * opening reads as neither the menu nor the map it left (#1886).
 *
 * Answers once its one move is made; the walk looks again and takes the next step from what it sees.
 */
export async function towardsMenu(
  device: Device,
  image: Image,
  lines: readonly Line[],
  { tap, back, say }: Moves,
): Promise<void> {
  const later = await laterOn(image);

  if (later) {
    say('a pop-up was over the map; putting it off with its LATER');
    await tap(later);

    return;
  }

  if (dialogOpen(lines, image)) {
    say('a dialog was open; closing it with Back');
    await back();

    return;
  }

  const button = place(MAIN_MENU, BOTTOM, image);

  await tap([button[0] * image.width, button[1] * image.height]);

  const after = await settled(device);

  if (menuLabel(await ocr(after))) {
    return;
  }

  if (!buttonKept(image, after, button)) {
    throw new Error('the main menu did not open. Leave Pokémon GO on the map and send again.');
  }

  say('the main menu did not open, the map left as it was; tapping it again');
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** How long a cold start of the game takes to reach the map, in milliseconds. */
const LAUNCH_MS = 30_000;

/**
 * Launched where it is not already in front, which is the phone's answer to give rather than the user's: a game running
 * and a game showing are different states, and only the second is one a walk can start from. A game in the background
 * still needs the launch to bring it forward, since a tap there lands on the launcher instead. The `wait` goes with the
 * launch, since thirty seconds is what a cold start costs and a game already drawn is past it; measured, a resume takes
 * the focus back in 676ms.
 *
 * A phone with a work profile holds two installs of one package, so whichever is in front is kept, and only with
 * neither there is the phone asked which users have it installed, by `onlyInstall`.
 */
export async function toFront(device: Device, say: (message: string) => void, wait = LAUNCH_MS) {
  if ((await device.focused())?.package === GAME_PACKAGE) {
    say('Pokémon GO is already in front');

    return;
  }

  const user = await onlyInstall(device);

  say(user === 0 ? 'Launching Pokémon GO' : `Launching Pokémon GO for Android user ${user}`);
  await device.launch(GAME_PACKAGE, user);
  await sleep(wait);
}

/**
 * The Android user to launch the game for: the one it is installed for, where that is one.
 *
 * Where it is more than one, the phone has a copy in each profile — a work profile's and the personal profile's, signed
 * in to different trainers — and picking either is a guess that drives an account nobody asked for: launching user 0's
 * brings up the personal profile's trainer where the game is played from the work profile (#594). Refused, then, rather
 * than guessed, and the game in front answers it from then on: that is the copy being played, which is why it is asked
 * before this is.
 */
async function onlyInstall(device: Device) {
  const users = await device.installs(GAME_PACKAGE);

  if (users.length === 1) {
    return users[0] as number;
  }

  if (users.length === 0) {
    throw new Error(`${GAME_PACKAGE} is not installed on the phone`);
  }

  throw new Error(
    `Pokémon GO is installed for Android users ${users.join(' and ')}, a copy in each profile. Open the one this ` +
      'account plays so that it is in front, and send again.',
  );
}
