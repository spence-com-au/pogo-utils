/**
 * What the Pokédex says of a species in its entry and of the search that is on, read off the page as it is drawn for a
 * link to it, and what marking from the grid leaves on it.
 */

import { h, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { PokedexEntry } from './pokedex-entry.js';
import PokedexPage from './pokedex.js';
import { inventoryStore } from '../inventory-store.js';
import { ENTRIES, ENTRY_BY_DEX, HUNTS, tileNumber, type Entry } from '../pokedex/entries.js';
import { EXPORT_MARK_KEYS, MARK_KEYS, NO_MARKS } from '../pokedex/marks.js';
import { GENERATIONS } from '../pokemon/generations.js';
import { readFragment } from '../router.js';
import { UNSAVED } from '../stored-list.js';
import { drawn, press, send, spoken } from '../testing/drawn.js';
import { ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { marksOf } from '../testing/marks.js';
import { installFakeStorage } from '../testing/storage.js';
import type { Row } from '../inventory/snapshot.mts';

// A press would run the page's, which want a browser.
vi.mock('preact/hooks', async (original) => ({ ...(await original<object>()), useEffect() {} }));

beforeEach(() => {
  installFakeStorage();
});

/** Opens an export of one Pokémon of each species in `dexes`, every one of them with `fields`, for this test. */
function holding(fields: Partial<Row>, ...dexes: number[]) {
  onTestFinished(() => void Object.assign(inventoryStore, { rows: null }));
  inventoryStore.rows = dexes.map((dex) => ({ ...(ROWS[0] as Row), dex, ...fields }));
}

/** The entry the page opens on for `query`. */
function entry(query: string) {
  const dialogs = [...drawn(h(PokedexPage, { query })).getElementsByTagName('dialog')];

  return dialogs.find((dialog) => dialog.getAttribute('class') === 'detail') as Element;
}

/** The words on every button drawn, in their order. */
const buttons = (page: Element) => [...page.getElementsByTagName('button')].map((one) => one.textContent);

/** The buttons of an entry that have this class, as their words with a star after the picked one. */
const picks = (dialog: Element, name: string) =>
  [...dialog.getElementsByTagName('button')]
    .filter((one) => one.getAttribute('class')?.split(' ')[0] === name)
    .map((one) => `${one.textContent}${one.getAttribute('aria-pressed') === 'true' ? '*' : ''}`);

/** An entry's switch, as what it says and whether it is on. */
function switchOf(dialog: Element) {
  const [one] = [...dialog.getElementsByTagName('button')].filter((button) => button.getAttribute('role') === 'switch');

  return { one: one as Element, says: one?.textContent.trim(), on: one?.getAttribute('aria-checked') === 'true' };
}

/** What an entry counts beside its types, or says in its Info tab: each name, then its answer. */
const answers = (dialog: Element) =>
  [...dialog.getElementsByTagName('dt')].map((name) => `${name.textContent}: ${name.nextSibling?.textContent}`);

test('an entry has a tile for each thing there is to register, and says which are not', () => {
  localStorage.setItem(MARK_KEYS.xxl, JSON.stringify(['25', '52']));
  localStorage.setItem(MARK_KEYS.tiles, JSON.stringify(['52/lucky']));

  expect(picks(entry('n=25'), 'case')).toEqual([
    'Normal*',
    'Shiny, not registered',
    '★ 100%, not registered',
    'Lucky, not registered',
    'XXL',
    'XXS, not registered',
  ]);
  expect(answers(entry('n=25'))).toEqual(['Registered: 1 / 5']);

  // A shiny is one for each form.
  expect(answers(entry('n=52'))).toEqual(['Registered: 2 / 7']);

  // Terapagos, which is not in the game.
  expect(picks(entry('n=1024'), 'case')).toEqual([]);
  expect(switchOf(entry('n=1024')).one).toBeUndefined();
});

test('an entry opens on the tile of the tab it was opened from, and in gold on a shiny one', () => {
  const opensOn = (query: string) => {
    const dialog = entry(query);
    const golden = [...dialog.getElementsByTagName('div')].some((one) => one.getAttribute('class') === 'entry shiny');

    return [picks(dialog, 'case').find((words) => words.endsWith('*')), switchOf(dialog).says, golden];
  };

  expect(opensOn('n=6')).toEqual(['Normal*', 'Registered', false]);
  expect(opensOn('m=shiny&n=6')).toEqual(['Shiny, not registered*', 'Shiny Missing', true]);
  expect(opensOn('m=perfect&n=6')).toEqual(['★ 100%, not registered*', '100% Missing', false]);

  // Volcanion's shiny is not out, so there is no tile to open on.
  expect(opensOn('m=shiny&n=721')).toEqual(['Normal*', 'Registered', false]);
});

test('a Mythical’s 100%, XXL and XXS can be marked while editing, and have tiles after only where they are', () => {
  // Victini, whose shiny is not out.
  const dialog = entry('m=xxl&n=494');
  const button = (words: string) =>
    [...dialog.getElementsByTagName('button')].find((one) => one.textContent === words) as Element;

  expect(picks(dialog, 'case')).toEqual(['Normal*']);
  expect(answers(dialog)).toEqual([]);

  press(button('Edit'));
  expect(picks(dialog, 'case')).toEqual(['Normal', '★ 100%', 'XXL', 'XXS']);

  press(button('XXS'));
  press(button('Done'));
  expect(picks(dialog, 'case')).toEqual(['Normal*', 'XXS']);
  expect(answers(dialog)).toEqual(['Registered: 1 / 1']);
});

test('the switch of an entry marks the tile picked, of the form picked', () => {
  const dialog = entry('n=52');
  const [, , galarian] = [...dialog.getElementsByTagName('button')].filter(
    (one) => one.getAttribute('class') === 'form',
  );
  const pressTile = (words: string) =>
    press([...dialog.getElementsByTagName('button')].find((one) => one.textContent.startsWith(words)) as Element);

  expect(picks(dialog, 'form')).toEqual(['Meowth*', 'Alolan', 'Galarian']);

  // Which has a shiny of its own and nothing else.
  press(galarian as Element);
  expect(picks(dialog, 'case')).toEqual(['Normal*', 'Shiny, not registered']);

  pressTile('Shiny');
  expect(picks(dialog, 'form')).toEqual([
    'Meowth, not registered',
    'Alolan, not registered',
    'Galarian, not registered*',
  ]);

  press(switchOf(dialog).one);
  expect(switchOf(dialog)).toMatchObject({ says: 'Shiny Registered', on: true });
  expect(picks(dialog, 'form')).toEqual(['Meowth, not registered', 'Alolan, not registered', 'Galarian*']);
  expect(localStorage.getItem(MARK_KEYS.shiny)).toBe(JSON.stringify(['52/Galarian']));

  press(switchOf(dialog).one);
  expect(switchOf(dialog)).toMatchObject({ says: 'Shiny Missing', on: false });
});

test('the switch marks a tile that is no hunt’s, which the export’s mark then keeps on', () => {
  const luckyOf = (query: string) => {
    const opened = entry(query);

    press([...opened.getElementsByTagName('button')].find((one) => one.textContent.startsWith('Lucky')) as Element);

    return opened;
  };

  const dialog = luckyOf('n=1');

  expect(switchOf(dialog)).toMatchObject({ says: 'Lucky Missing', on: false });
  expect(switchOf(dialog).one.getAttribute('aria-disabled')).toBe('false');

  press(switchOf(dialog).one);
  expect(switchOf(dialog)).toMatchObject({ says: 'Lucky Registered', on: true });
  expect(localStorage.getItem(MARK_KEYS.tiles)).toBe(JSON.stringify(['1/lucky']));

  press(switchOf(dialog).one);
  expect(switchOf(dialog)).toMatchObject({ says: 'Lucky Missing', on: false });
  expect(textOf(dialog, 'refusal')).toBe('');

  localStorage.setItem(EXPORT_MARK_KEYS.tiles, JSON.stringify(['4/lucky']));
  holding({ lucky: true }, 4);

  const held = luckyOf('n=4');

  expect(switchOf(held).one.getAttribute('aria-disabled')).toBe('true');
  press(switchOf(held).one);
  expect(switchOf(held)).toMatchObject({ says: 'Lucky Registered', on: true });
  expect(textOf(held, 'refusal')).toBe('This one is in PGSStats.json, so it stays marked.');

  // Which goes once another tile is picked.
  press([...held.getElementsByTagName('button')].find((one) => one.textContent.startsWith('XXS')) as Element);
  expect(textOf(held, 'refusal')).toBe('');
});

test('the switch of the plain tile does nothing and says nothing', () => {
  const dialog = entry('n=6');

  expect(switchOf(dialog).one.getAttribute('aria-disabled')).toBe('true');
  press(switchOf(dialog).one);
  expect(switchOf(dialog)).toMatchObject({ says: 'Registered', on: true });
  expect(textOf(dialog, 'refusal')).toBe('');
});

test('a costume picked has a plain and a shiny tile in place of its form’s, until it is taken off', () => {
  const pikachu = { ...(ROWS[0] as Row), dex: 25, species: 'Pikachu', form: null, max: null, shiny: false };
  const said: string[] = [];
  const dialog = drawn(
    h(PokedexEntry, {
      entry: ENTRY_BY_DEX.get(25) as Entry,
      mode: 'pokemon',
      icons: {},
      types: [],
      data: DATA,
      unloaded: null,
      rows: [
        { ...pikachu, costume: ['Fall 2018'], caught: 1 },
        { ...pikachu, costume: ['Doctor'], caught: 2 },
      ],
      madeUp: false,
      marks: marksOf(),
      inExport: NO_MARKS,
      onMark: () => said.push('marked'),
      refusal: '',
      onSay: (words) => said.push(words),
      step() {},
      first: false,
      last: false,
    }),
  );
  const own = picks(dialog, 'case');
  const pick = (words: string) =>
    press([...dialog.getElementsByTagName('button')].find((one) => one.textContent === words) as Element);

  expect(own.slice(0, 2)).toEqual(['Normal*', 'Shiny, not registered']);
  expect(own.slice(-2)).toEqual(['Fall 2018', 'Doctor']);
  expect(picks(dialog, 'form')).toEqual(['Pikachu*']);

  pick('Fall 2018');
  expect(picks(dialog, 'case')).toEqual(['Normal*', 'Shiny, not registered', 'Fall 2018*', 'Doctor']);

  // Neither is marked by hand, and the plain one is not there for every species.
  press(switchOf(dialog).one);
  pick('Shiny, not registered');
  expect(switchOf(dialog)).toMatchObject({ says: 'Shiny Missing', on: false });
  press(switchOf(dialog).one);
  expect(said.filter((words) => words !== '')).toEqual([
    'This costume is here because PGSStats.json has one.',
    'This tile fills in by itself once PGSStats.json has one.',
  ]);

  // Whose shiny is not out.
  pick('Doctor');
  expect(picks(dialog, 'case')).toEqual(['Normal*', 'Fall 2018', 'Doctor*']);

  const focus = vi.fn();
  vi.stubGlobal('document', { querySelector: () => ({ focus }) });

  // Pressing it again takes it off, and so do picking the form and Back, which is there only for that.
  for (const words of ['Doctor', 'Pikachu', 'Back to Pikachu']) {
    expect(picks(dialog, 'form')).toEqual(['Pikachu']);
    pick(words);
    expect(buttons(dialog)).not.toContain('Back to Pikachu');
    expect(picks(dialog, 'case')).toEqual(own);
    expect(picks(dialog, 'form')).toEqual(['Pikachu*']);
    pick('Doctor');
  }

  // Back is gone once pressed, and hands on the focus, without a scroll for a mouse or a finger.
  expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
});

/** What an entry says over its tiles. */
const overTiles = (dialog: Element) =>
  [...dialog.getElementsByTagName('div')]
    .find((one) => one.getAttribute('class') === 'editbar')
    ?.getElementsByTagName('p')[0]?.textContent;

test('a press while editing marks a tile or takes its mark off, and leaves the one picked as it was', () => {
  localStorage.setItem(EXPORT_MARK_KEYS.xxl, JSON.stringify(['1']));
  holding({ size: 'XXL' }, 1);

  const dialog = entry('n=1');
  const button = (words: string) =>
    [...dialog.getElementsByTagName('button')].find((one) => one.textContent === words) as Element;
  const hint = 'Press a tile to mark it as registered or missing.';

  expect(overTiles(dialog)).toBe('');
  press(button('Edit'));
  press(button('Done'), 2);
  expect(overTiles(dialog)).toBe(hint);

  // Each says whether it is marked in place of which is picked.
  expect(picks(dialog, 'case')).toEqual(['Normal', 'Shiny', '★ 100%', 'Lucky', 'XXL*', 'XXS']);

  press(button('Lucky'));
  press(button('Lucky'), 2);
  press(button('Shiny'), 2);
  expect(picks(dialog, 'case')).toEqual(['Normal', 'Shiny*', '★ 100%', 'Lucky*', 'XXL*', 'XXS']);
  expect(localStorage.getItem(MARK_KEYS.tiles)).toBe(JSON.stringify(['1/lucky']));
  expect(localStorage.getItem(MARK_KEYS.shiny)).toBe(JSON.stringify(['1']));

  press(button('Lucky'));
  expect(picks(dialog, 'case')).toEqual(['Normal', 'Shiny*', '★ 100%', 'Lucky', 'XXL*', 'XXS']);

  // What the export holds says why it stays among the tiles, until the plain tile's switch, which says nothing.
  expect(['Normal', 'XXL', 'XXS'].map((words) => button(words).getAttribute('aria-disabled'))).toEqual([
    'true',
    'true',
    'false',
  ]);
  press(button('XXL'));
  expect(overTiles(dialog)).toBe('This one is in PGSStats.json, so it stays marked.');
  expect(textOf(dialog, 'refusal')).toBe('');

  press(switchOf(dialog).one);
  expect(overTiles(dialog)).toBe(hint);
  expect(textOf(dialog, 'refusal')).toBe('');

  press(button('Done'));
  expect(overTiles(dialog)).toBe('');
  expect(textOf(dialog, 'refusal')).toBe('');
  expect(picks(dialog, 'case').slice(0, 3)).toEqual(['Normal*', 'Shiny', '★ 100%, not registered']);

  // Terapagos, which is not in the game, has nothing to edit.
  expect(buttons(entry('n=1024'))).not.toContain('Edit');
});

test('the costumes are moved by the arrow keys while editing, into an order that is kept until it is reset', () => {
  // As for the sort on the Search page, no tile is one here, so the grip's focus is not here to test.
  vi.stubGlobal('HTMLElement', EventTarget);
  vi.stubGlobal('document', { activeElement: null });

  const storage = installFakeStorage();
  const pikachu = { ...(ROWS[0] as Row), dex: 25, species: 'Pikachu', form: null, max: null, shiny: false };
  const said: string[] = [];
  const open = (...costumes: string[]) =>
    drawn(
      h(PokedexEntry, {
        entry: ENTRY_BY_DEX.get(25) as Entry,
        mode: 'pokemon',
        icons: {},
        types: [],
        data: DATA,
        unloaded: null,
        rows: costumes.map((costume, caught) => ({ ...pikachu, costume: [costume], costumeEvolves: true, caught })),
        madeUp: false,
        marks: marksOf(),
        inExport: NO_MARKS,
        onMark() {},
        refusal: '',
        onSay: (words) => said.push(words),
        step() {},
        first: false,
        last: false,
      }),
    );
  const button = (within: Element, words: string) =>
    [...within.getElementsByTagName('button')].find((one) => one.textContent === words);
  const grips = (within: Element) =>
    [...within.getElementsByTagName('button')].filter((one) => one.getAttribute('class') === 'grip');
  const names = (within: Element) => grips(within).map((one) => one.getAttribute('aria-label'));

  const dialog = open('Fall 2018', 'Doctor', 'Holiday 2016');

  expect(names(dialog)).toEqual([]);
  press(button(dialog, 'Edit') as Element);
  expect(names(dialog)).toEqual(['Move Fall 2018', 'Move Doctor', 'Move Holiday 2016']);

  // There is an order to reset only once one has been moved.
  expect(button(dialog, 'Reset order')).toBeUndefined();
  send(grips(dialog)[2] as Element, { type: 'keydown', key: 'ArrowLeft', preventDefault() {} });
  expect(names(dialog)).toEqual(['Move Fall 2018', 'Move Holiday 2016', 'Move Doctor']);
  expect([...dialog.getElementsByTagName('p')].at(-1)?.textContent).toBe('Holiday 2016 moved to 2 of 3.');

  // Nor once it has been moved back, which keeps no order, so that one worked out anew later is followed.
  send(grips(dialog)[1] as Element, { type: 'keydown', key: 'ArrowRight', preventDefault() {} });
  expect(names(dialog)).toEqual(['Move Fall 2018', 'Move Doctor', 'Move Holiday 2016']);
  expect(button(dialog, 'Reset order')).toBeUndefined();
  send(grips(dialog)[2] as Element, { type: 'keydown', key: 'ArrowLeft', preventDefault() {} });

  // One pressed and not moved is there for the export, and takes no mark.
  press(grips(dialog)[0] as Element);
  expect(said.at(-1)).toBe('This costume is here because PGSStats.json has one.');

  press(button(dialog, 'Done') as Element);
  expect(names(dialog)).toEqual([]);
  expect(picks(dialog, 'case').slice(-3)).toEqual(['Fall 2018', 'Holiday 2016', 'Doctor']);

  // One registered since goes after the rest.
  const again = open('Fall 2018', 'Doctor', 'Holiday 2016', 'Anniversary');

  expect(picks(again, 'case').slice(-4)).toEqual(['Fall 2018', 'Holiday 2016', 'Doctor', 'Anniversary']);

  press(button(again, 'Edit') as Element);
  storage.refusesWrites = true;
  press(button(again, 'Reset order') as Element);
  expect(names(again)[1]).toBe('Move Holiday 2016');
  expect(said.at(-1)).toBe(UNSAVED);

  storage.refusesWrites = false;
  press(button(again, 'Reset order') as Element);
  expect(names(again)).toEqual(['Move Fall 2018', 'Move Doctor', 'Move Holiday 2016', 'Move Anniversary']);
  expect(button(again, 'Reset order')).toBeUndefined();

  // One alone has nowhere to go, so it is no grip, but says the same.
  const alone = open('Doctor');

  press(button(alone, 'Edit') as Element);
  expect(names(alone)).toEqual([]);
  press(button(alone, 'Doctor') as Element);
  expect(said.at(-1)).toBe('This costume is here because PGSStats.json has one.');
});

test('the Info tab of an entry has what is true of the species, and says what the nearby feed cannot find', () => {
  const infoOf = (query: string) => {
    const dialog = entry(query);

    press([...dialog.getElementsByTagName('button')].find((one) => one.textContent === 'Info') as Element);

    return answers(dialog).slice(1);
  };

  expect(infoOf('n=25')).toEqual([
    'Region: Kanto — generation 1',
    'In Pokémon GO: Yes',
    'Shiny: Available',
    'In the wild: Spawns',
  ]);

  // Mewtwo, which only a raid gives.
  expect(infoOf('n=150')).toEqual([
    'Region: Kanto — generation 1',
    'In Pokémon GO: Yes',
    'Shiny: Available',
    'In the wild: NoPGSharp’s nearby feed cannot alert you to this one.',
    'Category: Legendary',
  ]);
});

/** The text of the one paragraph with this class, or undefined where the page draws none. */
const textOf = (page: Element, name: string) =>
  [...page.getElementsByTagName('p')].find((one) => one.getAttribute('class') === name)?.textContent.trim();

test('the page names the search and the filters that are on, and not the region or the tab', () => {
  const named = (query: string) => textOf(drawn(h(PokedexPage, { query })), 'narrowed');

  expect(named('q=char')).toBe('Filtered by: char');
  expect(named('m=xxl&g=1&q=char&a=in&f=wild.hunt-xxl')).toBe(
    'Filtered by: char · In Pokémon GO · Spawns in the wild · Missing XXL',
  );
  expect(named('m=xxl&g=1')).toBeUndefined();
});

test('every round button in the bar has an icon, and no words outside its tag', () => {
  // The ✕ was a character, which larger text drew taller than the icons and its button with it (#3109).
  const [actions] = [...drawn(h(PokedexPage, { query: 'q=char' })).getElementsByTagName('div')].filter(
    (one) => one.getAttribute('class') === 'actions',
  );

  const round = [...(actions?.getElementsByTagName('button') ?? [])];
  const outside = (button: Element) => [...button.childNodes].filter((one) => one.nodeName === '#text');

  expect(round.map((button) => button.getElementsByTagName('svg').length)).toEqual([1, 1, 1, 1, 1]);
  expect(round.flatMap(outside)).toEqual([]);
});

test('the region list has a button that closes it and leaves the region alone, after the regions', () => {
  const { page } = grid('g=2');
  const sheet = [...page.getElementsByTagName('dialog')].find((one) =>
    one.getAttribute('class')?.includes('regionlist'),
  ) as Element;
  const inSheet = [...sheet.getElementsByTagName('button')];
  const close = vi.fn();

  Object.assign(sheet, { close });
  expect(inSheet.map((one) => one.getAttribute('aria-label'))).toEqual([
    ...[null, ...GENERATIONS].map(() => null),
    'Close',
  ]);

  press(inSheet.at(-1) as Element);
  expect(close).toHaveBeenCalledOnce();
  expect(inSheet.findIndex((one) => one.getAttribute('aria-current') === 'true')).toBe(2);
});

test('the foot of the page says that a link does not hold what the reader has marked', () => {
  const [foot] = drawn(h(PokedexPage, { query: 'm=shiny&f=hunt-shiny' })).getElementsByTagName('footer');

  expect(foot?.textContent).toMatch(/A link holds the filters but not what you have marked/);
});

test('a region is complete in a hunt with all there is to register, and the plain dex counts every species', () => {
  for (const { id } of HUNTS) {
    localStorage.setItem(
      MARK_KEYS[id],
      JSON.stringify(ENTRIES.flatMap(({ slots }) => slots[id].map(({ key }) => key))),
    );
  }

  for (const { id, label } of HUNTS) {
    const page = drawn(h(PokedexPage, { query: `m=${id}` }));
    const complete = [...page.getElementsByTagName('span')].filter((one) => one.getAttribute('class') === 'done');

    // Every region and the whole dex.
    expect(complete, label).toHaveLength(GENERATIONS.length + 1);
    expect(textOf(page, 'count')).toMatch(/registered: ([\d,]+) \/ \1$/);
  }

  const paldea = ENTRIES.filter(({ generation }) => generation === 9);
  const inTheGame = paldea.filter(({ released }) => released);

  expect(textOf(drawn(h(PokedexPage, { query: 'g=9' })), 'count')).toBe(
    `Pokémon registered: ${inTheGame.length} / ${paldea.length}`,
  );
});

test('a grid with nothing on it says what was looked for, and in which region', () => {
  const said = (query: string) => textOf(drawn(h(PokedexPage, { query })), 'nomatch');

  expect(said('q=zzz')).toBe('No species match zzz.');
  expect(said('g=1&q=zzz&f=hunt-xxl')).toBe('No species in Kanto match zzz · Missing XXL.');
});

test('a grid with nothing on it says that nothing is missing where all it could hold is marked', () => {
  const said = (query: string) => textOf(drawn(h(PokedexPage, { query })), 'nomatch');
  const mark = (hunt: 'shiny' | 'xxl', of: (entry: (typeof ENTRIES)[number]) => boolean) =>
    localStorage.setItem(
      MARK_KEYS[hunt],
      JSON.stringify(ENTRIES.filter(of).flatMap(({ slots }) => slots[hunt].map(({ key }) => key))),
    );

  mark('xxl', ({ generation }) => generation === 1);
  expect(said('m=xxl&g=1&f=hunt-xxl')).toBe('No XXL is missing in Kanto. Search all regions');
  expect(said('g=1&q=char&f=wild.hunt-xxl')).toMatch(/^No XXL is missing in Kanto for char · Spawns in the wild\./);

  // With two asked about, a species is here for missing both, so with one of them unmarked neither is said to be done.
  expect(said('g=1&f=hunt-shiny.hunt-xxl')).toMatch(/^No species in Kanto match Missing shiny · Missing XXL\./);
  mark('shiny', ({ generation }) => generation === 1);
  expect(said('g=1&f=hunt-shiny.hunt-xxl')).toMatch(/^No shiny or XXL is missing in Kanto\./);

  mark('xxl', () => true);
  expect(said('f=hunt-xxl')).toBe('No XXL is missing.');

  // A species not in the game has none to be missing, nor does a name no species has.
  expect(said('a=out&f=hunt-xxl')).toBe('No species match Not released yet · Missing XXL.');
  expect(said('q=zzz&f=hunt-xxl')).toBe('No species match zzz · Missing XXL.');
});

test('a kept export that could not be read back is said over the grid, with a way to try again', () => {
  const restoring = vi.spyOn(inventoryStore, 'restoring', 'get').mockReturnValue(false);
  const retry = vi.spyOn(inventoryStore, 'retry').mockResolvedValue();

  onTestFinished(() => {
    restoring.mockRestore();
    retry.mockRestore();
    Object.assign(inventoryStore, { rows: null, unread: null });
  });

  /** The line over the grid, where there is one, and the button beside it. */
  const over = () => {
    const [line] = [...drawn(h(PokedexPage, { query: '' })).getElementsByTagName('div')].filter(
      (one) => one.getAttribute('class') === 'unread',
    );

    return { says: line?.textContent, button: line?.getElementsByTagName('button')[0] };
  };

  expect(over().says).toBeUndefined();

  inventoryStore.unread = 'failed';
  expect(over().says).toBe('Your Pokémon are kept, but could not be read just now.Try again');
  press(over().button as Element);
  expect(retry).toHaveBeenCalledOnce();

  // The try it started, during which the button stays for the focus to stay on.
  restoring.mockReturnValue(true);
  expect(over().says).toBe('Reading your Pokémon…Try again');
  press(over().button as Element);
  expect(retry).toHaveBeenCalledOnce();

  // One that no other try would read.
  restoring.mockReturnValue(false);
  inventoryStore.unread = 'corrupt';
  expect(over().says).toBe("The export kept from last time can't be read. Open a new one with 📱 in the top bar.");

  // Pokémon read since are the ones on show, whatever became of the kept ones.
  inventoryStore.rows = ROWS;
  expect(over().says).toBeUndefined();
});

/** The page for `query`: its tiles by number, those on the grid with a star after the marked ones, and its buttons. */
function grid(query: string) {
  const page = drawn(h(PokedexPage, { query }));
  const [list] = [...page.getElementsByTagName('ul')].filter((one) => one.getAttribute('class') === 'grid');
  const items = [...(list?.getElementsByTagName('li') ?? [])];
  const numberOf = (item: Element) => item.textContent.slice(-4);

  return {
    page,
    tile: (number: string) => items.find((item) => numberOf(item) === number)?.firstChild as Element,
    button: (text: string) =>
      [...page.getElementsByTagName('button')].find((one) => one.textContent === text) as Element,
    status: () => [...page.getElementsByTagName('p')].find((one) => one.getAttribute('role') === 'status')?.textContent,
    shown: () =>
      items
        .filter((item) => !item.hasAttribute('hidden'))
        .map((item) => numberOf(item) + ((item.firstChild as Element).getAttribute('class') === 'tile' ? '*' : '')),
  };
}

test('a tile is a link to its species under the search that is on, which only a plain press opens here', () => {
  const { page, tile } = grid('m=xxl&q=saur');
  const opened = () => [...page.getElementsByTagName('h2')].some((name) => name.textContent === 'Bulbasaur');

  expect(tile('0001').getAttribute('href')).toBe('#/pokedex?m=xxl&q=saur&n=1');
  expect(grid('').tile('0001').getAttribute('href')).toBe('#/pokedex?n=1');

  expect(press(tile('0001'), 1, { ctrlKey: true })).toBe(true);
  expect(opened()).toBe(false);

  expect(press(tile('0001'))).toBe(false);
  expect(opened()).toBe(true);
});

test('the tile of a species not in the game cannot be pressed in any mode, and the arrows pass over it', () => {
  for (const mode of ['pokemon', ...HUNTS.map(({ id }) => id)]) {
    const inMode = grid(`m=${mode}`);

    for (const { dex, released } of ENTRIES) {
      const drawnAs = inMode.tile(tileNumber(dex));

      expect(
        [drawnAs.tagName, drawnAs.hasAttribute('disabled'), drawnAs.hasAttribute('href')],
        `${mode} ${dex}`,
      ).toEqual(released ? ['a', false, true] : ['button', true, false]);
    }
  }

  // Two in the game with one or more that are not between them, as Phione is between Cresselia and Darkrai.
  const gap = ENTRIES.findIndex(({ released }, at) => !released && ENTRIES[at - 1]?.released);
  const [before, out] = ENTRIES.slice(gap - 1) as [Entry, Entry];
  const after = ENTRIES.slice(gap).find(({ released }) => released) as Entry;

  const { page, tile } = grid(`n=${before.dex}`);
  const all = [...page.getElementsByTagName('*')];
  const step = (label: string) => press(all.find((one) => one.getAttribute('aria-label') === label) as Element);
  const opened = () => all.find((one) => one.getAttribute('id') === 'detailName')?.textContent;

  for (const { dex } of [before, after]) {
    Object.assign(tile(tileNumber(dex)), { scrollIntoView() {} });
  }

  step('Next species');
  expect(opened()).toBe(after.name);
  step('Previous species');
  expect(opened()).toBe(before.name);

  // A link still opens one, whose own tile could not take the focus as it closes.
  const linked = grid(`n=${out.dex}`);
  const [dialog] = [...linked.page.getElementsByTagName('dialog')].filter(
    (one) => one.getAttribute('class') === 'detail',
  );
  const focus = vi.fn();

  Object.assign(linked.tile(tileNumber(after.dex)), { focus });
  send(dialog as Element, { type: 'close' });
  expect(focus).toHaveBeenCalledOnce();
});

test('a species the export holds is in the game, whether or not the list of those has it', () => {
  // One that is not on the list today, of those with forms and that can be traded, for the Lucky tab to have it.
  const { dex, name, variants } = ENTRIES.find(
    (one) => !one.released && one.variants.length > 1 && one.categories.length === 0,
  ) as Entry;
  const number = tileNumber(dex);
  const [form] = variants;

  onTestFinished(() => void Object.assign(inventoryStore, { rows: null }));
  inventoryStore.rows = [{ ...(ROWS[0] as Row), dex, species: name, form: form?.form ?? null, costume: null }];

  const { page, tile, shown } = grid('a=in');

  expect(shown()).toContain(`${number}*`);
  expect(tile(number).getAttribute('href')).toBe(`#/pokedex?a=in&n=${dex}`);
  expect(tile(number).getAttribute('aria-label')).toBe(`${number} ${name}, in your collection`);
  expect(grid('a=out').shown()).not.toContain(number);

  press(tile(number));

  const [dialog] = [...page.getElementsByTagName('dialog')].filter((one) => one.getAttribute('class') === 'detail');
  const opened = dialog as Element;

  expect(switchOf(opened).says).toBe('Registered');
  expect(picks(opened, 'case')).toEqual(['Normal*', 'Lucky, not registered']);
  expect(answers(opened)).toEqual(['Yours: 1', 'Registered: 0 / 1']);
  expect([...opened.getElementsByTagName('a')].map((link) => link.textContent)).toEqual([`See all ${name}`]);

  // Its shiny and where it spawns are for the list to say, so neither is answered.
  press([...opened.getElementsByTagName('button')].find((one) => one.textContent === 'Info') as Element);
  expect(answers(opened).slice(3)).toEqual(['In Pokémon GO: Yes', 'Shiny: —', 'In the wild: —']);

  // The form that is held is in the game, and the others are not said to be.
  const inGo = [...opened.getElementsByTagName('tr')].slice(1).map((row) => row.childNodes[2]?.textContent);

  expect(inGo.map((words) => words?.includes('not released'))).toEqual(variants.map((_, at) => at !== 0));

  // What there is to mark from its entry, there is from its tile.
  const lucky = grid('m=lucky');

  press(lucky.button('Edit'));
  press(lucky.tile(number));
  expect(lucky.shown()).toContain(`${number}*`);
});

test('an empty tile names its species under a mouse, and is announced as before', () => {
  localStorage.setItem(MARK_KEYS.xxl, JSON.stringify(['1']));

  const { tile } = grid('m=xxl');
  const titled = (number: string) => (tile(number).parentNode as Element).getAttribute('title');

  expect(titled('0001')).toBeNull();
  expect(titled('0002')).toBe('Ivysaur');
  expect(tile('0002').hasAttribute('title')).toBe(false);
  expect(tile('0002').getAttribute('aria-label')).toBe('0002 Ivysaur, not registered');
});

test('an empty tile holds its picture, the plain one on the Shiny tab where no shiny is out', () => {
  const pictureOn = (query: string, number: string) =>
    grid(query).tile(number).getElementsByTagName('img')[0]?.getAttribute('src')?.split('/').at(-1);

  expect(pictureOn('m=xxl', '0002')).toBe('pm2.icon.png');
  expect(pictureOn('m=shiny', '0002')).toBe('pm2.s.icon.png');

  // Volcanion, whose shiny `pogo_assets` has no picture of.
  expect(pictureOn('m=shiny', '0721')).toBe('pm721.icon.png');
});

test('an entry that closes gives the focus to its tile, or to a neighbour once a mark takes it off the grid', () => {
  const { page, tile } = grid('m=xxl&q=saur&f=hunt-xxl&n=2');
  const all = [...page.getElementsByTagName('*')];
  const [dialog] = all.filter((one) => one.getAttribute('class') === 'detail') as [Element];
  const [search] = all.filter((one) => one.getAttribute('class') === 'round search') as [Element];
  const focused: string[] = [];

  for (const [name, one] of [
    ...['0001', '0002', '0003'].map((dex) => [dex, tile(dex)] as const),
    ['search', search] as const,
  ]) {
    Object.assign(one, { focus: () => focused.push(name) });
  }

  const close = () => {
    send(dialog, { type: 'close' });

    return focused.at(-1);
  };

  expect(close()).toBe('0002');

  for (const [opened, next] of [
    ['0002', '0003'],
    ['0003', '0001'],
    ['0001', 'search'],
  ] as const) {
    press(tile(opened));
    press(switchOf(dialog).one);
    expect(close()).toBe(next);
  }
});

test('an entry that closes leaves its title in the history, and the grid beneath has its own again', () => {
  const { page, tile } = grid('q=pika');
  const [dialog] = [...page.getElementsByTagName('dialog')].filter((one) => one.getAttribute('class') === 'detail');

  // As a browser has it: a history entry goes by the last title there was while the browser was at it.
  const entries = [{ hash: '#/pokedex?q=pika', title: '' }];
  let at = 0;

  vi.stubGlobal('location', {
    get hash() {
      return entries[at]?.hash;
    },
    set hash(hash) {
      at = entries.push({ hash: `${hash}`, title: '' }) - 1;
    },
  });
  vi.stubGlobal('history', {
    state: null,
    replaceState: (state: unknown) => Object.assign(history, { state }),
    back: () => (at -= 1),
  });
  vi.stubGlobal('document', {
    set title(title: string) {
      Object.assign(entries[at] ?? {}, { title });
    },
  });
  onTestFinished(() => void vi.unstubAllGlobals());

  const titles = () => entries.map(({ title }) => title);

  readFragment();
  press(Object.assign(tile('0025'), { focus() {} }));
  expect(titles()).toEqual(['', 'Pikachu · Pokédex']);

  // The shell reads where Back went, and draws the page again.
  send(dialog as Element, { type: 'close' });
  expect(titles()).toEqual(['', 'Pikachu · Pokédex']);
  readFragment();
  render(h(PokedexPage, { query: 'q=pika' }), page);
  expect(titles()).toEqual(['pika · Pokédex', 'Pikachu · Pokédex']);
});

test('a tile is a button while marking', () => {
  const { tile, button } = grid('m=xxl');

  press(button('Edit'));
  expect(tile('0001').tagName).toBe('button');

  press(tile('0001'), 1, { ctrlKey: true });
  expect(marked()).toEqual(['1']);
});

test('Edit on the Pokémon tab, where there is nothing to mark, says to pick another', () => {
  const { tile, button, status } = grid('');

  expect(status()).toBe('');
  press(button('Edit'));
  expect(status()).toBe('Pick another tab to edit.');
  expect(tile('0001').tagName).toBe('a');

  press(button('XXL'));
  expect(status()).toBe('Press each one you have.');
  expect(tile('0001').tagName).toBe('button');

  press(button('Done'));
  expect(status()).toBe('');
  expect(tile('0001').tagName).toBe('a');
});

const marked = () => JSON.parse(localStorage.getItem(MARK_KEYS.xxl) ?? '[]');

test('the tabs over the round buttons are the game’s, in its order', () => {
  const [tabs] = [...grid('m=lucky').page.getElementsByTagName('div')].filter(
    (one) => one.getAttribute('class') === 'modes',
  );
  const drawnAs = [...(tabs?.getElementsByTagName('button') ?? [])].map(
    (one) => `${one.textContent}${one.getAttribute('aria-pressed') === 'true' ? '*' : ''}`,
  );

  expect(drawnAs).toEqual([
    'Pokémon',
    'Shiny',
    'Lucky*',
    'XXL',
    'XXS',
    'G-Max',
    'Mega',
    'Shadow',
    'Purified',
    '★ 100%',
  ]);
});

test('a tab that is no hunt’s marks what its entry tile does, and only what can be registered', () => {
  localStorage.setItem(EXPORT_MARK_KEYS.tiles, JSON.stringify(['4/lucky']));
  holding({ lucky: true }, 4);

  const { page, tile, button, status } = grid('m=lucky&g=1');

  // Every species in Kanto but Mew, which the game never trades.
  expect(textOf(page, 'count')).toBe('Lucky registered: 1 / 150');

  press(button('Edit'));
  press(tile('0001'));
  expect(textOf(page, 'count')).toBe('Lucky registered: 2 / 150');
  expect(localStorage.getItem(MARK_KEYS.tiles)).toBe(JSON.stringify(['1/lucky']));
  expect(tile('0151').hasAttribute('disabled')).toBe(true);

  expect(tile('0004').getAttribute('aria-disabled')).toBe('true');
  press(tile('0004'));
  expect(status()).toMatch(/^This one is in/);
});

test('a tab only the game master can count fills what is marked before it lands, and gives no total', () => {
  localStorage.setItem(MARK_KEYS.tiles, JSON.stringify(['6/mega-3']));

  const { page, tile } = grid('m=mega');

  expect(textOf(page, 'count')).toBe('Mega registered: 1 / …');
  expect(tile('0006').getAttribute('class')).toBe('tile');
  expect(tile('0003').getAttribute('class')).toBe('tile empty');
  expect([...page.getElementsByTagName('span')].filter((one) => one.getAttribute('class') === 'done')).toEqual([]);
});

test('an entry opened from the Mega tab is on its first Mega', () => {
  const dialog = drawn(
    h(PokedexEntry, {
      entry: ENTRY_BY_DEX.get(6) as Entry,
      mode: 'mega',
      icons: {},
      types: [],
      data: DATA,
      unloaded: null,
      rows: null,
      madeUp: false,
      marks: marksOf(),
      inExport: NO_MARKS,
      onMark() {},
      refusal: '',
      onSay() {},
      step() {},
      first: false,
      last: false,
    }),
  );

  expect(picks(dialog, 'case').filter((words) => words.startsWith('Mega'))).toEqual([
    'Mega X, not registered*',
    'Mega Y, not registered',
  ]);
});

test('a tile marked among the missing ones keeps its place until Done', () => {
  const { tile, button, shown } = grid('m=xxl&q=saur&f=hunt-xxl');

  press(button('Edit'));
  press(tile('0001'));
  expect(shown()).toEqual(['0001*', '0002', '0003']);

  press(tile('0002'));
  expect(shown()).toEqual(['0001*', '0002*', '0003']);

  press(tile('0001'));
  expect(shown()).toEqual(['0001', '0002*', '0003']);
  expect(marked()).toEqual(['2']);

  press(button('Done'));
  expect(shown()).toEqual(['0001', '0003']);
});

test('a species with several shiny forms says how many are marked, while marking and on a list of the missing', () => {
  localStorage.setItem(MARK_KEYS.shiny, JSON.stringify(['78']));

  /** What Rapidash's tile shows and what it is called. */
  const rapidash = ({ tile }: ReturnType<typeof grid>) => [
    tile('0078').textContent,
    tile('0078').getAttribute('aria-label'),
  ];

  const counted = ['1/20078', '0078 Rapidash, 1 of 2 shiny forms registered'];

  expect(rapidash(grid('m=shiny&f=hunt-shiny'))).toEqual(counted);
  expect(rapidash(grid('f=hunt-shiny'))).toEqual(counted);

  const shiny = grid('m=shiny');

  expect(rapidash(shiny)).toEqual(['0078', '0078 Rapidash']);
  press(shiny.button('Edit'));
  expect(rapidash(shiny)).toEqual(counted);

  // One with a single form is on the list with nothing marked, which its empty tile says.
  expect(grid('m=shiny&f=hunt-shiny').tile('0001').textContent).toBe('0001');
});

test('Enter held is one press, on the search, Edit and region buttons, a tile, the region list and an entry', () => {
  const everything = [...drawn(h(PokedexPage, { query: 'm=xxl&n=1' })).getElementsByTagName('*')];

  for (const name of [
    'round search',
    'round edit',
    'round regions',
    'grid',
    'register',
    'tiles',
    'sheet regionlist',
    'close',
  ]) {
    // The last, as the region list has a Close of its own before the entry's, which its dialog answers for.
    const box = everything.findLast((one) => one.getAttribute('class') === name);
    const preventDefault = vi.fn();

    expect(box, name).toBeDefined();

    send(box as Element, { type: 'keydown', key: 'Enter', repeat: false, preventDefault });
    expect(preventDefault, name).not.toHaveBeenCalled();

    send(box as Element, { type: 'keydown', key: 'Enter', repeat: true, preventDefault });
    expect(preventDefault, name).toHaveBeenCalledOnce();
  }
});

test('Enter and Escape in the search box close its sheet, but not Enter held since before it had the focus', () => {
  const page = drawn(h(PokedexPage, { query: '' }));
  const sheet = [...page.getElementsByTagName('dialog')].find(
    (one) => one.getAttribute('class') === 'sheet',
  ) as Element;
  const [box] = [...sheet.getElementsByTagName('input')];
  const close = vi.fn();

  const closes = (key: string, repeat: boolean) => {
    close.mockClear();
    send(box as Element, { type: 'keydown', key, repeat, preventDefault() {} });

    return close.mock.calls.length > 0;
  };

  Object.assign(sheet, { close });

  expect(closes('Enter', true)).toBe(false);
  expect(closes('Enter', false)).toBe(true);
  expect(closes('Escape', false)).toBe(true);
  expect(closes('a', false)).toBe(false);
});

test('a mark that could not be saved is said until the reader moves on from it', () => {
  const { tile, button, status } = grid('m=xxl&q=saur');

  press(button('Edit'));
  installFakeStorage().refusesWrites = true;

  for (const next of ['★ 100%', '✨ Has a shiny', 'Done']) {
    press(tile('0001'));
    expect(status()).toBe(UNSAVED);

    press(button(next));
    expect(status()).not.toBe(UNSAVED);
  }
});

test('a mark for what the export holds stays on when its tile or switch is pressed, and the page says why', () => {
  const why = 'This one is in PGSStats.json, so it stays marked.';

  // Venusaur marked by hand too, before the export did.
  localStorage.setItem(MARK_KEYS.xxl, JSON.stringify(['2', '3']));
  localStorage.setItem(EXPORT_MARK_KEYS.xxl, JSON.stringify(['1', '3']));
  holding({ size: 'XXL' }, 1, 3);

  const { page, tile, button, status, shown } = grid('m=xxl&q=saur');

  press(button('Edit'));
  expect(['0001', '0002', '0003'].map((number) => tile(number).getAttribute('aria-disabled'))).toEqual([
    'true',
    'false',
    'true',
  ]);

  for (const number of ['0001', '0003']) {
    press(tile(number));
    expect(status()).toBe(why);
  }

  press(tile('0002'));
  expect(status()).toBe('Press each one you have.');
  expect(shown()).toEqual(['0001*', '0002', '0003*']);

  press(button('Done'));
  press(tile('0001'));

  const dialog = [...page.getElementsByTagName('dialog')].find(
    (one) => one.getAttribute('class') === 'detail',
  ) as Element;

  press(switchOf(dialog).one);
  expect(switchOf(dialog)).toMatchObject({ says: 'XXL Registered', on: true });
  expect(textOf(dialog, 'refusal')).toBe(why);

  press([...dialog.getElementsByTagName('button')].find((one) => one.textContent.startsWith('XXS')) as Element);
  press(switchOf(dialog).one);
  expect(switchOf(dialog)).toMatchObject({ says: 'XXS Registered', on: true });
  expect(textOf(dialog, 'refusal')).toBe('');
});

test('a mark an export no longer open left behind comes off with a press, on its tile or its switch', () => {
  // As another trainer's export leaves Bulbasaur and Venusaur, the second marked by hand as well.
  localStorage.setItem(MARK_KEYS.xxl, JSON.stringify(['3']));
  localStorage.setItem(EXPORT_MARK_KEYS.xxl, JSON.stringify(['1', '2', '3']));
  localStorage.setItem(EXPORT_MARK_KEYS.tiles, JSON.stringify(['1/lucky']));
  holding({ size: 'XXL' }, 2);

  const { tile, button, shown } = grid('m=xxl&q=saur');

  // Nothing goes but by a press.
  expect(shown()).toEqual(['0001*', '0002*', '0003*']);

  press(button('Edit'));
  expect(['0001', '0002', '0003'].map((number) => tile(number).getAttribute('aria-disabled'))).toEqual([
    'false',
    'true',
    'false',
  ]);
  press(tile('0001'));
  press(tile('0003'));
  expect(shown()).toEqual(['0001', '0002*', '0003']);

  // Another press marks it again, as the reader's own.
  press(tile('0003'));
  expect(shown()).toEqual(['0001', '0002*', '0003*']);
  expect(localStorage.getItem(MARK_KEYS.xxl)).toBe(JSON.stringify(['3']));
  expect(localStorage.getItem(EXPORT_MARK_KEYS.xxl)).toBe(JSON.stringify(['2']));

  // With no export open at all.
  inventoryStore.rows = null;

  const dialog = entry('m=lucky&n=1');

  expect(switchOf(dialog)).toMatchObject({ says: 'Lucky Registered', on: true });
  press(switchOf(dialog).one);
  expect(switchOf(dialog)).toMatchObject({ says: 'Lucky Missing', on: false });
});

test('the demo phone holding a Pokémon is no reason for a mark to stay on', () => {
  const madeUp = vi.spyOn(inventoryStore, 'madeUp', 'get').mockReturnValue(true);

  onTestFinished(() => madeUp.mockRestore());
  localStorage.setItem(EXPORT_MARK_KEYS.xxl, JSON.stringify(['1']));
  holding({ size: 'XXL' }, 1);

  const { tile, button } = grid('m=xxl');

  press(button('Edit'));
  expect(tile('0001').getAttribute('aria-disabled')).toBe('false');
});

test('a double press turns marking on or off once, and does nothing to the tile behind the button', () => {
  const { page, tile, button } = grid('m=shiny');
  const start = button('Edit');

  press(start);
  press(start, 2);
  expect(start.textContent).toBe('Done');

  // Bulbasaur has one shiny form to mark, and Meowth three, for which its entry opens.
  press(tile('0001'), 2);
  press(tile('0052'), 2);
  expect(localStorage.getItem(MARK_KEYS.shiny)).toBeNull();
  expect([...page.getElementsByTagName('h2')].some((name) => name.textContent === 'Meowth')).toBe(false);

  press(start);
  press(start, 2);
  expect(start.textContent).toBe('Edit');
});

test('the picture on a filter is no part of its name', () => {
  const { button } = grid('');

  expect(['✨ Has a shiny', '🌿 Spawns in the wild'].map((words) => spoken(button(words)))).toEqual([
    'Has a shiny',
    'Spawns in the wild',
  ]);
});

test('a marked tile goes once the reader changes what the grid shows', () => {
  const { tile, button, shown } = grid('m=xxl&q=saur&f=hunt-xxl');

  press(button('Edit'));
  press(tile('0001'));
  press(button('✨ Has a shiny'));
  expect(shown()).toEqual(['0002', '0003']);

  press(button('✨ Has a shiny'));
  expect(shown()).toEqual(['0002', '0003']);
});

test('a double tap marks one tile and leaves it marked, and as quick a tap on the next marks that', () => {
  const { tile, button } = grid('m=xxl&q=saur&f=hunt-xxl');

  press(button('Edit'));
  press(tile('0001'));
  press(tile('0001'), 2);
  expect(marked()).toEqual(['1']);

  press(tile('0002'), 2);
  expect(marked()).toEqual(['1', '2']);
});
