/**
 * What a battle's text says: the two names along the top, ours and the opponent's, the CP beside each, and the charged
 * move printed under each button. Our name is the species unless the Pokémon has a nickname, the opponent's always.
 *
 * Read off a stream frame, 360 wide, by cropping each band and scaling it up for Tesseract. Measured on the committed
 * frames, each name and each move comes out whole, lit buttons and unlit alike, where OCR of the whole frame drops
 * most of them into the artwork around them. About 35ms a band, so it is done every few seconds rather than every
 * frame. Each CP is read from a crop of its own, in about 7ms while the names are.
 */

import { closest, distance, fielded, type GameData } from '../../core/game-master.mts';
import { BOTTOM, down, spanning, TOP, type Area, type Size } from '../../core/layout.mts';
import { fold, ocr, ocrLine, type Line } from '../../core/ocr.mts';
import { crop, enlarge, scale, type Image } from '../../core/png.mts';
import { BANNER_ANCHOR, BANNERS, BUTTON_XS, dropping, hudTop, LAYOUTS, layoutsOf, namesLine } from './recognise.mts';
import { chargedPool, formsOf, type Typing } from './strategy.mts';

export interface Sighting {
  /** Our species, or null where a nickname stands in its place. */
  own: string | null;
  opponent: string | null;

  /** Each side's CP, or null where it was not read. */
  ownCp: number | null;
  opponentCp: number | null;

  /** Each side's types, as `readTypes` reads the icons above its panel, or null where they were not read. */
  ownTypes: Typing | null;
  opponentTypes: Typing | null;

  /** The move under each button whose label was read, by the button's x. */
  moves: Map<number, string>;
}

/** A read run beside the battle: `done` once it has finished, or failed, the failure thrown where the read is used. */
export interface Reading<T> {
  done?: T | { error: unknown };
}

/** Sets `reading`'s `done` once `read` has finished or failed. */
export function settle<T>(reading: Reading<T>, read: Promise<T>): void {
  void read.then(
    (done) => (reading.done = done),
    (error: unknown) => (reading.done = { error }),
  );
}

/** A sighting of nothing yet, which a battle starts from. */
export const unseen = (): Sighting => ({
  own: null,
  opponent: null,
  ownCp: null,
  opponentCp: null,
  ownTypes: null,
  opponentTypes: null,
  moves: new Map(),
});

/**
 * The HUD's line of names, pinned to the top, and the labels beneath the buttons, lit or not, pinned to the foot:
 * across as fractions of the screen's width, and down as widths from the edge each is pinned to.
 */
const NAMES = { top: 0.1393, bottom: 0.19 } as const;
const LABELS = { left: 0.05, right: 0.95, top: -0.1583, bottom: -0.0317 } as const;

/**
 * Where each side's CP is across the line of names: ours ends where our panel does and theirs begins where theirs does,
 * whatever the names. On a Pixel 4 XL, a Pixel 8 Pro and a Pixel 11 Pro XL alike, one of four digits is from 0.278 to
 * 0.395 across for ours and from 0.606 to 0.722 for theirs.
 */
const CPS = { own: { left: 0.267, right: 0.4 }, opponent: { left: 0.6, right: 0.733 } } as const;

/**
 * The label of a Mega's mega move, under its button raised between the other two: `FUTURE SIGHT+` at 713 to 719 of 802
 * on a Pixel 8 Pro and how effective it is at 727 to 733, between 0.39 and 0.61 across, clear of the outer buttons'
 * rims. Never seen lit, so taken down as far again as a lit label falls below an unlit one under the other buttons.
 */
const RAISED = { left: 0.32, right: 0.68, top: -0.26, bottom: -0.165 } as const;

/**
 * How far a label's centre may sit from a button's and still be its label: a pair's labels are 0.38 apart, and a long
 * name centred under one spans about 0.15 either side. A pair's outer button and a Mega's on the same side are only
 * 0.096 apart, within reach of the same label, which goes to the nearer.
 */
const LABEL_REACH = 0.12;

/**
 * A CP as the HUD prints it, `CP 2495`. OCR can run it into the name beside it, or into the other side's CP when the
 * sky between the panels is dark, `cP 4139 ne CP 4163` at night. It is read from `CPS` and only left out of the names
 * here: of the 196 CPs on the committed frames, the names' band gives 10 wrong, such as 3612 for 3812, and 17 not at
 * all, where the crops give every one right.
 */
const CP = /c\s*p\s*(\d{2,4})\b/gi;

/**
 * The species a line of the names' band names, nearest it as `closest` has it: its CP no part of it, since a name as
 * long as `Mega Mewtwo Y` runs into its CP in one line, and `¥` a Y, which is how OCR read that name's Y in 26 of 99
 * reads off a GO Battle League run on a Pixel 8 Pro. Null where another species is as near, as Mega Mewtwo X is to a
 * `Mega Mewtwo` read with its Y missing: taken, the first of the two would be logged as a switch to it and back. Not
 * where the two are one name once folded, as Nidoran♀ and Nidoran♂ are, which no read can tell apart: the first of
 * them stands, as `closest` has it.
 */
function speciesNamed(text: string, data: GameData): string | null {
  const name = text.replaceAll(CP, ' ').replaceAll('¥', 'Y');
  const { species } = fielded(data);
  const found = closest(name, species, (s) => s);

  if (found === null) {
    return null;
  }

  const near = distance(name, found);

  return species.some((s) => distance(name, s) === near && distance(s, found) > 0) ? null : found;
}

/**
 * A side's name once a read has named it `read`, after `seen`: still the Mega where the read is of its base form alone.
 * Runs took Mega Mewtwo Y for Mewtwo 5 times in the 86 battles recorded on 2026-12-30 and 31, OCR reading `Mewtwo ¥`,
 * nearer Mewtwo than itself, where a streak of light crossed the start of it. Only a Mega's or a Primal's name has
 * another species' in it, its own base form's, and `seen` is forgotten where the bars or a tap of ours show one Pokémon
 * give way to another.
 */
const standing = (read: string | null, seen: string | null) =>
  read !== null && seen?.split(' ').includes(read) ? seen : (read ?? seen);

/** The CP that `image` is a crop of, or null where it shows none. */
async function cpIn(image: Image): Promise<number | null> {
  const [cp] = ((await ocrLine(image)) ?? '').matchAll(CP);

  return cp ? Number(cp[1]) : null;
}

/**
 * How wide a label's letter is, as a fraction of the screen's width: 0.019 to 0.023 across Hydro Pump, Avalanche,
 * Shadow Sneak and Crunch on the committed frames. A label's line can run on past it at either end: Crunch's from 0.42
 * to 0.89, OCR taking in the Tyranitar to its right, and Behemoth Blade's from 0.05, the band's own edge, to 0.44, over
 * nothing but grass. The other end is still the name's, so a name is taken to be at whichever end puts it nearer a
 * button. Of 465 labels read off five GO Battle League battles on a Pixel 11 Pro XL, the left end alone put 72 under
 * another button, and this none.
 */
const LETTER = 0.022;

/**
 * What the line beneath a move can say of how effective it is, a neutral hit saying nothing. OCR splits it into pieces
 * where the artwork behind breaks it up, and a piece of a few letters can be within `closest`'s slack of a short move:
 * `TIVE` and `IVE`, its end, are each one edit from Dive.
 */
const EFFECTIVENESS = ['Super Effective', 'Not Very Effective'];

const band = (
  image: Image,
  box: { left?: number; right?: number; top: number; bottom: number },
  anchor: number,
  factor: number,
  larger = scale,
) => {
  const left = Math.round((box.left ?? 0) * image.width);
  const top = Math.round(down(box.top, anchor, image) * image.height);
  const width = Math.round((box.right ?? 1) * image.width) - left;
  const height = Math.round(down(box.bottom, anchor, image) * image.height) - top;

  return { image: larger(crop(image, left, top, width, height), factor), left, width, factor };
};

/** Where `x` of a band falls across the screen, as a fraction of its width. */
const across = (x: number, { left, factor }: { left: number; factor: number }, image: Image) =>
  (left + x / factor) / image.width;

/**
 * What the battle's text says on `image`. `species` is ours where an earlier frame's HUD named it, which the labels are
 * matched among, as the name on this frame is: Gengar's `SLUDGE BOMB` read short as `SLUDGE B` was nearer Sludge, which
 * Gengar cannot hold, than Sludge Bomb, and the move thrown flipped between them read to read. Unnamed — nicknamed, the
 * species no more than the party's guess, which the labels are what correct — every charged move is a label it could
 * be.
 */
export async function readBattle(
  image: Image,
  data: GameData,
  read: (image: Image) => Promise<Line[]> = ocr,
  species: string | null = null,
): Promise<Sighting> {
  // Every band is cropped before the first read, since `stream.mts` frees the frame two frames on, while OCR runs.
  const top = hudTop(image);
  const names = band(image, NAMES, top, 2);
  const ownCpBand = band(image, { ...NAMES, ...CPS.own }, top, 2, enlarge);
  const opponentCpBand = band(image, { ...NAMES, ...CPS.opponent }, top, 2, enlarge);
  const labels = band(image, LABELS, BOTTOM, 3);
  const raised = band(image, RAISED, BOTTOM, 3);

  const [nameLines, ownCp, opponentCp] = await Promise.all([
    read(names.image),
    cpIn(ownCpBand.image),
    cpIn(opponentCpBand.image),
  ]);
  const sighting = { ...unseen(), ownCp, opponentCp };

  // The HUD draws our name before our CP and theirs after theirs, so a line holds ours only if it starts left of
  // `CPS.own`, and theirs only if it ends right of `CPS.opponent`, and what is past the CP is no part of either. Sky or
  // a CP misread beside theirs can be near a name: the `See` of `See CP 5113` and the `seer` of a `CP 3821` read as `,
  // seer` are each one edit from Seel. A line can hold both, as `B Mega MewtwoY CP 7267 A CP 7267 Mega Mewtwo ¥` does.
  for (const line of nameLines) {
    const cps = [...line.text.matchAll(CP)];

    if (across(line.left, names, image) < CPS.own.left) {
      sighting.own ??= speciesNamed(line.text.slice(0, cps.at(0)?.index), data);
    }

    if (across(line.left + line.width, names, image) > CPS.opponent.right) {
      sighting.opponent ??= speciesNamed(line.text.slice(cps.at(-1)?.index), data);
    }
  }

  const own = standing(sighting.own, species);
  const forms = own === null ? [] : formsOf(data, { species: own });
  const charged = (own === null ? data.moves : forms.flatMap((form) => form.moves))
    .filter((move) => !move.fast && move.name in data.combat)
    .map((move) => move.name);

  // Beneath each move is how effective it is, which matches no move whole. A piece of it can, and is dropped for being
  // no further from some stretch of that line than from the move: `TIVE` is no distance within SUPER EFFECTIVE and one
  // from Dive, where `DIVE` read whole is one and none.
  const movesIn = async ({ image: lines }: typeof labels, among = charged) =>
    (await read(lines)).flatMap((line) => {
      const move = closest(line.text, among, (name) => name);

      return !move || EFFECTIVENESS.some((said) => distance(line.text, said, true) <= distance(line.text, move))
        ? []
        : [{ line, move }];
    });

  // Only the buttons it can have: with a mega move the outer two of three, the middle one's label being in `raised`,
  // and without one the pair or the one between. A name run on too far can lie nearest a button of the other layout's.
  // A species with a Mega holding one may be that Mega misread, as `standing` says, and so may have any of them.
  const [first, middle, last] = LAYOUTS[2];
  const mega = forms.flatMap((form) => form.megaMove ?? []);
  const unsure =
    own === null || data.megas.some((form) => form.megaMove !== undefined && form.species.split(' ').includes(own));
  const buttons = unsure ? BUTTON_XS : mega.length > 0 ? [first, last] : [...LAYOUTS[0], ...LAYOUTS[1]];

  for (const { line, move } of await movesIn(labels)) {
    const start = (labels.left + line.left / labels.factor) / image.width;
    const end = start + line.width / labels.factor / image.width;
    const half = Math.min(end - start, move.length * LETTER) / 2;
    const [nearest] = buttons
      .flatMap((x) => [start + half, end - half].map((at) => ({ x, off: Math.abs(at - x) })))
      .filter(({ off }) => off <= LABEL_REACH)
      .sort((a, b) => a.off - b.off);

    if (nearest) {
      sighting.moves.set(nearest.x, move);
    }
  }

  // The mega move's label, read only for a Mega of ours whose mega move is known, and only where an outer button of
  // three is labelled: elsewhere the band holds whatever another layout's buttons draw there, one move's own button
  // among it. Matched to that move alone: among the rest, `FUTURE SIGHT+` is one edit from the Future Sight Armored
  // Mewtwo holds.
  if (mega.length > 0 && (sighting.moves.has(first) || sighting.moves.has(last))) {
    for (const { move } of await movesIn(raised, mega)) {
      sighting.moves.set(middle, move);
    }
  }

  return sighting;
}

const USED = /^(.*?)\s*used\s*([^!]*)/i;

/**
 * Where across the screen `Get Ready!` is read: the pill it is drawn in, 0.339 to 0.656 of the width on both phones,
 * narrower than any banner's. Read with the sky either side, as a banner is, it went unread over bright cloud, `la` and
 * `at` on frames that show it plainly, where the pill alone read it on every one.
 */
const PILL = { left: 0.34, right: 0.66 } as const;

/**
 * The charged move the banner says `opponent` used, matched to one its species can hold, or null where no banner is up,
 * it names another Pokémon — ours, each side's moves having one — or the move is not one of its. A mirror match, both
 * sides the same species, says nothing of whose move it was, and so is not read.
 */
export async function readBanner(
  image: Image,
  data: GameData,
  { own, opponent }: { own: string | null; opponent: string | null },
  readLine: (image: Image) => Promise<string | null> = ocrLine,
): Promise<string | null> {
  if (opponent === null || own === opponent) {
    return null;
  }

  // Every band is cropped before the first read, since `stream.mts` frees the frame two frames on, while OCR is
  // running.
  const bands = BANNERS.map((place) => band(image, place, BANNER_ANCHOR, 3).image);

  for (const banner of bands) {
    const [, who = '', what = ''] = USED.exec((await readLine(banner)) ?? '') ?? [];

    // Whatever the pill's edge read as runs on before the name, so the name is the words at the end, as many as it has.
    const words = fold(who).split(' ').slice(-fold(opponent).split(' ').length).join(' ');

    if (closest(words, [opponent], (name) => name)) {
      const charged = formsOf(data, { species: opponent }).flatMap(chargedPool);

      return closest(what, [...new Set(charged)], (name) => name);
    }
  }

  return null;
}

/**
 * Whether `image` shows `Get Ready!`, which our charged move's minigame opens with, in the pill a banner is drawn in
 * and in either place it has been. Nothing else the battle draws says `Ready`, the opponent's minigame being hidden
 * from us. Over 6,935 frames of charged moves under way, a tenth of a second apart, from 120 of the opponent's throws
 * to ours after it in 18 kept runs, OCR read it before 106 of the 109 minigames and on no other frame: two drew no
 * pill, and the touch rings of our own swipes covered the third.
 */
export async function readGetReady(image: Image): Promise<boolean> {
  // Every band is cropped before the first read, since `stream.mts` frees the frame two frames on, while OCR is
  // running.
  const bands = BANNERS.map((place) => band(image, { ...PILL, ...place }, BANNER_ANCHOR, 3).image);

  for (const banner of bands) {
    if (/\bready\b/.test(fold((await ocrLine(banner)) ?? ''))) {
      return true;
    }
  }

  return false;
}

/** The last CPs read of each side's Pokémon, by the name read with them. */
export type Cps = Readonly<Record<'own' | 'opponent', Map<string, readonly number[]>>>;

/**
 * How many of a Pokémon's last CPs read its CP is taken from: enough to outvote a misread, and few enough that a CP
 * that changed under one name, as a second of the species would show, takes over at its third read.
 */
const CP_READS = 5;

/**
 * The CP of the one out, `name` as far as is known and `seen` its CP so far, with `cp` just read of it, or null where
 * none was: the one read most often of the last `CP_READS` of that name, and the first of those read as often. OCR gets
 * a digit of a CP wrong now and then, on a HUD as clear as any. Without a name, as a nickname leaves ours, another CP
 * can be another Pokémon, so the last read stands.
 */
function cpOf(kept: Cps['own'], name: string | null, cp: number | null, seen: number | null): number | null {
  if (name === null) {
    return cp ?? seen;
  }

  const reads = [kept.get(name) ?? [], cp ?? []].flat().slice(-CP_READS);
  const times = (one: number) => reads.filter((read) => read === one).length;
  kept.set(name, reads);

  return reads.toSorted((a, b) => times(b) - times(a))[0] ?? null;
}

/**
 * What is known after another read: what it read, and what earlier reads did that it did not, each side's CP by `cpOf`.
 * A Pokémon has one layout of buttons — the one centred, the pair, or a Mega's three — so a label read under one layout
 * drops any left from those it rules out, which a label read once off a frame mid-transition would otherwise hold
 * against the buttons for the rest of the Pokémon's turn out.
 */
export function merge(seen: Sighting, read: Sighting, cps: Cps): Sighting {
  const layouts = layoutsOf(read.moves.keys());
  const kept = [...seen.moves].filter(([x]) => layouts.some((layout) => layout.includes(x)));
  const own = standing(read.own, seen.own);
  const opponent = standing(read.opponent, seen.opponent);

  return {
    own,
    opponent,
    ownCp: cpOf(cps.own, own, read.ownCp, seen.ownCp),
    opponentCp: cpOf(cps.opponent, opponent, read.opponentCp, seen.opponentCp),
    ownTypes: read.ownTypes ?? seen.ownTypes,
    opponentTypes: read.opponentTypes ?? seen.opponentTypes,
    moves: new Map([...kept, ...read.moves]),
  };
}

/** The bands OCR reads, for `overlay.mts`: each is cropped whole and read as one, so the whole of it is needed. */
export function areas(screen: Size): Area[] {
  const box = ({ left = 0, right = 1, top, bottom }: { left?: number; right?: number; top: number; bottom: number }) =>
    [left, top, right, bottom] as const;

  return [
    {
      name: "the battle's names and CPs",
      boxes: [dropping(spanning(box(NAMES), TOP, screen), screen), ...namesLine(screen)],
    },
    { name: "the charged moves' names", boxes: [spanning(box(LABELS), BOTTOM, screen)] },
    { name: "a Mega's mega move's name", boxes: [spanning(box(RAISED), BOTTOM, screen)] },
    {
      name: "the opponent's charged move banner",
      boxes: BANNERS.map((place) => spanning(box(place), BANNER_ANCHOR, screen)),
    },
  ];
}
