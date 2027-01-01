/**
 * Which part of a battle a frame shows, out of colour samples alone: cheap enough to ask of every frame at 30 a second,
 * which OCR is not. Every position across is a fraction of the frame's width and every position down is widths of it
 * from an anchor, placed on a frame of any size or shape as `layout.mts` places it. Every threshold was measured on 935
 * frames of Team Leader battles recorded off a Pixel 4 XL — quoted beside it, so that a threshold that stops working
 * can be checked against what it was set from.
 *
 * Screens that are not a battle — the result, the menus between battles, the fades — are all `other`, for a caller to
 * read with OCR once the screen has settled.
 */

import {
  around,
  BOTTOM,
  down,
  spanning,
  tall,
  TOP,
  type AnchoredBox,
  type Area,
  type Box,
  type Size,
} from '../../core/layout.mts';
import { chroma, luminance, medianRgb, rgb, type Colour, type Image } from '../../core/png.mts';

/**
 * - `battle`: the fight, with no charged move ready.
 * - `charged`: the fight, with a charged move ready to throw.
 * - `playing`: the HUD up but none of our charged-move buttons drawn, so no fast move fires: a charged move under way,
 *   from the tap that throws it or the opponent's throw, through its banner, `Get Ready!`, the minigame and the move
 *   playing out; a Pokémon fainting, and the next flying in.
 * - `shield`: the prompt offering a Protect Shield against an incoming charged move.
 * - `switch`: the prompt choosing the next Pokémon after one has fainted.
 * - `other`: anything else.
 */
export type FrameKind = 'battle' | 'charged' | 'playing' | 'shield' | 'switch' | 'other';

/** Where a box `top` to `bottom` widths from `anchor` runs down `image`, in pixels. */
const rows = (image: Image, top: number, bottom: number, anchor: number) =>
  [down(top, anchor, image), down(bottom, anchor, image)].map((y) => Math.round(y * image.height)) as [number, number];

function* pixels(image: Image, [left, top, right, bottom]: AnchoredBox, anchor: number): Generator<Colour> {
  const [from, to] = rows(image, top, bottom, anchor);

  for (let y = from; y < to; y++) {
    for (let x = Math.round(left * image.width); x < Math.round(right * image.width); x++) {
      yield rgb(image, x, y);
    }
  }
}

function meanOf(colours: Iterable<Colour>): Colour {
  let [r, g, b, n] = [0, 0, 0, 0];

  for (const [red, green, blue] of colours) {
    r += red;
    g += green;
    b += blue;
    n++;
  }

  n = Math.max(n, 1);

  return [r / n, g / n, b / n];
}

const mean = (image: Image, box: AnchoredBox, anchor: number) => meanOf(pixels(image, box, anchor));

/** Each channel's median over a box: the colour of whatever covers most of it, deaf to what covers the rest. */
const medianColour = (image: Image, box: AnchoredBox, anchor: number) => medianRgb(pixels(image, box, anchor));

const near = (colour: Colour, target: Colour, within: number) =>
  colour.every((channel, i) => Math.abs(channel - (target[i] ?? 0)) <= within);

/**
 * Strips of the two panels across the top of a battle, beside each player's CP, and the line above them that holds
 * each side's name and CP.
 *
 * The panels are white at about 80% opacity, so each takes a fifth of its colour from what is behind it: 244/251/251
 * under cloud, 229/244/252 under a deep blue sky and 207/216/230 under a night one, which a 19/59/140 gap between them
 * predicts. So no channel falls below 195 and the chroma stays under 52 — a fifth of the most anything behind could
 * have. Not always a sky: a Galarian Moltres's magenta wing behind ours drew it to 237/215/230 and 251/210/225 on a
 * Pixel 8 Pro, redder than blue. Held to blue at least as strong as red, the battle read as `other` for seconds at a
 * time while it flew.
 *
 * That is a range bare sky falls in too: the sky the shield prompt leaves where it hides them measured 210/238/250. The
 * names are what tell the two apart. Their slate-grey text, and the blur the encoder gives it, is 13–18% of their line
 * wherever the panels are drawn across 27,000 recorded frames, counting anything darker than the panel can be; a day
 * sky's prompt has none, and a night sky's no more than 7% where its strips fail anyway. A dark screen is dark all
 * over, hence the ceiling.
 *
 * The text is grey, though, and sky can be as dark: the blue between clouds. Cloud over both strips, 223/244/252 before
 * a GO Battle League battle on a Pixel 4 XL, showed it through up to a quarter of the names' line, and the HUD read as
 * up for the two seconds before it was drawn. That blue is 160 to 200 in chroma at its median, and the names' text no
 * more than 105 on any committed frame and 107 at its median in a battle against Lugia, so the floor counts only what
 * is no more than 120; at 100, that battle's names fell under 8%. The ceiling still counts every colour, a dark screen
 * being dark whatever its colour: held to grey alone, Dazzling Gleam's magenta flash read as the HUD, and so did
 * Xerneas's antlers. Replayed through 513,000 frames of 26 recorded runs, the floor turns only frames with no HUD drawn
 * away from it — the field before a battle, a move's animation, the countdown to an opponent's charged move, which now
 * reads as the shield prompt where it offers one — and the HUD fading in or out.
 *
 * The sky between the panels is the rest of the test, and is what two near misses fail. The map's notifications are a
 * bar straight across the top, and `96% found a Candy!` measured 249/253/243 in the right strip and 204/214/209 in the
 * gap — no sky there, its green over both its red and its blue. The fade into a battle failed the same way, 211/231/227
 * in the gap. Sky, and the grey countdown that sits on it during a prompt, is never greener than it is either red or
 * blue: a clear sky is bluest, and overcast cloud over the autumn map, 201/198/183 in a GO Battle League run on a
 * Pixel 4 XL, reddest. Held to blue at least as strong as green, that run read its battle as `other` and stopped.
 *
 * The panels' colours are each channel's median along a strip rather than its mean, because the strips clip the tops of
 * each side's Poké Balls, and the right one the opponent's shields. A mean takes their colour in — three red balls drew
 * the left strip to 249/245/243 over bright white cloud, where its median is the panel's own 251/254/252 — and the
 * limits above are of a panel, not of a panel and whatever is drawn on it. What is saturated or darker than a panel can
 * be is no more than 8% of a strip on any committed frame, so the median never sees it, however many balls are left.
 */
const HUD: readonly AnchoredBox[] = [
  [0.03, 0.1794, 0.2, 0.2006],
  [0.62, 0.1794, 0.8, 0.2006],
];
const HUD_NAMES: readonly AnchoredBox[] = [
  [0.03, 0.1478, 0.4, 0.1816],
  [0.6, 0.1478, 0.97, 0.1816],
];
const HUD_GAP: AnchoredBox = [0.44, 0.1794, 0.56, 0.2006];
const TEXT = { dark: 180, grey: 120, least: 0.08, most: 0.3 } as const;

/**
 * How far down the game draws what it pins to the top of a battle, which is not the same everywhere: on Pokémon GO
 * 0.441.2 a Pixel 8 Pro drew all of it, from the types to the button to flee, 8 rows of 360 lower on 2026-12-30 than
 * every capture before has it, and a Pixel 11 Pro XL, whose camera cutout is 54 rows tall, 21 lower on 2026-12-31. Each
 * position from the top is written as those captures have it, and measured from `hudTop`.
 *
 * Told by the names, the one line of grey text there: the drop at which `letters` holds the most of it over the bare
 * rows of the panel either side. A row of fainted Poké Balls and spent shields passes for them 14 to 17 rows further
 * down, and holds more grey while the HUD fades in or out, so the names are the highest line with at least `share` of
 * what the strongest has, looked for over `peak` rows, short of where the balls would be. Over 51,192 frames sampled
 * from 35 runs on a Pixel 4 XL, a Pixel 8 Pro and a Pixel 11 Pro XL, the balls were taken for the names on 3: two with
 * the HUD mid-fade and one under a notification.
 *
 * `most` stops short of 25, where the types, 25 rows above the names, would come into what is searched.
 */
const DROP = { letters: [56, 64], beside: [50, 54, 65, 69], most: 24, share: 0.2, peak: 8 } as const;

/** The anchor of what a battle pins to the top, as `layout.mts` has them: `TOP`, or below it by how far it is drawn. */
export function hudTop(image: Image): number {
  const unit = image.width / 360;
  const [first, , , end] = DROP.beside;

  // How much of each row is grey text, a side at a time, from the first row looked at. Every other pixel along it does.
  const sides = HUD_NAMES.map(([left, , right]) =>
    Array.from({ length: end + DROP.most - first }, (_, row) => {
      let grey = 0;

      for (let x = Math.round(left * 360); x < right * 360; x += 2) {
        const colour = rgb(image, x * unit, (first + row) * unit);
        grey += luminance(...colour) < TEXT.dark && chroma(...colour) <= TEXT.grey ? 1 : 0;
      }

      return grey;
    }),
  );

  const average = (side: readonly number[], from: number, to: number) =>
    side.slice(from - first, to - first).reduce((sum, grey) => sum + grey, 0) / (to - from);

  // How much more grey text the letters' rows hold than those beside them, at each drop: none where those beside hold
  // more than half as much, as at the edge of a night sky's own grey with the panel. Letters are grey over all their
  // rows, so the fullest is left out: where a blue sky meets the panel, the stream can blend one row grey all along it,
  // as on `battle-pixel11-panel-edge`.
  const text = Array.from({ length: DROP.most + 1 }, (_, drop) => {
    const [above, over, below, under] = DROP.beside.map((row) => row + drop) as [number, number, number, number];
    const [from, to] = DROP.letters.map((row) => row + drop) as [number, number];

    return Math.min(
      ...sides.map((side) => {
        const within = side.slice(from - first, to - first);
        const letters = (within.reduce((sum, grey) => sum + grey, 0) - Math.max(...within)) / (within.length - 1);
        const beside = average(side, above, over) + average(side, below, under);

        return beside <= letters / 2 ? letters - beside : 0;
      }),
    );
  });

  const strongest = Math.max(...text);

  if (strongest === 0) {
    return TOP;
  }

  const highest = text.findIndex((grey) => grey >= DROP.share * strongest);
  const line = text.slice(highest, highest + DROP.peak);

  return TOP + tall((highest + line.indexOf(Math.max(...line))) / 360, image);
}

const panel = (colour: Colour) => Math.min(...colour) >= 195 && chroma(...colour) <= 52;

/** The shares of a box darker than `TEXT.dark`: of any colour, and of no more colour than `TEXT.grey`. */
function darkIn(image: Image, box: AnchoredBox, anchor: number): { dark: number; grey: number } {
  let [dark, grey, n] = [0, 0, 0];

  for (const colour of pixels(image, box, anchor)) {
    if (luminance(...colour) < TEXT.dark) {
      dark++;
      grey += chroma(...colour) <= TEXT.grey ? 1 : 0;
    }

    n++;
  }

  n = Math.max(n, 1);

  return { dark: dark / n, grey: grey / n };
}

function showsHud(image: Image): boolean {
  const top = hudTop(image);
  const [red, green, blue] = mean(image, HUD_GAP, top);

  return (
    green <= Math.max(red, blue) &&
    HUD.every((box) => panel(medianColour(image, box, top))) &&
    HUD_NAMES.every((box) => {
      const { dark, grey } = darkIn(image, box, top);
      return grey >= TEXT.least && dark <= TEXT.most;
    })
  );
}

/**
 * The Protect Shield itself, centred under the prompt: 226/159/240 in every frame of it. The shield going up once it is
 * taken is the same pink, and the HUD, which the prompt hides and the shield does not, tells the two apart until the
 * camera flies out through the shield as the opponent's move plays. For a frame or two then, the HUD still fading in,
 * its pink fills the screen: read as a prompt, one counted a Mega Mewtwo Y's `Future Sight+` as thrown twice.
 *
 * `SHIELD_BESIDE`, the panel either side of the prompt's shield, tells those. The panel is translucent black, and our
 * own shield runs on across both places in pink or sky blue, all but full in blue either way. Over 27 recorded runs off
 * a Pixel 4 XL and a Pixel 8 Pro, the less blue of the two reads no more than 77 on the 9,661 frames of 168 prompts,
 * and no less than 250 on the 18 frames of the 9 times the camera flew through. One place dark is enough: a white glow
 * under `DEFENSE HARSHLY FELL!` read up to 254 elsewhere on the panel, and a prompt missed costs far more than one read
 * where there is none. The panel's luminance would not do, at 77 over a bright field against 95 for the shield going
 * up.
 */
const SHIELD: AnchoredBox = [0.46, -0.4222, 0.54, -0.3378];
const SHIELD_PINK: Colour = [226, 159, 240];
const SHIELD_BESIDE: readonly AnchoredBox[] = [
  [0.22, -0.4222, 0.3, -0.3378],
  [0.7, -0.4222, 0.78, -0.3378],
];
const PANEL_BLUE = 200;

const showsShieldPrompt = (image: Image) =>
  near(mean(image, SHIELD, BOTTOM), SHIELD_PINK, 25) &&
  SHIELD_BESIDE.some((box) => mean(image, box, BOTTOM)[2] <= PANEL_BLUE);

/**
 * Three places on the switch prompt's panel, which is one flat slate — 35/44/58 at each, to within a level — where
 * a fight shows the field and the shield prompt shows the shield.
 *
 * A dark field at night can be that slate too, and the white of the prompt's title, `Switch in a new Pokémon?`, across
 * the middle of its line is what tells the two apart: 19–23% of `SWITCH_TITLE` on `switch-glaceon`, `switch-sneasel`,
 * `switch-pixel8` and two prompts of a GO Battle League run at night, where a charged move's purple burst
 * (`playing-slate-night`) and Dialga standing over the field, which matched the slate's three places in that run,
 * measured 5% and none.
 */
const SWITCH_PANEL: readonly AnchoredBox[] = [
  [0.45, -0.5911, 0.55, -0.5489],
  [0.46, -0.4222, 0.54, -0.3378],
  [0.08, -0.1689, 0.14, -0.1056],
];
const SLATE: Colour = [35, 44, 58];
const SWITCH_TITLE: AnchoredBox = [0.25, -0.56, 0.75, -0.525];
const TITLE_WHITE = 0.1;

/** The share of a box that is white, as the switch prompt's title is on its slate. */
function whiteIn(image: Image, box: AnchoredBox, anchor = BOTTOM): number {
  let [whites, n] = [0, 0];

  for (const colour of pixels(image, box, anchor)) {
    whites += luminance(...colour) > 200 ? 1 : 0;
    n++;
  }

  return whites / Math.max(n, 1);
}

/**
 * The countdown the opponent's charged move puts up at the top of the screen while its minigame plays: a disc of
 * translucent black, the seconds left in white at its middle and a white arc around it running down with them. It is
 * over the shield prompt and the switch prompt too, but with none of our shields left the throw puts up no prompt, and
 * the countdown and `No Protect Shields remaining!` across the middle, five seconds of each, are all there is to see of
 * it. The disc is 148–212 by 32–96 of 360 on a Pixel 4 XL's prompts and a Pixel 8 Pro's alike, so it is pinned to the
 * top: centred, 0.178 widths down, a radius of 0.089.
 *
 * Two things tell it. Being translucent black, it darkens whatever is behind it by about half, under cloud or a night
 * sky alike: points on a circle between its numeral and its arc against the points straight out from them beyond its
 * edge read 100–117 to 213–234 by luminance on the Pixel 4 XL's prompts, and 36 to 81 on the Pixel 8 Pro's at night.
 * And its numeral is white on that dark ground, 21–35% of a box about the middle, where the HUD's panels, cloud and
 * the field leave it all white or none of it.
 *
 * Measured over 12 GO Battle League battles recorded off a Pixel 8 Pro, at 10 frames a second: of the 26 throws made
 * with none of our shields left, every one passes for its whole five seconds bar three frames at most, 1,305 of the
 * 1,326 frames of them that read as `other`; of the 6,252 frames that read as `other` away from those throws and from
 * any prompt, none does, the most of their points darker 46% where the numeral's box was in range and 67% where not.
 * A Galarian Moltres's wing behind part of the disc took it to 79% (`other-pixel8-countdown-wing`), still a pass.
 */
const COUNTDOWN = { x: 0.5, y: 0.1778, inside: 0.054, outside: 0.108, points: 24 } as const;
const COUNTDOWN_NUMERAL: AnchoredBox = [0.475, 0.1428, 0.525, 0.2128];

/** How much darker a point inside the disc must be than the one beyond it, and on how many of the points. */
const DIMMED = { by: 0.75, share: 0.75 } as const;
const NUMERAL_WHITE = { least: 0.1, most: 0.45 } as const;

/**
 * How far down the countdown is looked for, in 360ths of the width. It drops with the rest of what is pinned to the
 * top, but the names `hudTop` finds that by are hidden under it. Read at one height it passes a few rows either side.
 */
const COUNTDOWN_DROPS = [0, 4, 8, 12, 16, 20, 24] as const;

/**
 * Whether the opponent's charged-move countdown is up. Only meaningful on a frame `recognise` reads as `other`, the
 * prompts carrying it too.
 */
export const countdown = (image: Image) =>
  COUNTDOWN_DROPS.some((drop) => countdownAt(image, TOP + tall(drop / 360, image)));

function countdownAt(image: Image, top: number): boolean {
  const at = (radius: number, angle: number) =>
    luminance(
      ...rgb(
        image,
        (COUNTDOWN.x + radius * Math.cos(angle)) * image.width,
        down(COUNTDOWN.y + radius * Math.sin(angle), top, image) * image.height,
      ),
    );

  let dimmed = 0;

  for (let k = 0; k < COUNTDOWN.points; k++) {
    const angle = (2 * Math.PI * k) / COUNTDOWN.points;

    if (at(COUNTDOWN.inside, angle) < DIMMED.by * at(COUNTDOWN.outside, angle)) {
      dimmed++;
    }
  }

  const numeral = whiteIn(image, COUNTDOWN_NUMERAL, top);

  return dimmed / COUNTDOWN.points >= DIMMED.share && numeral >= NUMERAL_WHITE.least && numeral <= NUMERAL_WHITE.most;
}

/**
 * The game drawing nothing but black, as it does between the end of a battle and its result: on a Pixel 8 Pro's frames
 * of it (`other-pixel8-black`), 0 in every channel from below the status bar, which Android draws over the game and
 * which ends 25 rows of 802 down, short of `top` widths. Of every other still, the darkest, `menu-pixel8-party-master`,
 * is brighter than 16 over 72% of the same field. A share of it may be lit, for what Android and PGSharp draw over the
 * game: the gesture bar's handle at a Pixel 4 XL's foot, and PGSharp's star, 0.4% of its screen. PGSharp's toolbar open
 * down the left edge is more, and black under it, as in one kept run, is not taken for black. Every fourth pixel each
 * way is looked at, anything the game draws being bigger than that.
 */
const BLANK = { top: 0.1, level: 24, share: 0.01, step: 4 } as const;

/** Whether the game draws nothing but black below the status bar. */
export function blank(image: Image): boolean {
  const from = Math.round(down(BLANK.top, TOP, image) * image.height);
  const samples = Math.ceil((image.height - from) / BLANK.step) * Math.ceil(image.width / BLANK.step);
  let lit = 0;

  for (let y = from; y < image.height; y += BLANK.step) {
    for (let x = 0; x < image.width; x += BLANK.step) {
      lit += Math.max(...rgb(image, x, y)) > BLANK.level ? 1 : 0;

      if (lit > BLANK.share * samples) {
        return false;
      }
    }
  }

  return true;
}

/**
 * The game drawn darker than it should be, all of it, under a status bar Android still draws white: twice now a Pixel 8
 * Pro has drawn every colour of the game at 0.88 of itself, the map's Poké Ball 224/50/61 above and 224 all three below
 * for 255/57/69 and 255, until the game, or failing that the phone, was restarted (#974). It is the shade of the
 * highlight Android lays over a view given focus out of touch mode, as `replaceSearch` says. Nothing the readers hold
 * to full brightness is found through it. Below the status bar, its screenshot and frame of the party screen,
 * `menu-pixel8-party-dimmed` and `-frame`, are white at 224 and 234 at most, where every other still is white at 255
 * somewhere but the black and `menu-result-fading`, fading to it, at 200. The bar's clock and icons are thin, so the
 * bar, `bar` widths down, is looked at whole; the game below it as `blank` looks.
 */
const DARKENED = { bar: 0.06, white: 250, least: 210, most: 240 } as const;

/** The darkest channel of the whitest pixel from row `from` to `to`, every `step`th pixel each way. */
function whitest(image: Image, from: number, to: number, step: number): number {
  let most = 0;

  for (let y = from; y < to; y += step) {
    for (let x = 0; x < image.width; x += step) {
      most = Math.max(most, Math.min(...rgb(image, x, y)));
    }
  }

  return most;
}

/**
 * How white the game's whitest is drawn under a status bar drawn white over it, as a fraction of the bar's white, where
 * it is drawn darker than white but not dark; `undefined` where the game is drawn white, or dark, or the bar has no
 * white to measure it by.
 */
export function darkened(image: Image): number | undefined {
  const bar = whitest(image, 0, Math.round(down(DARKENED.bar, TOP, image) * image.height), 1);
  const game = whitest(image, Math.round(down(BLANK.top, TOP, image) * image.height), image.height, BLANK.step);

  return bar >= DARKENED.white && game >= DARKENED.least && game < DARKENED.most ? game / bar : undefined;
}

/**
 * The charged-move buttons, as the circles their rims trace: one move's centred at 179.5,676 of 360×760, and two moves'
 * either side of it at the same height, all with a radius of 34. A button with a move ready wears a white rim, and one
 * without wears none: 32 points around the circle were white at 88–100% of them for a ready button, at none for an
 * unready one, and at no more than 44% through the minigame's bubbles.
 *
 * A ring is the rest of the test, white inside and outside it being what a ready button is not. Kyogre's belly is a
 * white patch across the centred button's place, and read as a ready button through its whole minigame on the rim alone
 * — white at every point, but white too at every point inside it and outside it, where a ready button measured no more
 * than 16% within and 13% beyond.
 *
 * A Mega holds a third charged move, its mega move, and draws three buttons: the outer two further out, centred at 77
 * and 282 of 360 at the others' height, and the mega move's between them, centred as one move's is but raised, at 674
 * of 802 where the rest are at 717. Measured on a Pixel 8 Pro's stream alone, off Mega Mewtwo Y's in a GO Battle League
 * run: each unlit button's dark disc, 27.5 in radius, and Psystrike's rim lit, at 34 as the rest. The raised button was
 * never seen lit, its rim taken to be as the others'.
 *
 * So a button is known by its x across, which the move under it and a tap on it go by: `LAYOUTS` holds each layout's,
 * left to right, the mega move's sharing one move's x and told from it by the layout's other two.
 */
export const LAYOUTS = [[0.499], [0.31, 0.69], [0.214, 0.499, 0.783]] as const;
export const BUTTON_XS = [...new Set(LAYOUTS.flat())].sort((a, b) => a - b);
const BUTTON = { y: -0.2343, raised: -0.3544, radius: 0.094 } as const;
const RIM_POINTS = 32;
const RIM_READY = 0.6;
const AROUND_RIM = 0.3;

/** Where every button is drawn, its x across and its centre down as widths from the foot, left to right. */
const PLACES = [...BUTTON_XS.map((x) => [x, BUTTON.y] as const), [LAYOUTS[0][0], BUTTON.raised] as const].sort(
  ([a], [b]) => a - b,
);

/** The layouts the buttons at `xs` can all belong to, fewest buttons first: every one of them where `xs` is empty. */
export function layoutsOf(xs: Iterable<number>): (readonly number[])[] {
  const all = [...xs];

  return LAYOUTS.filter((layout) => all.every((x) => (layout as readonly number[]).includes(x)));
}

/** The fraction of a circle that is white, each point looked for a pixel or two inside the radius, the rim's width. */
function white(image: Image, cx: number, cy: number, radius: number): number {
  let hits = 0;

  for (let k = 0; k < RIM_POINTS; k++) {
    const angle = (2 * Math.PI * k) / RIM_POINTS;

    const hit = [0, 1, 2].some((inset) => {
      const r = radius - inset * (image.width / 360);
      const colour = rgb(image, cx + r * Math.cos(angle), cy + r * Math.sin(angle));

      return luminance(...colour) > 215 && chroma(...colour) < 40;
    });

    if (hit) {
      hits++;
    }
  }

  return hits / RIM_POINTS;
}

/**
 * Where a charged move is ready to throw, as the centre of each lit button, left to right: none, or any of the one, two
 * or three a layout draws. Only meaningful on a frame `recognise` reads as a battle.
 */
export function readyButtons(image: Image): [x: number, y: number][] {
  const radius = BUTTON.radius * image.width;
  const lit: [x: number, y: number][] = [];

  for (const [x, widths] of PLACES) {
    const y = down(widths, BOTTOM, image);
    const [cx, cy] = [x * image.width, y * image.height];

    if (
      !lit.some(([at]) => at === x) &&
      white(image, cx, cy, radius) >= RIM_READY &&
      white(image, cx, cy, radius * 0.6) <= AROUND_RIM &&
      white(image, cx, cy, radius * 1.35) <= AROUND_RIM
    ) {
      lit.push([x, y]);
    }
  }

  return lit;
}

/**
 * An unlit button's disc, which its move's colour fills from the foot as our energy climbs to the move's cost: 27.5 in
 * radius of 360, a pixel below the rim's centre, its icon drawn within 14 of the middle and its edge a darker line.
 */
const DISC = { radius: 27.5 / 360, below: 1 / 360, icon: 14 / 360, edge: 2.5 / 360 } as const;

/**
 * How many rows either side of the fill's top are compared, and by how much the brightest-changing channel of those
 * below it must lead. Over the fights of five recorded battles, all but 3 of some 3,200 steady fills led by 45 or more,
 * those 3 by 39 or more, and an empty disc's edge, steady too, by 33 at most.
 */
const FILL = { rows: 4, by: 35 } as const;

/**
 * How full the unlit button at `x`, of those drawn at `xs`, is, as a fraction of its height: our energy over its move's
 * cost. `undefined` where no fill is seen, as on one empty or a frame a flash washes out. A Dark move's grey fill can
 * go unseen over a bright field, as on `battle-crunch-salamence`. Not for a lit button, which fills again in a deeper
 * shade.
 *
 * The fill's top is the row the disc brightens most below, off its icon and clear of its edge.
 */
export function buttonFill(image: Image, x: number, xs: Iterable<number>): number | undefined {
  const raised = x === LAYOUTS[0][0] && [...xs].length > 1;
  const unit = image.width / 360;
  const cx = x * image.width;
  const cy = down((raised ? BUTTON.raised : BUTTON.y) + DISC.below, BOTTOM, image) * image.height;
  const [reach, icon] = [(DISC.radius - DISC.edge) * 360, DISC.icon * 360];
  const seen: Colour[] = [];

  for (let dy = -Math.floor(reach); dy <= reach; dy++) {
    const half = Math.floor(Math.sqrt(reach ** 2 - dy ** 2));
    const row: Colour[] = [];

    for (let dx = -half; dx <= half; dx++) {
      if (Math.hypot(dx, dy) >= icon) {
        row.push(rgb(image, cx + dx * unit, cy + dy * unit));
      }
    }

    seen.push(meanOf(row));
  }

  let top: { row: number; by: number } | undefined;

  for (let row = 1; row < seen.length; row++) {
    const above = meanOf(seen.slice(Math.max(0, row - FILL.rows), row));
    const below = meanOf(seen.slice(row, row + FILL.rows));
    const by = Math.max(...below.map((channel, i) => channel - (above[i] ?? 0)));

    if (by >= FILL.by && by > (top?.by ?? 0)) {
      top = { row, by };
    }
  }

  return top && (DISC.radius * 360 + Math.floor(reach) + 0.5 - top.row) / (2 * DISC.radius * 360);
}

/**
 * The name of each charged move, printed beneath its button in grey letters on the dark band the fight draws along the
 * foot: drawn under every button, lit or not, through the fight and nowhere else. From the tap that throws a move, or
 * the opponent's throw, until the fight comes back, the buttons and their names are gone, the HUD staying up.
 *
 * Told by the letters' edges: neighbouring pixels within `EDGE.half` of the width of a button's x differing by more
 * than `EDGE.by` in luminance, the lighter of them grey, counted per row over the name's rows and taken less those over
 * the bare rows beside it, above and below, which artwork crosses as often as the name's own. A lit button's name is
 * larger and lower, where its own rows and the unlit name's bare ones are looked at as well: its button is `charged`,
 * but our tap's white ring around it hid its rim from `readyButtons` for up to ten frames at a time, and so did a lit
 * button dimming for the throw. On the committed frames every unlit name read 6.8 or more, Fly's three letters the
 * least and the rest 16 or more, and every lit one 13 or more, where nothing else read more than 2.5.
 *
 * Replayed over every frame of 20 runs kept with video, the fight read otherwise for no more than 0.15s with a second
 * of it either side, but where ours was sent in, which shows no button until it has flown in, 1.6s and more. A fast
 * move's flash can wash the names out for longer, which `FLASH_MS` in `run.mts` waits out: Lugia's did for up to 0.46s.
 * A name read where none was drawn lasted a few frames at a time, the white of Kyogre's jaw through its own minigame
 * among it.
 */
const NAMES = [
  {
    letters: [-0.1306, -0.1111],
    beside: [
      [-0.15, -0.137],
      [-0.105, -0.095],
    ],
  },
  {
    letters: [-0.1028, -0.0778],
    beside: [
      [-0.1306, -0.1111],
      [-0.074, -0.058],
    ],
  },
] as const;
const EDGE = { by: 25, grey: 40, half: 0.09 } as const;
const NAMED = 5;

/**
 * The edges along row `y` from `left` to `right` across, in pixels: neighbours a 360th of the width apart differing by
 * more than `by` in luminance, the lighter of them under `grey` in chroma.
 */
function edgesAlong(
  image: Image,
  y: number,
  [left, right]: readonly [number, number],
  { by, grey }: { by: number; grey: number },
): number {
  const unit = image.width / 360;
  let found = 0;

  for (let px = left; px < right; px += unit) {
    const [a, b] = [rgb(image, px, y), rgb(image, px + unit, y)];
    const [lighter, darker] = luminance(...a) > luminance(...b) ? [a, b] : [b, a];

    if (luminance(...lighter) - luminance(...darker) > by && chroma(...lighter) < grey) {
      found++;
    }
  }

  return found;
}

/** The edges per row between rows `top` and `bottom` widths above the foot, across `x` ± `EDGE.half`. */
function edges(image: Image, x: number, [top, bottom]: readonly [number, number]): number {
  const [from, to] = rows(image, top, bottom, BOTTOM);
  const across = [x - EDGE.half, x + EDGE.half].map((at) => Math.round(at * image.width)) as [number, number];
  let found = 0;

  for (let y = from; y <= to; y++) {
    found += edgesAlong(image, y, across, EDGE);
  }

  return found / (to - from + 1);
}

/** Whether any of the charged moves' names is drawn beneath its button, lit or not: the fight's own frames. */
function named(image: Image): boolean {
  return BUTTON_XS.some((x) =>
    NAMES.some(
      ({ letters, beside: [above, below] }) =>
        edges(image, x, letters) - edges(image, x, above) - edges(image, x, below) >= NAMED,
    ),
  );
}

/**
 * The opponent's two shields along the top, as small boxes at the centre of each hexagon. One still held is pink,
 * measured 223–233/159–167/235–248 on the committed frames, under day and night skies alike; one spent is a dark
 * purple, 108–116/79–82/113–123, and the left goes first.
 */
const OPPONENT_SHIELDS: readonly AnchoredBox[] = [0.718, 0.764].map(
  (x) => [x - 0.006, 0.2027, x + 0.006, 0.2153] as const,
);
const SPENT: Colour = [111, 81, 118];

/**
 * How many shields the opponent has left, out of the two each side starts with. A hexagon that reads as neither colour
 * — under a banner, say — counts as one still held, as costing a bait at worst where the other way round would throw
 * the strongest move into a shield.
 */
export function opponentShields(image: Image): number {
  const top = hudTop(image);

  return OPPONENT_SHIELDS.filter((box) => !near(mean(image, box, top), SPENT, 25)).length;
}

/**
 * Our two shields, at the left of the HUD where the opponent's are at its right, and the right of them going first.
 * The same two colours, measured on the committed frames and on 92 frames of two GO Battle League runs that read as a
 * battle: 214–234/156–165/230–245 held and 107–112/78–83/112–121 spent.
 */
const OWN_SHIELDS: readonly AnchoredBox[] = [0.236, 0.281].map((x) => [x - 0.006, 0.2027, x + 0.006, 0.2153] as const);
const HELD: Colour = [224, 161, 238];

/**
 * How many shields we have left, or null where a hexagon reads as neither colour rather than a guess either way, unlike
 * the opponent's: what this answers is whether a shield prompt can be taken at all.
 */
export function ownShields(image: Image): number | null {
  const top = hudTop(image);
  const colours = OWN_SHIELDS.map((box) => mean(image, box, top));

  if (!colours.every((colour) => near(colour, HELD, 20) || near(colour, SPENT, 25))) {
    return null;
  }

  return colours.filter((colour) => near(colour, HELD, 20)).length;
}

/**
 * Each side's three Poké Balls along the top, beside its shields: ours at the far left, the opponent's at the far
 * right, centres measured at 21, 40 and 58 and at 303, 321 and 340 of 360 on the committed frames. One still able to
 * battle is red, 174–245/36–98/35–98 across the Pixel 4 XL's frames and the Pixel 8's darker ones; one fainted is grey,
 * 85–115/66–88/69–89, and the leftmost goes first.
 */
export const BALLS = {
  own: [0.058, 0.111, 0.161],
  opponent: [0.842, 0.892, 0.944],
} as const;

const ball = (x: number): AnchoredBox => [x - 0.006, 0.1963, x + 0.006, 0.209];
const redBall = ([r, g, b]: Colour) => r > 150 && r - g > 60 && r - b > 60;

/**
 * The Pixel 11 Pro XL's video can leave a ball gone grey some of its red, for up to 2.8s: 126/76/74, or 114/66/39 with
 * the opponent's. Taken for neither colour, it held back 54 of 237 faints by over 0.25s in 30 recordings of that phone,
 * and 8 as it stands, none by a second. A faint counted is for good, so a ball greener than it is red is left unread,
 * as no tint makes it: one still red read 95/98/75 under a notification sliding over the HUD. In those and 30
 * recordings of two other phones, 478,000 frames in all, no ball still red reads as grey.
 */
const greyBall = ([r, g, b]: Colour) => r < 130 && r > g && r - g < 60 && Math.abs(g - b) < 30;

/**
 * How many Pokémon each side has left able to battle, or null for a side where a ball reads as neither colour, as
 * where the shield prompt hides the HUD.
 */
export function pokemonLeft(image: Image): { own: number | null; opponent: number | null } {
  const top = hudTop(image);

  const left = (xs: readonly number[]) => {
    const colours = xs.map((x) => mean(image, ball(x), top));

    return colours.every((colour) => redBall(colour) || greyBall(colour)) ? colours.filter(redBall).length : null;
  };

  return { own: left(BALLS.own), opponent: left(BALLS.opponent) };
}

/**
 * The button to flee the battle, round and under our panel at the far left: a white disc with a teal running figure at
 * its middle, inside a thin dark rim 16 to 17 px out of 360 and a pale translucent band beyond it. Centred at 28.5,120
 * on a Pixel 4 XL's frames and a Pixel 8 Pro's alike, so pinned to the top. It is up through the fight, `Get Ready!`
 * and the banners, and the minigame hides it from its first bubble to its last.
 *
 * Told by its disc, white on a circle clear of the figure, and by its rim, darker than the disc beside it: cloud where
 * the button is not is as white at the rim as at the disc, and a night sky is as dark at the disc as at the rim. Over
 * the 176,337 frames from 6s before each of 235 throws of ours to 12s after it, in 18 kept runs, the rim read darker
 * at 5 or fewer of its 24 points on 63,676 frames, at 17 or more on 111,579 and between on 1,082.
 *
 * Or told as it fades back in, before its disc is white: its edge is 0.055 widths out, so a circle `beyond` it is what
 * is behind the button, and each point of the disc is washed from that towards white by the same share all round.
 */
const FLEE = { x: 0.079, y: 0.333, disc: 0.035, rim: [0.042, 0.045, 0.048, 0.051], beyond: 0.065, points: 24 } as const;

/**
 * How much of the disc's circle must be white, and of the rim's darker than `RIMMED` of the disc beside it. Anywhere
 * from 0.66 to 0.75 of each, with `RIMMED` from 0.75 to 0.85, had `Player` stop swiping sooner after the same 84
 * throws.
 */
const DISC_WHITE = 0.75;
const RIM_SHARE = 0.75;
const RIMMED = 0.8;

/**
 * How evenly and how far the disc must be washed towards white to be the button fading in: the share at every point but
 * the `outliers` either way at least `least` and within `spread` of each other, and lifted by `lift` or more over what
 * is beyond, which over white cloud is too near white for its share to say anything. The button fades in over about
 * 0.165s, a sixth of the way to white a frame. Of the 245 times it came back in the frames above, this read it on 169
 * before its disc was white, by a median 0.165s, and of the 54,217 frames read as `playing` with it down and none of it
 * fading within 0.4s, it read none: the most evenly washed reached 0.039, a glow over the button at night. The evenness
 * keeps out Outrage's bubbles, which fly over it washing it from none of the way to all: a disc only brighter than what
 * is beyond took one for the button 1.1s before the minigame was over.
 */
const FADING = { least: 0.06, spread: 0.1, lift: 6, outliers: 2 } as const;

/** Whether the button to flee the battle is drawn, from the first frame it fades back in. */
export function fleeButton(image: Image): boolean {
  const top = hudTop(image);

  const at = (radius: number, angle: number) =>
    rgb(
      image,
      (FLEE.x + radius * Math.cos(angle)) * image.width,
      down(FLEE.y + radius * Math.sin(angle), top, image) * image.height,
    );

  let whites = 0;
  let rimmed = 0;
  const shares: number[] = [];
  const lifts: number[] = [];

  for (let k = 0; k < FLEE.points; k++) {
    const angle = (2 * Math.PI * k) / FLEE.points;
    const disc = at(FLEE.disc, angle);
    const lit = luminance(...disc);
    const beyond = luminance(...at(FLEE.beyond, angle));

    if (lit > 200 && chroma(...disc) < 40) {
      whites++;
    }

    if (Math.min(...FLEE.rim.map((radius) => luminance(...at(radius, angle)))) < RIMMED * lit) {
      rimmed++;
    }

    shares.push((lit - beyond) / Math.max(255 - beyond, 1));
    lifts.push(lit - beyond);
  }

  shares.sort((a, b) => a - b);
  lifts.sort((a, b) => a - b);
  const least = shares[FADING.outliers] ?? 0;
  const most = shares[shares.length - 1 - FADING.outliers] ?? 0;
  const fading = least >= FADING.least && most - least <= FADING.spread && (lifts[FADING.outliers] ?? 0) >= FADING.lift;

  return (whites / FLEE.points >= DISC_WHITE && rimmed / FLEE.points >= RIM_SHARE) || fading;
}

/**
 * Where the banner a charged move puts up is pinned, as `layout.mts` measures anchors: its line centred at 0.323 of a
 * Pixel 4 XL's height and at 0.316 of a Pixel 8 Pro's, the middle of the bands a line read finds `used` in, two banners
 * on one and three on the other. The two shapes differ little, so the anchor is good to about 0.1 either way; what it
 * has to get right is the band, which pinned to the top missed the Pixel 8 Pro's lettering, rows 250 to 261 of 802,
 * from row 258 down.
 */
export const BANNER_ANCHOR = 0.19;

/**
 * The banner a charged move puts up once it is thrown, `Quaquaval used Aqua Jet!`, in a pill across the sky, in either
 * of the two places it has been drawn. `read.mts` reads it as one line, a band below its anchor cropped and scaled up
 * three times, the first band read that names the opponent being the one it is in.
 *
 * - 0.04 to 0.125 widths below the anchor, 0.21 to 0.25 of a Pixel 4 XL's height, where GO Battle League drew it on
 *   2026-11-06: `ee Ursaluna.used Fire Punch! jam`, `|| Gardevoir used Dazzling Gleam! Ras`. The band below held only
 *   sky there, and read nothing all set.
 * - 0.232 to 0.317 widths below it, 0.30 to 0.34 of the height, where it was drawn before: of six banners in the GO
 *   Battle League screenshots off a Pixel 4 XL, four read whole — `a Swampert used Hydro Cannon! at`, `ae Quaquaval
 *   used Aqua Jet! .` — and Golem's Stone Edge as `Golem usedlistras`, which names no move; on a Pixel 8 Pro at night,
 *   `Groudon used Solar Beam!` whole once fully drawn.
 *
 * One band spanning both read neither, OCR taking it for a single line: `; Ursaluna E ——/`. OCR of the whole frame read
 * one of the six.
 */
export const BANNERS = [
  { top: 0.04, bottom: 0.125 },
  { top: 0.2322, bottom: 0.3167 },
] as const;

/**
 * A line of the banner's letters: a run of rows of `least` edges or more, `short` to `tall` widths high and averaging
 * `mean` or more, with `margin` widths of rows either side of it, the pill around the letters, averaging no more than
 * `quiet` of that.
 *
 * Over the 255 throws of ours in 20 kept runs, from `threw` until the button to flee or our bar was back, the banner
 * was read on its first frames fading in, 0.025 to 0.036 widths high and averaging 35 to 71, and drawn whole on the
 * committed frames it is 0.036 to 0.047 high and averages 78 to 110. Before it, the minigame's rating, `EXCELLENT!`,
 * ran 0.089 widths high and more, and Avalanche's clouds at the banner's height averaged no more than 28.
 */
const LINE = { least: 12, mean: 35, short: 0.025, tall: 0.06, margin: 0.02, quiet: 0.15 } as const;

/**
 * The banner a charged move puts up as it plays out, `Zamazenta used Close Combat!`: one line of white letters on a
 * translucent pill across the sky, looked for across both of `BANNERS` and `LINE.margin` beyond them, the quiet rows a
 * line needs either side. Told by its letters' edges, as the moves' names are, counted along each row: lower in
 * luminance and higher in chroma than theirs, the letters on a night sky taking its blue through the pill as the stream
 * encodes them, 60 to 95 in chroma.
 */
const BANNER = {
  top: BANNERS[0].top - LINE.margin,
  bottom: BANNERS[1].bottom + LINE.margin,
  left: 0.15,
  right: 0.85,
  by: 15,
  grey: 120,
} as const;

/**
 * Whether a line of text is drawn where a charged move's banner is. Asked only after the minigame's bubbles have run,
 * where it is the banner: `Get Ready!` is drawn the same way before them, and the line over a bar a move puts up as it
 * strikes, `NOT VERY EFFECTIVE`, and `Go, Garchomp!` as one is sent in, are each a line too.
 */
export function banner(image: Image): boolean {
  const [from, to] = rows(image, BANNER.top, BANNER.bottom, BANNER_ANCHOR);
  const across = [BANNER.left, BANNER.right].map((at) => Math.round(at * image.width)) as [number, number];
  const counts: number[] = [];

  for (let y = from; y <= to; y++) {
    counts.push(edgesAlong(image, y, across, BANNER));
  }

  const margin = Math.round(LINE.margin * image.width);
  const average = (start: number, end: number) =>
    counts.slice(start, end).reduce((sum, count) => sum + count, 0) / Math.max(end - start, 1);

  for (let top = 0; top < counts.length; top++) {
    if ((counts[top] ?? 0) < LINE.least) {
      continue;
    }

    let end = top;

    while ((counts[end] ?? 0) >= LINE.least) {
      end++;
    }

    const high = (end - top) / image.width;
    const line = average(top, end);

    if (
      top >= margin &&
      end + margin <= counts.length &&
      high >= LINE.short &&
      high <= LINE.tall &&
      line >= LINE.mean &&
      average(top - margin, top) <= LINE.quiet * line &&
      average(end, end + margin) <= LINE.quiet * line
    ) {
      return true;
    }

    top = end;
  }

  return false;
}

export function recognise(image: Image): FrameKind {
  if (
    SWITCH_PANEL.every((box) => near(mean(image, box, BOTTOM), SLATE, 12)) &&
    whiteIn(image, SWITCH_TITLE) >= TITLE_WHITE
  ) {
    return 'switch';
  }

  const hud = showsHud(image);

  if (!hud && showsShieldPrompt(image)) {
    return 'shield';
  }

  if (!hud) {
    return 'other';
  }

  if (readyButtons(image).length > 0) {
    return 'charged';
  }

  return named(image) ? 'battle' : 'playing';
}

/** Every row `hudTop` looks for the names on, which whatever is measured from it needs clear, for `overlay.mts`. */
export const namesLine = (screen: Size): Box[] =>
  HUD_NAMES.map(([left, , right]) =>
    spanning([left, DROP.beside[0] / 360, right, (DROP.beside[3] + DROP.most) / 360], TOP, screen),
  );

/** `box`, as `spanning` gives one from `TOP`, down to the lowest it can be drawn, for `overlay.mts`. */
export const dropping = ([left, top, right, bottom]: Box, screen: Size): Box => [
  left,
  top,
  right,
  bottom + tall(DROP.most / 360, screen),
];

/**
 * What a frame of the battle is told by, for `overlay.mts`: every box above, where it is sampled. Each of them is
 * needed, the HUD's strips and names together saying it is up, and each button, shield and Poké Ball read on its own; a
 * button as far out as the ring around its rim that has to stay dark, and each move's name with the bare rows either
 * side.
 */
export function areas(screen: Size): Area[] {
  const at = (boxes: readonly AnchoredBox[], anchor: number) => boxes.map((box) => spanning(box, anchor, screen));
  const hud = (boxes: readonly Box[]) => boxes.map((box) => dropping(box, screen));

  return [
    { name: "the battle's names and CPs", boxes: [...namesLine(screen), ...hud(at([...HUD, HUD_GAP], TOP))] },
    { name: 'the Protect Shield prompt', boxes: at([SHIELD, ...SHIELD_BESIDE], BOTTOM) },
    { name: 'the switch prompt', boxes: at([...SWITCH_PANEL, SWITCH_TITLE], BOTTOM) },
    {
      name: "the shield prompt's countdown",
      boxes: hud([around([COUNTDOWN.x, COUNTDOWN.y], COUNTDOWN.outside, TOP, screen), ...at([COUNTDOWN_NUMERAL], TOP)]),
    },
    {
      name: "the charged moves' buttons",
      boxes: PLACES.map((place) => around(place, BUTTON.radius * 1.35, BOTTOM, screen)),
    },
    {
      name: "the charged moves' names",
      boxes: at(
        BUTTON_XS.map((x) => [x - EDGE.half, NAMES[0].beside[0][0], x + EDGE.half, NAMES[1].beside[1][1]] as const),
        BOTTOM,
      ),
    },
    { name: "each side's shields", boxes: hud(at([...OWN_SHIELDS, ...OPPONENT_SHIELDS], TOP)) },
    { name: "each side's Poké Balls", boxes: hud(at([...BALLS.own, ...BALLS.opponent].map(ball), TOP)) },
    { name: 'the button to flee the battle', boxes: hud([around([FLEE.x, FLEE.y], FLEE.beyond, TOP, screen)]) },
    {
      name: "a charged move's banner",
      boxes: at([[BANNER.left, BANNER.top, BANNER.right, BANNER.bottom]], BANNER_ANCHOR),
    },
  ];
}
