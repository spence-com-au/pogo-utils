/**
 * **Save picture**: the results' cards drawn as one PNG and handed over as a file. `picture.ts` says what goes in it
 * and where, and this draws it on a canvas, which holds every card whatever the grid has drawn.
 */

import { Zip, ZipDeflate } from 'fflate';
import { cloneElement, render, type VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { dated } from '../backup.js';
import { useBrieflySaid } from '../copy.js';
import { untilSilent } from '../core/browser/fetch.js';
import { httpStatus } from '../core/fetch-ok.mts';
import { download } from '../dom.js';
import { said, sentence } from '../errors.js';
import { greyed } from '../focus.js';
import { LOCALE } from '../locale.js';
import { closeOnBackdrop } from '../popover.js';
import { passOverSecond } from '../press.js';
import { dayOf } from '../search/detail.js';
import {
  ART_SHOWN,
  COLOURS,
  GRIDS,
  layOut,
  MOST_CARDS,
  SIZES,
  TEXT_WIDTH,
  type PictureCard,
  type Placed,
} from '../search/picture.js';
import { loadChoice, storeChoice } from '../stored-choice.js';
import { CLOUDS, CORNERS, OVERLAYS } from './search-icons.js';

/** Where the limit the reader last picked is kept for the next visit, by its columns in `GRIDS`, or null for none. */
export const COLUMNS_KEY = 'search:picture-columns';

const isColumns = (value: unknown): value is number => GRIDS.some(({ columns }) => columns === value);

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

/** The URLs of the pictures `cards` are drawn with, each once. */
const urlsIn = (cards: readonly PictureCard[]) => [
  ...new Set(cards.flatMap(({ sprite, art }) => [sprite, art]).filter((url) => typeof url === 'string')),
];

/** The most pictures to ask for at once. Chromium refuses some of a few thousand, with `ERR_INSUFFICIENT_RESOURCES`. */
const AT_ONCE = 500;

/**
 * The pictures `cards` are drawn with by their URL, as files, and the URLs of those that failed to load, telling
 * `onShare` how far along it is. One the other site does not have is no failure: the page's card goes without it too,
 * and saving again would not bring it. Nor is one `signal` stopped.
 *
 * Fetched rather than put in an `<img>`, so that those that never arrive are given up on. Hundreds are asked for at
 * once, for the browser to queue, since most of the time goes on waiting for each to start. On a slow connection each
 * can then take as long as all of them, so it is silence from the lot that is given up on and not a slow one.
 */
async function picturesOf(cards: readonly PictureCard[], signal: AbortSignal, onShare: (share: number) => void) {
  const urls = urlsIn(cards);
  const left = urls.values();
  const files = new Map<string, Blob>();
  const failed = new Set<string>();
  let done = 0;

  await untilSilent(async (silent, hear) => {
    const either = AbortSignal.any([signal, silent]);

    const fetchOn = async () => {
      for (const url of left) {
        try {
          const response = await fetch(url, { signal: either });

          if (response.ok) {
            files.set(url, await hear(response).blob());
          } else if (response.status !== 404) {
            throw new Error(httpStatus(response));
          }
        } catch (error) {
          if (!signal.aborted) {
            failed.add(url);
            console.error(`${url}: ${said(error)}`);
          }
        }

        // Nor does one that was stopped move the bar, which may by now be for others.
        if (!signal.aborted) {
          done += 1;
          onShare(done / urls.length);
        }
      }
    };

    await Promise.all(Array.from({ length: AT_ONCE }, fetchOn));
  });

  return { files, failed };
}

/** The images a card is drawn with, by the URL of a sprite or an art and by the kind of a mark. */
interface Images {
  pictures: ReadonlyMap<string, ImageBitmap>;
  marks: ReadonlyMap<string, HTMLImageElement>;
  clouds: HTMLImageElement;
}

/** Draws one card where `layOut` put it. */
function drawCard(
  context: CanvasRenderingContext2D,
  { card, x, y, height, stageY, name, extra }: Placed,
  { pictures, marks, clouds }: Images,
  font: (size: number, weight?: number) => string,
) {
  const { card: across, padding, gap, top, stage, sprite: size, nameLine, extraLine } = SIZES;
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

  // The art is as tall as the stage and whole across, with a lucky one's gold round its edge, as on the page's cards.
  if (art !== undefined) {
    const shown = art.height * ART_SHOWN;
    const width = (stage * art.width) / shown;

    context.save();
    box(middle - width / 2, stageY, width, stage, 6);

    if (card.lucky) {
      context.strokeStyle = COLOURS.lucky[1];
      context.lineWidth = 4;
      context.stroke();

      // Half of the line falls inside the edge, where it would show through the art that is see-through there.
      context.fillStyle = COLOURS.panel;
      context.fill();
    }

    context.clip();
    context.drawImage(art, 0, 0, art.width, shown, middle - width / 2, stageY, width, stage);
    context.restore();
  } else if (card.lucky) {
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
      context.fillText(words, middle, line + tall / 2, TEXT_WIDTH);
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

/** The cards' icons as images a canvas can draw. */
async function iconsOf(): Promise<Pick<Images, 'marks' | 'clouds'>> {
  const [clouds, marks] = await Promise.all([
    iconImage(CLOUDS, CLOUD),
    Promise.all(
      Object.entries(OVERLAYS).map(
        async ([kind, icon]) =>
          [kind, await iconImage(icon, { width: MARK, height: MARK }, COLOURS.marks[kind])] as const,
      ),
    ),
  ]);

  return { marks: new Map(marks), clouds };
}

/**
 * The PNG of `cards` under `title` and a line of `about` them, `columns` across or as `layOut` has it. It reads the
 * pictures it needs out of `files` and frees them again, as each takes 256 KB once read and thousands would not fit in
 * a phone's memory. One it cannot read goes in `failed`.
 */
async function pictureOf(
  { cards, title, about, columns }: { cards: readonly PictureCard[]; title: string; about: string; columns?: number },
  { files, failed }: Awaited<ReturnType<typeof picturesOf>>,
  icons: Pick<Images, 'marks' | 'clouds'>,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');

  if (context === null) {
    throw new Error('the browser gave no canvas');
  }

  const pictures = new Map<string, ImageBitmap>();

  await Promise.all(
    urlsIn(cards).map(async (url) => {
      const file = files.get(url);

      if (file !== undefined) {
        try {
          pictures.set(url, await createImageBitmap(file));
        } catch (error) {
          failed.add(url);
          console.error(`${url}: ${said(error)}`);
        }
      }
    }),
  );

  const { fontFamily } = getComputedStyle(document.body);
  const font = (size: number, weight = 400) => `${weight} ${size}px ${fontFamily}`;

  const widthIn = (style: string) => (line: string) => {
    context.font = style;

    return context.measureText(line).width;
  };

  const { heading, placed, width, height, scale } = layOut(
    title,
    cards,
    { title: widthIn(font(22, 700)), name: widthIn(font(13, 600)), extra: widthIn(font(11)) },
    columns,
  );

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

  context.fillStyle = COLOURS.muted;
  context.font = font(13);
  context.fillText(about, margin, margin + 38 + (heading.length - 1) * titleLine);

  context.textAlign = 'center';

  for (const one of placed) {
    drawCard(context, one, { pictures, ...icons }, font);
  }

  const png = await pngOf(canvas);

  // Safari on an iPhone keeps a canvas's memory well after it is done with, and has room for only a few this large.
  canvas.width = 0;

  // Nor are these freed before the browser's own time for it, unless they are closed.
  for (const picture of pictures.values()) {
    picture.close();
  }

  if (png === null) {
    throw new Error('the browser could not write it');
  }

  return png;
}

/**
 * The button that saves the results as a picture, with a bar while their images are fetched and a line for what went
 * wrong. It opens a dialog that asks for the picture's title first, and fetches the images meanwhile. The dialog also
 * offers to hold each picture to so many cards, and saves as many as that takes in one ZIP, since Chromium drops any
 * downloads past ten in a second without a word. `listed` is the cards on the page, `cardOf` what the picture shows of
 * each and `title` what it calls them where the reader gives it no title of their own. Where the cards are groups, the
 * dialog offers to leave out how many each holds: `uncounted` is the title without the counts, and null for cards that
 * are not.
 *
 * Still drawn while the results are `folded` or none are `listed`, as a save stops with it, but hidden unless a save is
 * under way or has gone wrong.
 */
export function SavePicture<T>({
  folded,
  listed,
  cardOf,
  title,
  uncounted,
  exportedOn,
}: {
  folded: boolean;
  listed: readonly T[];
  cardOf: (one: T) => PictureCard;
  title: string;
  uncounted: string | null;
  exportedOn: Date | null;
}) {
  const [label, setLabel] = useBrieflySaid('Save picture');
  const [saving, setSaving] = useState(false);

  // How many of the images are fetched and of the pictures drawn, each from 0 to 1.
  const [share, setShare] = useState(0);
  const [drawn, setDrawn] = useState(0);

  const dialogRef = useRef<HTMLDialogElement>(null);

  // Kept once it is saved, so that saving it again does not have the reader say it again.
  const [typed, setTyped] = useState('');
  const [counts, setCounts] = useState(true);
  const bare = !counts && uncounted !== null;
  const heading = bare ? uncounted : title;
  const [across, setAcross] = useState(() => loadChoice(COLUMNS_KEY, isColumns));
  const grid = GRIDS.find(({ columns }) => columns === across);
  const limit = grid === undefined ? MOST_CARDS : grid.columns * grid.rows;
  const total = Math.ceil(listed.length / limit);

  const listedNow = useRef(listed);

  listedNow.current = listed;

  // What went wrong, said until the page next lists other cards, as it is then those that saving again would save. The
  // ones it lists as this is said can be other than the ones saved, since the search can be changed meanwhile.
  const [problem, setProblem] = useState<{ beside: readonly T[]; words: string } | null>(null);
  const tell = (words: string) => setProblem({ beside: listedNow.current, words });
  const told = problem?.beside === listed ? problem.words : null;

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
    early.current = null;
  }

  useEffect(
    () => () => {
      dropEarly();
      working.current?.abort();
    },
    [],
  );

  // The phone can send other cards while the dialog is open. Left open with none of them listed, and so hidden, it
  // would block the page with nothing to see.
  useEffect(() => {
    if (listed.length === 0 && dialogRef.current?.open) {
      dialogRef.current.close();
    }
  }, [listed]);

  function ask() {
    early.current = fetchImages();
    dialogRef.current?.showModal();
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
    setDrawn(0);
    setSaving(true);

    try {
      const cards = listed.map(cardOf).map((card) => (bare ? { ...card, number: '' } : card));
      const day = exportedOn === null ? [] : [`As of ${dayOf(exportedOn.getTime(), { locale: LOCALE })}`];
      const [icons, pictures] = await Promise.all([iconsOf(), coming]);

      // A browser takes out what a file's name cannot hold, but nothing does for those in a ZIP, where a slash would
      // make a folder. Nor does Chromium save anything under one of over 244 bytes on Linux, and a character can take
      // four.
      const named = [...chosen.replaceAll(/[\\/:*?"<>|]/g, '_')].slice(0, 50).join('');
      const name = `${named} ${dated(new Date())}`;

      // Into a blob as it is written, for the browser to keep out of the page's memory: hundreds of pictures come to
      // hundreds of megabytes.
      const written: Blob[] = [];
      const zip = new Zip((_, bytes) => written.push(new Blob([bytes])));

      for (let at = 0; at < total; at += 1) {
        const part = total === 1 ? [] : [`${at + 1} of ${total}`];

        const png = await pictureOf(
          {
            cards: cards.slice(at * limit, (at + 1) * limit),
            title: chosen,
            about: [...day, ...part].join(' · '),
            columns: grid?.columns,
          },
          pictures,
          icons,
        );

        controller.signal.throwIfAborted();
        setDrawn((at + 1) / total);

        if (total === 1) {
          download(png, `${name}.png`, 'image/png');
        } else {
          // Numbered to one length, so that they are in order wherever they are listed by name.
          const number = String(at + 1).padStart(String(total).length, '0');

          // A PNG is compressed already. It is deflated at no level rather than stored, since Java cannot read a stored
          // file whose length comes after it, as in a ZIP written this way.
          const file = new ZipDeflate(`${name} (${number} of ${total}).png`, { level: 0 });

          zip.add(file);
          file.push(new Uint8Array(await png.arrayBuffer()), true);
        }
      }

      if (total > 1) {
        zip.end();
        download(new Blob(written), `${name}.zip`, 'application/zip');
      }

      setLabel('Saved');

      if (pictures.failed.size > 0) {
        tell('Some of its images did not load. Check your connection and save it again.');
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        tell(sentence(`Could not save the picture: ${said(error)}`));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div class="saving offer" hidden={(folded || listed.length === 0) && !saving && told === null}>
      <button
        type="button"
        class={label === 'Saved' ? 'back worked' : 'back'}
        {...greyed(saving || listed.length === 0, ask)}
      >
        {label}
      </button>
      {saving && <progress value={(share + drawn) / 2} aria-label="Drawing the picture" />}
      {/* Drawn empty until there is something to say, since a screen reader follows only a region already there. */}
      <span role="status">{told}</span>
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
          <label for="pictureLimit">Cards in each picture</label>
          <select
            id="pictureLimit"
            class="field"
            value={across ?? ''}
            onChange={(event) => {
              const picked = Number(event.currentTarget.value) || null;

              setAcross(picked);
              storeChoice(COLUMNS_KEY, picked);
            }}
          >
            <option value="">
              {listed.length > MOST_CARDS ? `${MOST_CARDS.toLocaleString(LOCALE)} (the most)` : 'No limit'}
            </option>
            {GRIDS.map(({ columns, rows }) => (
              <option key={columns} value={columns}>
                {columns * rows} ({columns} × {rows})
              </option>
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
              {total > 1 ? `Save ${total} in a ZIP` : 'Save'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
