/**
 * The reads and steps the walks share, the Pokédex walk and Send to phone's: whether a dialog is open over the screen,
 * whether the main menu is up, whether a tap on the menu's button left the map as it was, a step from the map towards
 * the menu, and bringing the game to the front where it is not already there. Runs in Node and in the browser alike,
 * reaching the phone only through a `Device`. The reads take what OCR read off a screen; only the step reads one
 * itself, the screen its tap left once it has settled.
 */

import { Device } from '../../core/adb.mts';
import { type Config, type Point } from './config.mts';
import { centre, findLine, fold, ocr, type Line } from '../../core/ocr.mts';
import { crop, difference, luminance, median, rgb, type Image } from '../../core/png.mts';
import { laterOf } from './pokedex.mts';
import { SCROLL_STRIP, settled } from './scroll.mts';

/**
 * A button only a dialog over a detail screen carries: `CANCEL` on the power-up sheet, `YES` on the evolve prompt. The
 * detail screen itself prints neither as a line of its own, nor does the game's Pokémon storage, nor does the map read
 * either anywhere on the captures committed under both engines.
 */
const DIALOG_BUTTON = /^(cancel|yes)$/;

/**
 * The power-up sheet's title, `POWER UP: PERSIAN`, which reads where its `CANCEL` may not. The button is pale teal on
 * the sheet's white, 172 against 251, and neither engine reads a line below the candy cost on
 * `dialog/persian-power-up.png`, while the title is grey on the same white, 126 against 254, and reads on all three
 * sheets captured under both (#967). Matched unfolded, since its capitals and colon are what tell it from the detail
 * screen's own `POWER UP` pill and from the move `Power-Up Punch`, which `fold` makes `power up punch` as it makes the
 * title `power up persian`.
 */
const POWER_UP_TITLE = /^POWER UP:/;

/**
 * The luminance between a detail screen's white panel and the same panel under a dialog's scrim, as `scrimmed` takes
 * it: across the detail screens and storage committed, the margin's median is 224 or brighter at both heights, scrolled
 * or not, where the scrim the game drew over a Dynamax Sableye (`dialog/sableye-mega-level.png`) brings its foot down
 * to 95 and the map reads 86 at the name's height.
 */
const PANEL_LIT = 160;

/** The median luminance of the panel's margin over the rows from `from` to `to`, as fractions of the screen height. */
function margin(image: Image, from: number, to: number): number {
  const x = Math.round(image.width * SCROLL_STRIP);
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
 * Whether a dialog is open over the screen — what a drag the phone dropped as a tap leaves behind, on whatever control
 * it started over, or one the game raises on its own, such as `New Mega Level available!` — by its button or the
 * power-up sheet's title where either reads, and by its scrim where neither does. A dialog's own buttons sit where the
 * screen's do — the close button's tap lands on the power-up sheet's CANCEL, and the main menu's tap or a later stray
 * could land on its confirm — so it is asked before the taps at the foot of the screen: the walk's close and menu
 * taps, a dialog hiding what it is drawn over however much of the screen above it read. It is not asked before the
 * swipes a walk makes, which do nothing over a dialog.
 */
export const dialogOpen = (lines: readonly Line[], image: Image) =>
  lines.some((l) => DIALOG_BUTTON.test(fold(l.text)) || POWER_UP_TITLE.test(l.text)) || scrimmed(image);

/**
 * Whether the main menu is open, by the Pokémon button's label as a line of its own. Whole, because the map can say the
 * word too — a quest reading `Catch 500 Pokémon` sits above the trainer's avatar — and the button beneath that label
 * is, on the map, a patch of ground PGSharp's tap-to-walk takes as somewhere to walk to.
 */
export const isMainMenu = (lines: readonly Line[]) => findLine(lines, /^pokemon$/) !== undefined;

/**
 * The patch of the screen the main menu's Poké Ball is drawn in, as fractions of the screen from where
 * `config.taps.mainMenu` taps it: drawn alike over any map, where a screen opened over the map draws something else.
 * The tap is above the patch's middle, the button reaching further below it than above.
 */
const MENU_BUTTON = { left: -0.05, top: -0.01, width: 0.1, height: 0.06 };

/**
 * How much of `MENU_BUTTON` may change, by over 32 in a channel, with the map still showing. Between `pokedex/map.png`,
 * the map #1058's run was left on and another from that session, three places that share nothing but the button, no
 * more than 0.17 did, the scenery behind its corners; from any of them to every other 1440x3040 capture, a menu, a
 * pop-up, an entry, a detail screen or a dialog, 0.61 or more did.
 */
const BUTTON_KEPT = 0.4;

/**
 * Whether the main menu's button tapped at `tap` is drawn as it was, which a tap the phone dropped leaves it, and the
 * map with it. What lets a walk from the map tap the button again where the menu did not open, and only there.
 */
export function buttonKept(before: Image, after: Image, tap: Point): boolean {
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

/** What `towardsMenu` needs of the walk it steps for. */
export interface MenuStep {
  /** Where the main menu's Poké Ball is, as fractions of the screen. */
  mainMenu: Point;

  /** Whether lines read off a screen are the main menu's, which the walk knows by a label it reads there. */
  isMenu: (lines: readonly Line[]) => boolean;

  /** A tap, given the time the walk gives one to land. */
  tap: (point: Point) => Promise<void>;

  /** Android's Back, given the same. */
  back: () => Promise<void>;
  say: (message: string) => void;

  /** What to fail with where the menu's tap opened something else. */
  refused: string;
}

/**
 * One step from the map towards the main menu, for a walk that has looked and found none of its own screens up, which
 * `image` and its `lines` are, `shown` being them as `pokedexLines` reads them. A pop-up over the map is put off with
 * its LATER, since it takes the menu's tap and does nothing with it (#1046); a dialog is closed with Back; and
 * otherwise the Poké Ball is tapped. A tap that left the button as it was was dropped, and the walk's next step taps
 * again (#1058); one that opened something else, as the stop a walking avatar carries under the Poké Ball, leaves a
 * screen whose controls nothing here knows, and every further tap there would be a guess, so it fails. Both are judged
 * once the screen has settled, since a menu still opening reads as neither the menu nor the map it left (#1886).
 *
 * Answers once its one move is made; the walk looks again and takes the next step from what it sees.
 */
export async function towardsMenu(
  device: Device,
  image: Image,
  lines: readonly Line[],
  shown: readonly Line[],
  step: MenuStep,
): Promise<void> {
  const later = laterOf(shown);

  if (later) {
    step.say('a pop-up was over the map; putting it off with its LATER');
    await step.tap(centre(later));

    return;
  }

  if (dialogOpen(lines, image)) {
    step.say('a dialog was open; closing it with Back');
    await step.back();

    return;
  }

  await step.tap([step.mainMenu[0] * image.width, step.mainMenu[1] * image.height]);

  const after = await settled(device);

  if (step.isMenu(await ocr(after))) {
    return;
  }

  if (!buttonKept(image, after, step.mainMenu)) {
    throw new Error(step.refused);
  }

  step.say('the main menu did not open, the map left as it was; tapping it again');
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Launched where it is not already in front, which is the phone's answer to give rather than the user's: a game
 * running and a game showing are different states, and only the second is one a walk can start from. A game in the
 * background still needs the launch to bring it forward — skipping it there taps the launcher instead, three times
 * over, and reports that the walk could not find what it was looking for. The wait goes with the launch, since thirty
 * seconds is what a cold start costs and a game already drawn is past it; measured, a resume takes the focus back in
 * 676ms.
 *
 * It belongs to the walks rather than to each caller because it is their own precondition, and a caller is free to
 * forget it: every path that drives the Pokédex gets it from here whether its author thought of the backgrounded phone
 * or not.
 *
 * In front means the right copy in front, since a phone with a work profile holds two installs of one package. The
 * user is `config.user` where one was given, and otherwise the one the game in front runs as; only with neither is
 * the phone asked which users have it installed, by `onlyInstall`, a second `adb` call made only by a run that is
 * launching anyway. A game in front for another user than the one named is launched for the named one, which brings
 * that copy forward instead.
 */
export async function toFront(
  device: Device,
  config: Pick<Config, 'package' | 'user' | 'waits'>,
  say: (message: string) => void,
) {
  const front = await device.focused();
  const user = config.user ?? (front?.package === config.package ? front.user : await onlyInstall(device, config));

  if (front?.package === config.package && front.user === user) {
    say('Pokémon GO is already in front');
  } else {
    say(user === 0 ? 'Launching Pokémon GO' : `Launching Pokémon GO for Android user ${user}`);
    await device.launch(config.package, user);
    await sleep(config.waits.launch);
  }
}

/**
 * The Android user to launch the game for when nothing says which: the one it is installed for, where that is one.
 *
 * Where it is more than one, the phone has a copy in each profile — a work profile's and the personal profile's,
 * signed in to different trainers — and picking either is a guess that drives an account nobody asked for: launching
 * user 0's brings up the personal profile's trainer where the game is played from the work profile (#594). Refused,
 * then, rather than guessed, and the game in front answers it from then on: that is the copy being played, which is
 * why it is asked before this is.
 */
async function onlyInstall(device: Device, config: Pick<Config, 'package'>) {
  const users = await device.installs(config.package);

  if (users.length === 1) {
    return users[0] as number;
  }

  if (users.length === 0) {
    throw new Error(`${config.package} is not installed on the phone`);
  }

  throw new Error(
    `Pokémon GO is installed for Android users ${users.join(' and ')}, a copy in each profile: open the one this ` +
      'account plays so that it is in front, or name its user with --user, and run again',
  );
}
