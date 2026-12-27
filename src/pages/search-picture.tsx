/**
 * **Save picture**: the results' cards drawn as one PNG and handed over as a file. `picture.ts` says what goes in it
 * and where, and this draws it on a canvas, which holds every card whatever the grid has drawn.
 */

import { cloneElement, render, type VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { dated } from '../backup.js';
import { useBrieflySaid } from '../copy.js';
import { untilSilent } from '../core/browser/fetch.js';
import { httpStatus } from '../core/fetch-ok.mts';
import { download } from '../dom.js';
import { said } from '../errors.js';
import { greyed } from '../focus.js';
import { LOCALE } from '../locale.js';
import { closeOnBackdrop } from '../popover.js';
import { dayOf } from '../search/detail.js';
import {
  COLOURS,
  layOut,
  MOST_CARDS,
  SIZES,
  SPACINGS,
  textWidth,
  type PictureCard,
  type Placed,
  type Spacing,
} from '../search/picture.js';
import { KEY_PREFIX } from '../storage-namespace.js';
import { loadChoice, storeChoice } from '../stored-choice.js';
import { passOverSecond } from './search-filters.js';
import { CLOUDS, CORNERS, OVERLAYS } from './search-icons.js';

/** Where the spacing the reader last picked is kept for the next visit, by its name in `SPACINGS`. */
export const SPACING_KEY = `${KEY_PREFIX}search:picture-spacing`;

const isSpacing = (value: unknown): value is keyof typeof SPACINGS =>
  typeof value === 'string' && Object.hasOwn(SPACINGS, value);

/** The marks' height and width, and the clouds' width: twice what they are drawn at, for a picture at its sharpest. */
const MARK = 16;
const CLOUD = { width: SIZES.sprite, height: (SIZES.sprite * 15.5) / 59 };

/** One of the cards' icons as an image a canvas can draw, inked in `color`. */
async function iconImage(icon: VNode, { width, height }: { width: number; height: number }, color?: string) {
  const holder = document.createElement('div');
  const image = new Image();

  render(cloneElement(icon, { width: 2 * width, height: 2 * height, style: { color } }), holder);
  image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(holder.firstChild as Node))}`;
  await image.decode();

  return image;
}

/**
 * The pictures `cards` are drawn with by their URL, and how many failed to load, telling `onShare` how far along it is.
 * One the other site does not have is no failure: the page's card goes without it too, and saving again would not bring
 * it. Nor is one `signal` stopped.
 *
 * Fetched rather than put in an `<img>`, so that those that never arrive are given up on. All are asked for at once,
 * for the browser to queue, since most of the time goes on waiting for each to start. On a slow connection each can
 * then take as long as all of them, so it is silence from the lot that is given up on and not a slow one.
 */
async function picturesOf(cards: readonly PictureCard[], signal: AbortSignal, onShare: (share: number) => void) {
  const urls = [...new Set(cards.flatMap(({ sprite, art }) => [sprite, art]).filter((url) => typeof url === 'string'))];
  const pictures = new Map<string, ImageBitmap>();
  let done = 0;
  let failed = 0;

  await untilSilent(async (silent, hear) => {
    const either = AbortSignal.any([signal, silent]);

    await Promise.all(
      urls.map(async (url) => {
        try {
          const response = await fetch(url, { signal: either });

          if (response.ok) {
            pictures.set(url, await createImageBitmap(await hear(response).blob()));
          } else if (response.status !== 404) {
            throw new Error(httpStatus(response));
          }
        } catch (error) {
          if (!signal.aborted) {
            failed += 1;
            console.error(`${url}: ${said(error)}`);
          }
        }

        // Nor does one that was stopped move the bar, which may by now be for others.
        if (!signal.aborted) {
          done += 1;
          onShare(done / urls.length);
        }
      }),
    );
  });

  return { pictures, failed };
}

/** Frees the memory `pictures` take, some 180 MB for 700 of them, ahead of the browser's own time for it. */
function letGo(pictures: ReadonlyMap<string, ImageBitmap>) {
  for (const picture of pictures.values()) {
    picture.close();
  }
}

/** The images a card is drawn with, by the URL of a sprite or an art and by the kind of a mark. */
interface Images {
  pictures: ReadonlyMap<string, ImageBitmap>;
  marks: ReadonlyMap<string, HTMLImageElement>;
  clouds: HTMLImageElement;
}

/** Draws one card where `layOut` put it for `spacing`. */
function drawCard(
  context: CanvasRenderingContext2D,
  { card, x, y, height, stageY, name, extra }: Placed,
  spacing: Spacing,
  { pictures, marks, clouds }: Images,
  font: (size: number, weight?: number) => string,
) {
  const { sprite: size, nameLine, extraLine } = SIZES;
  const { card: across, padding, gap, top, stage } = spacing;
  const inside = textWidth(spacing);
  const middle = x + across / 2;
  const left = x + padding;
  const right = x + across - padding;
  const art = card.art === null ? undefined : pictures.get(card.art);
  const sprite = card.sprite ? pictures.get(card.sprite) : undefined;

  const box = (at: number, down: number, width: number, tall: number, radius: number) => {
    context.beginPath();
    context.roundRect(at, down, width, tall, radius);
  };

  box(x, y, across, height, 10);
  context.fillStyle = COLOURS.panel;
  context.fill();
  context.strokeStyle = COLOURS.border;
  context.stroke();

  // The art fills the stage, cropped to its shape from the top, as the page's cards have it.
  if (art !== undefined) {
    const share = Math.min(art.width / inside, art.height / stage);
    const [width, tall] = [inside * share, stage * share];

    context.save();
    box(left, stageY, inside, stage, 6);
    context.clip();
    context.drawImage(art, (art.width - width) / 2, 0, width, tall, left, stageY, inside, stage);
    context.restore();
  }

  if (card.lucky) {
    const glow = context.createRadialGradient(middle, stageY + stage / 2, 0, middle, stageY + stage / 2, stage / 2);
    const [inner, gold, edge] = COLOURS.lucky;

    // The stylesheet's 50% and 71% are of the way to the portrait's corner, and these of the way to its side.
    glow.addColorStop(0, inner);
    glow.addColorStop(0.7, gold);
    glow.addColorStop(1, edge);
    context.fillStyle = glow;
    context.fillRect(middle - stage / 2, stageY, stage, stage);
  }

  if (sprite !== undefined) {
    context.drawImage(sprite, middle - size / 2, stageY + stage - size, size, size);
  } else if (card.sprite === null) {
    context.fillStyle = COLOURS.muted;
    context.font = font(28);
    context.fillText('?', middle, stageY + stage / 2);
  }

  if (card.clouds) {
    context.drawImage(clouds, middle - CLOUD.width / 2, stageY, CLOUD.width, CLOUD.height);
  }

  for (const corner of ['top-left', 'bottom-left', 'bottom-right'] as const) {
    const kinds = card.marks.filter((kind) => CORNERS[kind] === corner);
    const from = corner === 'bottom-right' ? right - kinds.length * (MARK + 3) + 3 : left;
    const down = corner === 'top-left' ? y + padding : stageY + stage - MARK;

    kinds.forEach((kind, index) => {
      const image = marks.get(kind);
      const at = from + index * (MARK + 3);

      // On a disc of the card's own colour over the art, so that a busy one does not hide it.
      if (art !== undefined) {
        box(at - 2, down - 2, MARK + 4, MARK + 4, MARK);
        context.fillStyle = COLOURS.panel;
        context.fill();
      }

      if (image !== undefined) {
        context.drawImage(image, at, down, MARK, MARK);
      }
    });
  }

  // Over the few pictures tall enough to reach it, and the disc of a mark beside it.
  context.fillStyle = COLOURS.text;
  context.font = font(14, 700);
  context.fillText(card.number, middle, y + padding + top / 2);

  let line = stageY + stage + gap / 2;

  const write = (lines: readonly string[], tall: number) => {
    for (const words of lines) {
      // Narrowed to fit where a word alone is wider than the card.
      context.fillText(words, middle, line + tall / 2, inside);
      line += tall;
    }
  };

  context.font = font(13, 600);
  write(name, nameLine);
  context.fillStyle = COLOURS.muted;
  context.font = font(11);
  write(extra, extraLine);
}

/**
 * What `canvas` holds as a PNG, or null where the browser could not write it. Chromium writes one between two frames,
 * and puts it off for up to a second on a page that draws none, as this one does once its dialog has closed. So it is
 * asked for frames until the PNG is there.
 */
async function pngOf(canvas: HTMLCanvasElement) {
  let written = false;

  const draw = () => {
    if (!written) {
      requestAnimationFrame(draw);
    }
  };

  draw();

  const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));

  written = true;

  return png;
}

/**
 * The PNG of `cards` under `title` and the day of their export, drawn once all their pictures are `coming` no more, and
 * how many of those failed to load.
 */
async function pictureOf(
  {
    cards,
    title,
    spacing,
    exportedOn,
  }: { cards: readonly PictureCard[]; title: string; spacing: Spacing; exportedOn: Date | null },
  coming: ReturnType<typeof picturesOf>,
  signal: AbortSignal,
): Promise<{ png: Blob; failed: number }> {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');

  if (context === null) {
    throw new Error('the browser gave no canvas');
  }

  const [clouds, marks, { pictures, failed }] = await Promise.all([
    iconImage(CLOUDS, CLOUD),
    Promise.all(
      Object.entries(OVERLAYS).map(
        async ([kind, icon]) =>
          [kind, await iconImage(icon, { width: MARK, height: MARK }, COLOURS.marks[kind])] as const,
      ),
    ),
    coming,
  ]);

  signal.throwIfAborted();

  const { fontFamily } = getComputedStyle(document.body);
  const font = (size: number, weight = 400) => `${weight} ${size}px ${fontFamily}`;

  const widthIn = (style: string) => (line: string) => {
    context.font = style;

    return context.measureText(line).width;
  };

  const { heading, placed, width, height, scale } = layOut(title, cards, spacing, {
    title: widthIn(font(22, 700)),
    name: widthIn(font(13, 600)),
    extra: widthIn(font(11)),
  });

  // Sizing a canvas resets everything set on it, so this comes before the rest.
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  context.scale(scale, scale);
  context.imageSmoothingQuality = 'high';
  context.textBaseline = 'middle';
  context.fillStyle = COLOURS.bg;
  context.fillRect(0, 0, width, height);

  const { margin, titleLine } = SIZES;

  context.fillStyle = COLOURS.text;
  context.font = font(22, 700);
  heading.forEach((line, index) => context.fillText(line, margin, margin + 14 + index * titleLine, width - 2 * margin));

  if (exportedOn !== null) {
    context.fillStyle = COLOURS.muted;
    context.font = font(13);
    context.fillText(
      `As of ${dayOf(exportedOn.getTime(), { locale: LOCALE })}`,
      margin,
      margin + 38 + (heading.length - 1) * titleLine,
    );
  }

  context.textAlign = 'center';

  for (const one of placed) {
    drawCard(context, one, spacing, { pictures, marks: new Map(marks), clouds }, font);
  }

  const png = await pngOf(canvas);

  // Safari on an iPhone keeps a canvas's memory well after it is done with, and has room for only a few this large.
  canvas.width = 0;

  letGo(pictures);

  if (png === null) {
    throw new Error('the browser could not write it');
  }

  return { png, failed };
}

/**
 * The button that saves the results as a picture, with a bar while their images are fetched and a line for what went
 * wrong. It opens a dialog that asks for the picture's title first, and fetches the images meanwhile. `listed` is the
 * cards on the page, `cardOf` what the picture shows of each and `title` what it calls them where the reader gives it
 * no title of their own. Where the cards are groups, the dialog offers to leave out how many each holds: `uncounted` is
 * the title without the counts, and null for cards that are not.
 */
export function SavePicture<T>({
  listed,
  cardOf,
  title,
  uncounted,
  exportedOn,
}: {
  listed: readonly T[];
  cardOf: (one: T) => PictureCard;
  title: string;
  uncounted: string | null;
  exportedOn: Date | null;
}) {
  const [label, setLabel] = useBrieflySaid('Save picture');
  const [saving, setSaving] = useState(false);
  const [share, setShare] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Kept once it is saved, so that saving it again does not have the reader say it again.
  const [typed, setTyped] = useState('');
  const [counts, setCounts] = useState(true);
  const [spacing, setSpacing] = useState(() => loadChoice(SPACING_KEY, isSpacing) ?? 'Normal');
  const bare = !counts && uncounted !== null;
  const heading = bare ? uncounted : title;

  // What went wrong, said for as long as the page lists the cards it went wrong for.
  const [problem, setProblem] = useState<{ of: readonly T[]; words: string } | null>(null);
  const tell = (words: string) => setProblem({ of: listed, words });

  // The images asked for as the dialog opened, until it saves them or closes, and what stops those being saved.
  const early = useRef<ReturnType<typeof fetchImages> | null>(null);
  const working = useRef<AbortController | null>(null);

  function fetchImages() {
    const controller = new AbortController();

    setShare(0);

    return { of: listed, controller, coming: picturesOf(listed.map(cardOf), controller.signal, setShare) };
  }

  function dropEarly() {
    early.current?.controller.abort();
    void early.current?.coming.then(({ pictures }) => letGo(pictures));
    early.current = null;
  }

  useEffect(
    () => () => {
      dropEarly();
      working.current?.abort();
    },
    [],
  );

  function ask() {
    if (listed.length > MOST_CARDS) {
      tell(`One picture holds ${MOST_CARDS.toLocaleString(LOCALE)} cards at most. Search for fewer, or group them.`);
    } else {
      early.current = fetchImages();
      dialogRef.current?.showModal();
    }
  }

  async function save() {
    // The phone can send other cards while the dialog is open.
    if (early.current?.of !== listed) {
      dropEarly();
    }

    const { controller, coming } = early.current ?? fetchImages();
    const chosen = typed.trim() || heading;

    early.current = null;
    working.current = controller;
    setProblem(null);
    setSaving(true);

    try {
      const cards = listed.map(cardOf);

      const { png, failed } = await pictureOf(
        {
          cards: bare ? cards.map((card) => ({ ...card, number: '' })) : cards,
          title: chosen,
          spacing: SPACINGS[spacing],
          exportedOn,
        },
        coming,
        controller.signal,
      );

      // A browser takes out what a file's name cannot hold, but Chromium saves nothing under one of over 244 bytes on
      // Linux, and a character can be four.
      const named = [...chosen].slice(0, 50).join('');

      download(png, `${named} ${dated(new Date())}.png`, 'image/png');
      setLabel('Saved');

      if (failed > 0) {
        tell('Some of its images did not load. Check your connection and save it again.');
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        tell(`Could not save the picture: ${said(error)}`);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div class="saving offer">
      <button type="button" class="back" {...greyed(saving, ask)}>
        {label}
      </button>
      {saving && <progress value={share} aria-label="Drawing the picture" />}
      {/* Drawn empty until there is something to say, since a screen reader follows only a region already there. */}
      <span role="status">{problem?.of === listed && problem.words}</span>
      <dialog
        ref={dialogRef}
        class="modal naming"
        aria-labelledby="picturingLabel"
        onClose={dropEarly}
        {...closeOnBackdrop}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
            dialogRef.current?.close();
          }}
        >
          <h2 id="picturingLabel">Save picture</h2>
          <label for="pictureTitle">Title</label>
          <input
            id="pictureTitle"
            class="field"
            placeholder={heading}
            value={typed}
            autocomplete="off"
            autofocus
            onInput={(event) => setTyped(event.currentTarget.value)}
          />
          <label for="pictureSpacing">Spacing</label>
          <select
            id="pictureSpacing"
            class="field"
            value={spacing}
            onChange={(event) => {
              const picked = event.currentTarget.value as keyof typeof SPACINGS;

              setSpacing(picked);
              storeChoice(SPACING_KEY, picked);
            }}
          >
            {Object.keys(SPACINGS).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          {uncounted !== null && (
            <label class="toggle">
              <input type="checkbox" checked={counts} onChange={(event) => setCounts(event.currentTarget.checked)} />
              Show how many are in each group
            </label>
          )}
          {/* The second press of a double click would press what is behind the dialog. */}
          <div class="buttons" onClick={passOverSecond}>
            <button type="button" class="use" onClick={() => dialogRef.current?.close()}>
              Cancel
            </button>
            <button type="submit" class="confirm">
              Save
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
