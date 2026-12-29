/**
 * When the Search box turns back into pills after a press leaves it: once the press has clicked, so the taller box
 * does not move the button out from under it, and once another has had time to follow it where it was on a button the
 * box would move. And when text typed in it is read, which waits for a press on Group as well. Played on a bare
 * `EventTarget`, each event sent in the task a browser sends it in.
 */

import { h, options, render } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { AGAIN } from '../press.js';
import { browse, hint, wordAt, type Completion, type Owned } from '../search/complete.js';
import { arranged, type Node } from '../search/tree.js';
import { emptyView } from '../search/view.js';
import { drawn, send as sendTo } from '../testing/drawn.js';
import { ROWS } from '../testing/export.js';
import type { Row } from '../tools/inventory/snapshot.mts';
import { useTypeahead, watchPresses, type TypeaheadInputs } from './search-typeahead.js';

// Run as the page is drawn, there being no frame to wait for.
vi.mock('preact/hooks', async (original) => {
  const hooks = await original<typeof import('preact/hooks')>();

  return { ...hooks, useEffect: hooks.useLayoutEffect };
});

/** What happened, in order: the events the page was sent, and the change once it was made. */
let seen: string[];

let page: EventTarget;
let leaving: AbortController;
let afterPress: ReturnType<typeof watchPresses>['afterPress'];

/** Whether the presses sent are on a button the change would move, as *Copy* is on a phone. */
let onButton: boolean;

beforeEach(() => {
  seen = [];
  page = new EventTarget();
  leaving = new AbortController();
  onButton = false;
  ({ afterPress } = watchPresses(page, leaving.signal, () => onButton));
});

/** A pointer event with the mouse buttons down that a browser says are, or a mouse event. */
function send(type: string, buttons = 0) {
  seen.push(type);
  page.dispatchEvent(Object.assign(new Event(type), { buttons }));
}

/** The box left, which asks for the pills. */
const leave = () => afterPress(() => seen.push('pills'));

const nextTask = () => new Promise((resolve) => setTimeout(resolve));

/** A finger's tap, all of it in one task, the box left by it where it is the `first`. */
function tap(first = false) {
  send('pointerdown', 1);
  send('pointerup');

  if (first) {
    afterPress(
      () => seen.push('pills'),
      () => seen.push('list shut'),
    );
  }

  send('click');
}

/** The clock held for the rest of the test, to be moved on by hand. */
function holdClock() {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
}

test('a mouse button held keeps the pills back until it has been let go and clicked', async () => {
  send('pointerdown', 1);
  leave();
  await nextTask();
  send('pointermove', 1);
  await nextTask();

  expect(seen).not.toContain('pills');

  send('pointerup');
  send('click');
  await nextTask();

  expect(seen.slice(-3)).toEqual(['pointerup', 'click', 'pills']);
});

test('a finger has lifted before the box is left, and the pills wait for its click alone', async () => {
  send('pointerdown', 1);
  send('pointerup');
  leave();
  send('click');
  await nextTask();

  expect(seen).toEqual(['pointerdown', 'pointerup', 'click', 'pills']);
});

test('a mouse let go in a menu or a drag is told by its next move, and the pills are drawn once', async () => {
  send('pointerdown', 2);
  leave();
  await nextTask();
  send('pointermove');
  await nextTask();
  send('pointerup');
  await nextTask();

  expect(seen).toEqual(['pointerdown', 'pointermove', 'pills', 'pointerup']);
});

test('leaving the box by the keyboard waits for no press, not even one whose end was never seen', async () => {
  leave();
  await nextTask();
  send('pointerdown', 1);
  await nextTask();
  leave();
  await nextTask();

  expect(seen).toEqual(['pills', 'pointerdown', 'pills']);
});

test('taps on a button the pills would move keep them back until no other follows, the list shut by the first', () => {
  holdClock();
  onButton = true;
  tap(true);
  vi.advanceTimersByTime(AGAIN - 100);
  tap();
  vi.advanceTimersByTime(AGAIN - 100);
  tap();
  vi.advanceTimersByTime(AGAIN - 1);

  const tapped = ['pointerdown', 'pointerup', 'click'];

  expect(seen).toEqual([...tapped, 'list shut', ...tapped, ...tapped]);

  vi.advanceTimersByTime(1);
  expect(seen.at(-1)).toBe('pills');
});

test('a press elsewhere, held past the wait, keeps the pills back until it is let go', () => {
  holdClock();
  onButton = true;
  tap(true);
  onButton = false;
  send('pointerdown', 1);
  vi.advanceTimersByTime(AGAIN * 2);
  expect(seen).not.toContain('pills');

  send('pointerup');
  send('click');
  vi.advanceTimersByTime(0);
  expect(seen.slice(-2)).toEqual(['click', 'pills']);
});

/** The box left by a press on Group or the sort, which has its text read ahead of the button. */
const leaveToArrange = () =>
  afterPress(
    () => seen.push('pills'),
    () => seen.push('list shut'),
    () => seen.push('read'),
  );

test('a press on Group or the sort has the text read as it clicks, ahead of the button', async () => {
  send('pointerdown', 1);
  leaveToArrange();
  await nextTask();
  expect(seen).toEqual(['pointerdown']);

  // Added last, since Node calls the listeners in the order they came and a browser calls the page's ahead of these.
  page.addEventListener('click', () => seen.push('button'));

  send('pointerup');
  send('click');
  await nextTask();
  expect(seen.slice(1)).toEqual(['pointerup', 'click', 'read', 'button', 'list shut', 'pills']);

  // A later click is another press's, so nothing is read again.
  send('click');
  expect(seen.slice(-2)).toEqual(['click', 'button']);
});

test('a press on Group or the sort dragged off it has the text read all the same', async () => {
  send('pointerdown', 1);
  leaveToArrange();
  await nextTask();
  send('pointerup');
  await nextTask();

  expect(seen).toEqual(['pointerdown', 'pointerup', 'read', 'list shut', 'pills']);
});

test('a page left during the wait is not changed', () => {
  holdClock();
  onButton = true;
  tap(true);
  leaving.abort();
  vi.advanceTimersByTime(AGAIN * 2);

  expect(seen).not.toContain('pills');
});

test('refused text is back in the box as it was typed, and any other without what is left half way', async () => {
  const field = { value: '', focus() {}, setSelectionRange() {} };
  let box = {} as ReturnType<typeof useTypeahead>;

  // Left by the keyboard, so nothing is pressed.
  vi.stubGlobal('Element', EventTarget);
  vi.stubGlobal('document', { addEventListener() {}, getElementById: () => null });
  onTestFinished(() => void vi.unstubAllGlobals());

  drawn(
    h(() => {
      box = useTypeahead({
        setTree() {},
        setView() {},
        setEditing() {},
        dropTyped() {},
        known: new Map(),
        views: new Map(),
        named: [],
        view: emptyView(),
      } as unknown as TypeaheadInputs);

      return null;
    }, {}),
  );

  box.inputRef.current = field as unknown as HTMLInputElement;
  options.debounceRendering = queueMicrotask;

  /** What is said to be wrong with `text` once the box is left, and what the box holds once it is opened again. */
  async function reopened(text: string) {
    field.value = text;
    box.onInput({} as InputEvent);
    await nextTask();
    box.stopTyping({ relatedTarget: null } as FocusEvent);
    await nextTask();

    const { rawError } = box;

    box.startTyping();
    await nextTask();

    return [rawError, box.raw];
  }

  expect(await reopened('(pikachu & cp')).toEqual(['A `(` is never closed', '(pikachu & cp']);
  expect(await reopened('shiny & @1 & lucky)')).toEqual([expect.any(String), 'shiny & @1 & lucky)']);
  expect(await reopened('shiny & cp')).toEqual([null, 'shiny']);
});

test('text typed is not read until a press on a card has clicked, where Safari focuses the results in its place', () => {
  const setTree = vi.fn();
  const card = { closest: (selector: string) => (selector === '.mons' ? page : null) };
  const results = { contains: (other: unknown) => other === page };
  let box = {} as ReturnType<typeof useTypeahead>;

  holdClock();

  // The page stands for the card, as what its events are sent to.
  vi.stubGlobal('Element', EventTarget);
  vi.stubGlobal('document', Object.assign(page, { getElementById: () => null, ...card }));
  onTestFinished(() => void vi.unstubAllGlobals());

  drawn(
    h(() => {
      box = useTypeahead({
        setTree,
        setEditing() {},
        dropTyped() {},
        known: new Map(),
        views: new Map(),
        named: [],
      } as unknown as TypeaheadInputs);

      return null;
    }, {}),
  );

  box.inputRef.current = { value: 'shiny', selectionStart: 5, selectionEnd: 5 } as HTMLInputElement;
  box.onInput({} as InputEvent);
  send('pointerdown', 1);
  box.stopTyping({ relatedTarget: results } as unknown as FocusEvent);
  expect(setTree).not.toHaveBeenCalled();

  send('pointerup');
  send('click');
  vi.advanceTimersByTime(AGAIN);
  expect(setTree).toHaveBeenCalledOnce();
});

test('the box scrolls to the end of a paste that goes in after a waiting joiner, ahead of a view tail or not', () => {
  // Ten characters fit in it, each 10 pixels wide.
  const field = {
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
    clientWidth: 100,
    scrollLeft: 0,
    get scrollWidth() {
      return this.value.length * 10;
    },
    setSelectionRange(start: number, end: number) {
      Object.assign(this, { selectionStart: start, selectionEnd: end });
    },
    focus() {},
  };

  const execCommand = (_: string, __: boolean, text: string) => {
    const caret = field.selectionStart + text.length;

    field.value = field.value.slice(0, field.selectionStart) + text + field.value.slice(field.selectionEnd);
    field.setSelectionRange(caret, caret);
  };

  vi.stubGlobal('document', Object.assign(page, { getElementById: () => null, execCommand }));
  onTestFinished(() => void vi.unstubAllGlobals());

  for (const [group, tail] of [
    [[], ''],
    [['species'], ' | group by species'],
  ]) {
    const inputs = { unshortened: 'shiny', view: { ...emptyView(), group }, setEditing() {} };

    const root = drawn(
      h(() => {
        const box = useTypeahead({ ...inputs, known: new Map(), views: new Map() } as unknown as TypeaheadInputs);

        box.inputRef.current = field as unknown as HTMLInputElement;

        return h('input', { onFocus: box.startTyping, onBeforeInput: box.onBeforeInput });
      }, {}),
    );

    const input = root.getElementsByTagName('input')[0] as Element;
    const names = 'pikachu,'.repeat(20).slice(0, -1);

    Object.assign(field, { value: `shiny${tail}`, scrollLeft: 0 });
    sendTo(input, { type: 'focus' });
    sendTo(input, { type: 'beforeinput', data: names, cancelable: true, preventDefault() {} });

    expect(field.value).toBe(`shiny & ${names}${tail}`);
    expect(field.selectionEnd * 10).toBeGreaterThan(field.scrollLeft);
    expect(field.selectionEnd * 10).toBeLessThanOrEqual(field.scrollLeft + field.clientWidth);
  }
});

/**
 * Puts up a box whose names have yet to load. What it returns types a text in the box, takes the steps a reader does
 * next, and answers with the list and the line under it just before the names load and just after.
 */
function beforeNames() {
  const field = {
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
    focus() {},
    setSelectionRange() {},
  } as unknown as HTMLInputElement;

  let box = {} as ReturnType<typeof useTypeahead>;

  vi.stubGlobal('document', { addEventListener() {}, getElementById: () => null, execCommand() {} });
  onTestFinished(() => void vi.unstubAllGlobals());

  const Box = ({ owned }: { owned: Owned }) => {
    box = useTypeahead({ known: new Map(), views: new Map(), named: [], owned } as unknown as TypeaheadInputs);

    return null;
  };

  const root = drawn(h(Box, { owned: {} }));
  const listed = () => ({ rows: box.offered.map(({ label }) => label), active: box.active, footer: box.footer });

  options.debounceRendering = queueMicrotask;
  box.inputRef.current = field;

  return async (text: string, ...steps: ((now: typeof box) => void)[]) => {
    render(h(Box, { owned: {} }), root);
    Object.assign(field, { value: text, selectionStart: text.length, selectionEnd: text.length });
    box.onInput({} as InputEvent);
    await nextTask();

    for (const step of steps) {
      step(box);
      await nextTask();
    }

    const before = listed();

    render(h(Box, { owned: { costume: ['Fall 2022'], form: ['Shinyish', 'Regional', 'CPU'] } }), root);
    await nextTask();

    return { before, after: listed() };
  };
}

/** A press on the row with this label. */
const pressRow = (label: string) => (box: ReturnType<typeof useTypeahead>) => {
  const row = box.offered.find((one) => one.label === label);

  expect(row, label).toBeDefined();
  box.take(row as Completion);
};

test('a word typed before the names load is offered them as they do, unless the keyboard is on a row', async () => {
  const landing = beforeNames();
  const down = (box: ReturnType<typeof useTypeahead>) =>
    box.onKeyDown({ key: 'ArrowDown', preventDefault() {} } as KeyboardEvent);

  expect(await landing('fall 2022')).toMatchObject({ before: { rows: [] }, after: { rows: ['Fall 2022'] } });
  expect(await landing('shiny')).toMatchObject({ before: { rows: ['Shiny'] }, after: { rows: ['Shiny', 'Shinyish'] } });

  for (const { before, after } of [await landing('shiny', down), await landing('')]) {
    expect(after).toEqual(before);
  }
});

test('a kind opened from its name by a press stays open as the names load, and so do the kinds behind it', async () => {
  const landing = beforeNames();
  const opened = await landing('region', pressRow('Region'));
  const back = await landing('region', pressRow('Region'), pressRow('All terms'));

  expect(opened.before.rows.slice(0, 2)).toEqual(['All terms', 'Kanto']);
  expect(opened.after).toEqual(opened.before);
  expect(back.before.rows).toEqual(browse('').map(({ label }) => label));
  expect(back.after).toEqual(back.before);
});

test('a range just taken keeps the line saying what goes after it as the names load', async () => {
  const { before, after } = await beforeNames()('cp', pressRow('CP'));

  expect(before).toEqual({ rows: [], active: -1, footer: hint('cp', wordAt('cp', 2)) });
  expect(before.footer).toBeDefined();
  expect(after).toEqual(before);
});

test('a search typed before the export opens is read again as it does, a word of it being a tag there', async () => {
  const rows = [{ ...ROWS[0], nickname: null, tags: ['Baby', 'Keepers'] }] as Row[];

  vi.stubGlobal('Element', EventTarget);
  vi.stubGlobal('document', { addEventListener() {}, getElementById: () => null });
  onTestFinished(() => void vi.unstubAllGlobals());

  /** What the box reads its search as, each time it does, with the export opened once `step` has been taken. */
  async function reads(step: (box: ReturnType<typeof useTypeahead>) => void) {
    const read: string[] = [];
    let box = {} as ReturnType<typeof useTypeahead>;

    const Box = ({ rows: held }: Pick<TypeaheadInputs, 'rows'>) => {
      box = useTypeahead({
        rows: held,
        unshortened: 'baby, keepers',
        setTree: (tree: Node) => read.push(arranged(tree)),
        setView() {},
        setEditing() {},
        dropTyped() {},
        known: new Map(),
        views: new Map(),
        named: ['Keepers'],
        view: emptyView(),
      } as unknown as TypeaheadInputs);

      return null;
    };

    const root = drawn(h(Box, { rows: null }));

    options.debounceRendering = queueMicrotask;
    box.inputRef.current = {
      value: 'baby, keepers',
      focus() {},
      setSelectionRange() {},
    } as unknown as HTMLInputElement;
    step(box);
    await nextTask();
    box.stopTyping({ relatedTarget: null } as FocusEvent);
    await nextTask();
    render(h(Box, { rows }), root);
    await nextTask();

    return read;
  }

  expect(await reads((box) => box.onInput({} as InputEvent))).toEqual(['eggsonly,filter(Keepers)', 'baby,keepers']);

  // A box only opened has nothing typed in it, so a link's search stays as the link has it.
  expect(await reads((box) => box.startTyping())).toEqual([]);
});

test('text typed is not read while a press is down on Group or the sort, which the results could move', () => {
  const setTree = vi.fn();
  const field = { value: 'shiny', selectionStart: 5, selectionEnd: 5 } as HTMLInputElement;
  let box = {} as ReturnType<typeof useTypeahead>;

  holdClock();

  // The page stands for the button too, as what its events are sent to.
  const closest = (selector: string) => (selector === '.arrange' ? page : null);

  vi.stubGlobal('Element', EventTarget);
  vi.stubGlobal('document', Object.assign(page, { getElementById: () => null, closest }));
  onTestFinished(() => void vi.unstubAllGlobals());

  drawn(
    h(() => {
      box = useTypeahead({
        setTree,
        dropTyped() {},
        known: new Map(),
        views: new Map(),
        named: [],
      } as unknown as TypeaheadInputs);

      return null;
    }, {}),
  );

  box.inputRef.current = field;
  box.onInput({} as InputEvent);
  send('pointerdown', 1);
  vi.advanceTimersByTime(10_000);
  expect(setTree).not.toHaveBeenCalled();

  send('pointerup');
  vi.advanceTimersByTime(10_000);
  expect(setTree).toHaveBeenCalledOnce();
});
