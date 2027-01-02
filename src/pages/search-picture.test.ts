/**
 * What **Save picture** draws of the results and hands over, and what it says where it cannot. The canvas here notes
 * the words and the pictures it is told to draw, there being no browser to draw them.
 */

import { Element as XmlElement, XMLSerializer } from '@xmldom/xmldom';
import { unzipSync } from 'fflate';
import { h, options, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { download } from '../dom.js';
import { inventoryStore } from '../inventory-store.js';
import { judging } from '../search/judge.js';
import { ART_SHOWN, COLOURS, MOST_CARDS, type PictureCard } from '../search/picture.js';
import type { Node } from '../search/tree.js';
import type { GroupField } from '../search/view.js';
import { drawn, fill, press, send } from '../testing/drawn.js';
import { byForm, NOW } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { all, treeOf } from '../testing/search.js';
import { installFakeStorage } from '../testing/storage.js';
import type { Row } from '../inventory/snapshot.mts';
import { COLUMNS_KEY, SavePicture } from './search-picture.js';
import { Results } from './search-results.js';

// They measure the page, which wants a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useLayoutEffect() {} }));

vi.mock('../dom.js', async (original) => ({ ...(await original<object>()), download: vi.fn() }));

// So that the limit one test picks is not kept for the next.
beforeEach(() => void installFakeStorage());

/** Whether a point is in a box made larger by `more` on every side, its round corners left out. */
const within =
  ([left = 0, top = 0, width = 0, height = 0]: readonly number[], more = 0) =>
  (x: number, y: number) =>
    x > left - more && x < left + width + more && y > top - more && y < top + height + more;

/**
 * The results of a search for all of `rows`, each picture they ask for answered with `status`, in a browser that
 * `writes` what is drawn as a PNG.
 */
function results(
  rows: readonly Row[],
  {
    group = [],
    status = 200,
    answer = async () => {},
    folded = false,
    writes = true,
  }: {
    group?: GroupField[];
    status?: number;
    answer?: () => Promise<void>;
    folded?: boolean;
    writes?: boolean;
  } = {},
) {
  const words: string[] = [];
  const pictures: string[] = [];
  const cropped: number[][] = [];
  const asked: { url: string; signal: AbortSignal }[] = [];
  const gradient = { addColorStop() {} };
  const painted: { color: unknown; over: (x: number, y: number) => boolean }[] = [];
  let shape: number[] = [];

  const context = new Proxy({} as Record<string, unknown>, {
    get: (set, name) =>
      ({
        measureText: (text: string) => ({ width: text.length * 7 }),
        fillText: (text: string) => void words.push(text),
        drawImage: ({ url }: { url?: string }, ...at: number[]) => {
          if (url !== undefined) {
            pictures.push(url);
          }

          if (at.length > 4) {
            cropped.push(at);
          }
        },
        createRadialGradient: () => gradient,
        roundRect: (...at: number[]) => void (shape = at),
        fill: () => void painted.push({ color: set.fillStyle, over: within(shape) }),
        stroke: () => {
          const half = Number(set.lineWidth ?? 1) / 2;
          const [outer, inner] = [within(shape, half), within(shape, -half)];

          painted.push({ color: set.strokeStyle, over: (x, y) => outer(x, y) && !inner(x, y) });
        },
      })[String(name)] ??
      set[String(name)] ??
      (() => {}),
  });

  const png = new Blob(['a picture']);

  const canvas = {
    getContext: () => context,
    toBlob: (done: (blob: Blob | null) => void) => done(writes ? png : null),
  };

  inventoryStore.rows = rows;
  inventoryStore.exportedOn = new Date(2026, 10, 30);
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(download).mockClear();
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { baseURI: 'https://pogo-utils.com/' });
  vi.stubGlobal('history', { state: null });
  vi.stubGlobal('XMLSerializer', XMLSerializer);
  vi.stubGlobal('requestAnimationFrame', () => {});
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
  vi.stubGlobal('getComputedStyle', () => ({ fontFamily: 'sans-serif' }));
  vi.stubGlobal(
    'Image',
    class {
      async decode() {}
    },
  );
  vi.stubGlobal('fetch', async (url: string, { signal }: { signal: AbortSignal }) => {
    asked.push({ url, signal });
    await Promise.race([
      answer(),
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason as Error))),
    ]);

    return new Response(url, { status });
  });
  vi.stubGlobal('createImageBitmap', async (served: Blob) => ({
    url: await served.text(),
    width: 256,
    height: 256,
    close() {},
  }));
  onTestFinished(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const of = (tree: Node) =>
    h(Results, {
      query: '',
      tree,
      filters: new Map(),
      view: { group, sort: [{ by: 'number', reversed: false }] },
      folded,
      onFold() {},
      local: false,
      canCopy: true,
      onOpened() {},
      onPast() {},
      rows,
      data: DATA,
      judge: judging({ rows, data: DATA, now: NOW }),
    });

  const page = drawn(of(all()));

  const { ownerDocument } = page;

  vi.stubGlobal('document', {
    body: null,
    baseURI: 'https://pogo-utils.com/',
    createElement: (tag: string) => (tag === 'canvas' ? canvas : ownerDocument.createElement(tag)),
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
  });
  Object.assign(XmlElement.prototype, { querySelector: () => null });

  const button = [...page.getElementsByTagName('button')].find(({ textContent }) => textContent === 'Save picture');
  const said = [...page.getElementsByTagName('span')].find((line) => line.getAttribute('role') === 'status');

  const [form] = page.getElementsByTagName('form');
  const box = [...page.getElementsByTagName('input')].find((one) => one.getAttribute('id') === 'pictureTitle');
  const counts = [...page.getElementsByTagName('label')].find((one) => one.textContent?.includes('in each group'));
  const dialog = { showModal: vi.fn(), close: vi.fn() };

  if (form !== undefined) {
    Object.assign(form.parentNode as object, dialog);
  }

  /** Presses the button and then the dialog's, with `title` typed, what comes of it later being drawn as it does. */
  const save = (title?: string) => {
    press(button as Element);

    if (title !== undefined) {
      fill(box as Element, title);
    }

    send(form as Element, { type: 'submit', preventDefault() {} });
    options.debounceRendering = (draw) => draw();
  };

  return {
    page,
    words,
    pictures,
    cropped,

    /** The last colour painted at a point of the picture, the pictures drawn there left out. */
    colorAt: (x: number, y: number) => painted.findLast(({ over }) => over(x, y))?.color,

    asked,
    png,
    button,
    box,
    limit: [...page.getElementsByTagName('select')].find((one) => one.getAttribute('id') === 'pictureLimit'),
    counts: counts?.firstChild,
    dialog,
    form,
    save,
    said: () => said?.textContent,
    hidden: () => (button?.parentNode as Element).hasAttribute('hidden'),

    /** Draws the results again, of a search for `tree`. */
    change: (tree: Node) => render(of(tree), page),
  };
}

/** The button by itself, to draw again as the results are folded and unfolded, with its pictures answered as above. */
function alone(answers: Parameters<typeof results>[1]) {
  const card: PictureCard = {
    name: 'Pikachu',
    number: 'CP 10',
    extra: '',
    lucky: false,
    clouds: false,
    marks: [],
    sprite: 'pikachu.png',
    art: null,
  };
  const listed = [card];
  const at = (folded: boolean) =>
    h(SavePicture<PictureCard>, {
      folded,
      listed,
      cardOf: (one) => one,
      title: '1 Pokémon',
      uncounted: null,
      exportedOn: null,
    });

  results([], answers);

  const page = drawn(at(false));
  const [form] = page.getElementsByTagName('form');

  Object.assign(form?.parentNode as object, { showModal() {}, close() {} });

  return {
    fold: (folded: boolean) => render(at(folded), page),
    hidden: () => (page.firstChild as Element).hasAttribute('hidden'),
    said: () => page.getElementsByTagName('span')[0]?.textContent,
    save: () => {
      press(page.getElementsByTagName('button')[0] as Element);
      send(form as Element, { type: 'submit', preventDefault() {} });
      options.debounceRendering = (draw) => draw();
    },
  };
}

const pikachu = byForm('PikachuNormal');

/** How long to wait for a save of hundreds of cards, which a busy machine can take over the usual second for. */
const LARGE = { timeout: 4000 };

test('saves every Pokémon found by its species, whatever the reader calls it, with its picture', async () => {
  const rows = Array.from({ length: 100 }, (_, index) => ({ ...pikachu, index, nickname: 'Sparky', cp: 1000 + index }));
  const { words, pictures, png, save, said } = results(rows);

  save();
  await vi.waitFor(() => expect(download).toHaveBeenCalledWith(png, '100 Pokémon 2026-12-01.png', 'image/png'));

  expect(words.slice(0, 2)).toEqual(['100 Pokémon', expect.stringMatching(/^As of .*2026$/)]);
  expect(words.filter((word) => word.startsWith('CP '))).toHaveLength(100);
  expect(words.filter((word) => word === 'Pikachu')).toHaveLength(100);
  expect(words).not.toContain('Sparky');
  expect(pictures).toHaveLength(100);
  expect(new Set(pictures)).toEqual(new Set([expect.stringMatching(/pm25\.icon\.png$/)]));
  expect(said()).toBe('');
});

test('saves the groups with how many each holds where the results are grouped', async () => {
  const rows = [pikachu, { ...pikachu, index: 50 }, byForm('CharmanderNormal')];
  const { words, save } = results(rows, { group: ['species'] });

  save();
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  expect(words[0]).toBe('3 Pokémon · 2 groups');
  expect(words.slice(2)).toEqual(['×1', 'Charmander', '×2', 'Pikachu']);
});

test('draws a background’s art whole across and in its own shape', async () => {
  const { cropped, save } = results([{ ...pikachu, background: 'location', backgroundImage: 'lc_GoFest2024_madrid' }]);

  save();
  await vi.waitFor(() => expect(download).toHaveBeenCalled());

  const [[left, top, width, height, , , across, down] = []] = cropped;

  expect([left, top, width, height]).toEqual([0, 0, 256, 256 * ART_SHOWN]);
  expect(Number(across) / Number(down)).toBeCloseTo(Number(width) / Number(height));
});

test('draws the gold frame of a lucky Pokémon outside the edge of its background alone, on every side', async () => {
  // Some art is see-through along its foot, where the frame was twice as thick for showing through it (#3660).
  const { cropped, colorAt, save } = results([
    { ...pikachu, lucky: true, background: 'location', backgroundImage: 'lc_GoFest2024_madrid' },
  ]);

  save();
  await vi.waitFor(() => expect(download).toHaveBeenCalled());

  const [left = 0, top = 0, width = 0, height = 0] = cropped[0]?.slice(4) ?? [];

  /** The colour `away` outwards from the middle of each side of the art: its top, its right, its foot and its left. */
  const sides = (away: number) => [
    colorAt(left + width / 2, top - away),
    colorAt(left + width + away, top + height / 2),
    colorAt(left + width / 2, top + height + away),
    colorAt(left - away, top + height / 2),
  ];

  expect(sides(1)).toEqual(Array(4).fill(COLOURS.lucky[1]));
  expect(sides(-1)).toEqual(Array(4).fill(COLOURS.panel));
});

test('leaves out how many each group holds where that is unticked, which only groups have to untick', async () => {
  const rows = [pikachu, { ...pikachu, index: 50 }, byForm('CharmanderNormal')];
  const { words, box, counts, save } = results(rows, { group: ['species'] });

  expect(box?.getAttribute('placeholder')).toBe('3 Pokémon · 2 groups');
  send(counts as Element, { type: 'change', currentTarget: { checked: false } });
  expect(box?.getAttribute('placeholder')).toBe('2 groups');
  save();
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  expect(words[0]).toBe('2 groups');
  expect(words.slice(2).filter(Boolean)).toEqual(['Charmander', 'Pikachu']);

  expect(results(rows).counts).toBeUndefined();
});

test('goes on to more pictures past the limit picked, each saying which it is, and saves them in one ZIP', async () => {
  const rows = Array.from({ length: 200 }, (_, index) => ({ ...pikachu, index, cp: 1000 + index }));
  const { words, asked, png, form, limit, save, said } = results(rows);
  const parts = Array.from({ length: 12 }, (_, index) => index + 1);

  send(limit as Element, { type: 'change', currentTarget: { value: '3' } });
  expect(form?.textContent).toContain('Save 12 in a ZIP');
  save('Trades: Sam/Alex');
  await vi.waitFor(() => expect(download).toHaveBeenCalled());

  expect(download).toHaveBeenCalledOnce();

  const [zip, name, type] = vi.mocked(download).mock.lastCall ?? [];
  const files = unzipSync(new Uint8Array(await (zip as Blob).arrayBuffer()));

  expect([name, type]).toEqual(['Trades_ Sam_Alex 2026-12-01.zip', 'application/zip']);
  expect(Object.keys(files)).toEqual(
    parts.map((part) => `Trades_ Sam_Alex 2026-12-01 (${String(part).padStart(2, '0')} of 12).png`),
  );
  expect(Object.values(files)[11]).toEqual(new Uint8Array(await png.arrayBuffer()));

  expect(words.filter((word) => word === 'Trades: Sam/Alex')).toHaveLength(12);
  expect(words.filter((word) => word.startsWith('As of ')).map((word) => word.split(' · ')[1])).toEqual(
    parts.map((part) => `${part} of 12`),
  );
  expect(words.filter((word) => word.startsWith('CP ')).toSorted()).toEqual(
    rows.map(({ cp }) => `CP ${cp}`).toSorted(),
  );
  expect(asked).toHaveLength(1);
  expect(said()).toBe('');
});

test('keeps the limit picked for the next visit, and starts on none where it kept none it knows', () => {
  const storage = installFakeStorage();
  const picked = () => results([pikachu]).limit?.getAttribute('value');
  const pick = (value: string) =>
    send(results([pikachu]).limit as Element, { type: 'change', currentTarget: { value } });

  expect(picked()).toBe('');
  pick('5');
  expect(picked()).toBe('5');
  pick('');
  expect(picked()).toBe('');

  storage.setItem(COLUMNS_KEY, '12');
  expect(picked()).toBe('');
});

test('fills half the bar as the images are fetched and half as the pictures are drawn, never going back', async () => {
  const { page, limit, save } = results(Array.from({ length: 70 }, (_, index) => ({ ...pikachu, index })));
  const filled: (string | null | undefined)[] = [];

  // Asked for once to each picture, as it is written.
  vi.stubGlobal('requestAnimationFrame', () => {
    filled.push(page.getElementsByTagName('progress')[0]?.getAttribute('value'));
  });
  send(limit as Element, { type: 'change', currentTarget: { value: '3' } });
  save();
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  expect(filled).toEqual(['0.5', '0.625', '0.75', '0.875']);
});

test('saves one picture as itself where all the cards are within the limit picked', async () => {
  const { words, png, form, limit, save } = results([pikachu]);

  send(limit as Element, { type: 'change', currentTarget: { value: '8' } });
  expect(form?.textContent).not.toContain('ZIP');
  save();
  await vi.waitFor(() => expect(download).toHaveBeenCalledWith(png, '1 Pokémon 2026-12-01.png', 'image/png'));
  expect(words[1]).toMatch(/2026$/);
});

test('the button says that it saved, in the look every page gives a press that worked', async () => {
  const { button, save } = results([pikachu]);

  expect(button?.getAttribute('class')).toBe('back');
  save();
  await vi.waitFor(() => expect(button?.textContent).toBe('Saved'));
  expect(button?.getAttribute('class')).toBe('back worked');
});

test('asks for every image at once, so that none waits on another', async () => {
  const rows = Array.from({ length: 40 }, (_, index) => ({ ...pikachu, index, dex: 2000 + index }));
  let asked = 0;

  const { pictures, save } = results(rows, {
    async answer() {
      asked += 1;
      await vi.waitFor(() => expect(asked).toBe(rows.length));
    },
  });

  save();
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  expect(new Set(pictures).size).toBe(rows.length);
});

test('fetches the images while it asks for the title, once each', async () => {
  const { button, asked, pictures, form } = results([pikachu, byForm('CharmanderNormal')]);

  press(button as Element);
  expect(asked).toHaveLength(2);

  send(form as Element, { type: 'submit', preventDefault() {} });
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  expect(pictures.toSorted()).toEqual(asked.map(({ url }) => url).toSorted());
  expect(asked).toHaveLength(2);
});

test('stops fetching them where the dialog is closed, but not where it saves', async () => {
  const { button, asked, form, said } = results([pikachu], { answer: () => new Promise(() => {}) });
  const close = () => send(form?.parentNode as Element, { type: 'close' });

  press(button as Element);
  expect(asked.map(({ signal }) => signal.aborted)).toEqual([false]);
  close();
  expect(asked.map(({ signal }) => signal.aborted)).toEqual([true]);
  expect(said()).toBe('');

  press(button as Element);
  send(form as Element, { type: 'submit', preventDefault() {} });
  close();
  expect(asked.map(({ signal }) => signal.aborted)).toEqual([true, false]);
});

test('leaves the bar to the images being saved, whatever becomes of those stopped before them', async () => {
  const { button, page, form } = results([pikachu], { answer: () => new Promise(() => {}) });

  press(button as Element);
  send(form?.parentNode as Element, { type: 'close' });
  press(button as Element);
  send(form as Element, { type: 'submit', preventDefault() {} });
  options.debounceRendering = (draw) => draw();
  await new Promise((done) => setTimeout(done));

  expect(page.getElementsByTagName('progress')[0]?.getAttribute('value')).toBe('0');
});

test('says so where some of the images did not load, but not of one the other site does not have', async () => {
  const offline = results([pikachu], { status: 503 });

  offline.save();
  await vi.waitFor(() => expect(offline.said()).toMatch(/^Some of its images did not load\./));
  expect(download).toHaveBeenCalledOnce();

  const unreadable = results([pikachu]);

  vi.stubGlobal('createImageBitmap', async () => {
    throw new Error('not an image');
  });
  unreadable.save();
  await vi.waitFor(() => expect(unreadable.said()).toMatch(/^Some of its images did not load\./));
  expect(download).toHaveBeenCalledOnce();

  const lacking = results([pikachu], { status: 404 });

  lacking.save();
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  expect(lacking.pictures).toEqual([]);
  expect(lacking.said()).toBe('');
});

test('goes by the title typed for it, or by the count where that is blank', async () => {
  const titled = results([pikachu]);

  titled.save(' Trades for Sam ');
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  expect(titled.words[0]).toBe('Trades for Sam');
  expect(vi.mocked(download).mock.lastCall?.[1]).toMatch(/^Trades for Sam \d{4}-\d\d-\d\d\.png$/);
  expect(titled.words).not.toContain('1 Pokémon');

  const blank = results([pikachu]);

  blank.save('  ');
  await vi.waitFor(() => expect(download).toHaveBeenCalled());
  expect(blank.words[0]).toBe('1 Pokémon');
});

test('cuts a long title short in the name of the file, but not in the picture', async () => {
  const title = '✨🎁'.repeat(100);
  const { words, save } = results([pikachu]);

  save(title);
  await vi.waitFor(() => expect(download).toHaveBeenCalled());

  const name = vi.mocked(download).mock.lastCall?.[1] ?? '';

  expect(words.join('')).toContain(title);
  expect(name).toMatch(/^(✨🎁){25} \d{4}-\d\d-\d\d\.png$/u);
  expect(new TextEncoder().encode(name).length).toBeLessThan(244);
});

test('goes on to another picture past the most cards that can be read on one, where no limit is picked', async () => {
  const { words, form, save } = results(
    Array.from({ length: MOST_CARDS + 1 }, (_, index) => ({ ...pikachu, index, cp: 1000 + index })),
  );

  expect(form?.textContent).toContain('1,000 (the most)');
  expect(form?.textContent).not.toContain('No limit');
  expect(form?.textContent).toContain('Save 2 in a ZIP');
  save();
  await vi.waitFor(() => expect(download).toHaveBeenCalled(), LARGE);
  expect(words.filter((word) => word.startsWith('CP '))).toHaveLength(MOST_CARDS + 1);
  expect(words.filter((word) => word.endsWith(' of 2'))).toHaveLength(2);
});

test('has no more than 500 images coming at once, as Chromium refuses some of thousands', async () => {
  const rows = Array.from({ length: 600 }, (_, index) => ({ ...pikachu, index, dex: 2000 + index }));
  let coming = 0;
  let most = 0;

  const { asked, save, said } = results(rows, {
    async answer() {
      coming += 1;
      most = Math.max(most, coming);
      await new Promise((done) => setTimeout(done));
      coming -= 1;
    },
  });

  save();
  await vi.waitFor(() => expect(download).toHaveBeenCalled(), LARGE);
  expect(most).toBe(500);
  expect(new Set(asked.map(({ url }) => url)).size).toBe(600);
  expect(asked).toHaveLength(600);
  expect(said()).toBe('');
});

test('is hidden while the results are folded, and not taken off the page, which would stop a save', () => {
  const { button } = results([pikachu], { folded: true });

  expect((button?.parentNode as Element).hasAttribute('hidden')).toBe(true);
});

test('goes on saving where the results are folded meanwhile, in sight until it has', async () => {
  let arrive = () => {};
  const coming = new Promise<void>((resolve) => (arrive = resolve));
  const { save, fold, hidden } = alone({ answer: () => coming });

  save();
  fold(true);
  expect(hidden()).toBe(false);

  arrive();
  await vi.waitFor(() => expect(hidden()).toBe(true));
  expect(download).toHaveBeenCalledOnce();

  fold(false);
  expect(hidden()).toBe(false);
});

test('stays in sight with what went wrong where the results are folded', async () => {
  const { save, fold, hidden, said } = alone({ status: 503 });

  save();
  fold(true);
  await vi.waitFor(() => expect(said()).toContain('did not load'));
  expect(hidden()).toBe(false);
});

test('is not offered for a search that finds nothing', () => {
  expect(results([]).hidden()).toBe(true);
});

test.each([
  ['finds nothing', 'eevee'],
  ['cannot be checked', 'evolvenew'],
])('goes on saving where the search is changed to one that %s, in sight until it has', async (_, search) => {
  let arrive = () => {};
  const coming = new Promise<void>((resolve) => (arrive = resolve));
  const { save, change, hidden } = results([pikachu], { answer: () => coming });

  save();
  change(treeOf(search));
  expect(hidden()).toBe(false);

  arrive();
  await vi.waitFor(() => expect(download).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(hidden()).toBe(true));
});

test.each([
  ['some of its images did not load', { status: 503 }, 'did not load'],
  ['it could not be drawn', { writes: false }, 'Could not save the picture'],
])('says that %s though the search was changed meanwhile, until it is changed again', async (_, went, words) => {
  let arrive = () => {};
  const coming = new Promise<void>((resolve) => (arrive = resolve));
  const { button, save, change, said, hidden } = results([pikachu], { ...went, answer: () => coming });

  save();
  change(treeOf('eevee'));
  expect(said()).toBe('');

  arrive();
  await vi.waitFor(() => expect(said()).toContain(words));
  expect(hidden()).toBe(false);

  // There are no cards to save, so the button beside it does nothing.
  expect(button?.getAttribute('aria-disabled')).toBe('true');

  change(treeOf('pikachu'));
  expect(said()).toBe('');
  expect(button?.getAttribute('aria-disabled')).toBe('false');
});

test('closes its dialog where the page comes to list nothing, rather than leave it open unseen', () => {
  const { button, change, dialog, form } = results([pikachu]);

  press(button as Element);
  Object.assign(form?.parentNode as object, { open: true });

  change(treeOf('pikachu'));
  expect(dialog.close).not.toHaveBeenCalled();

  // The effects of a drawing run as it is next drawn.
  change(treeOf('eevee'));
  change(treeOf('eevee'));
  expect(dialog.close).toHaveBeenCalledOnce();
});
