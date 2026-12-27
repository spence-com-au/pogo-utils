/**
 * Words that change on a page the browser has translated, against stand-ins for what each kind of browser leaves of the
 * pieces of text Preact drew.
 */

import type { Document as XmlDocument, Element as XmlElement, Node as XmlNode } from '@xmldom/xmldom';
import { h, render, type ComponentChildren } from 'preact';
import { expect, test } from 'vitest';

import { drawn } from './testing/drawn.js';
import './translated.js';

type Run = [first: XmlNode, ...others: XmlNode[]];

/** The runs of text right under an element, each cut short by another element. */
function runsIn(element: XmlElement): Run[] {
  const runs: Run[] = [];
  let run: Run | undefined;

  for (const node of element.childNodes) {
    if (node.nodeType !== node.TEXT_NODE) {
      run = undefined;
    } else if (run === undefined) {
      runs.push((run = [node]));
    } else {
      run.push(node);
    }
  }

  return runs;
}

const translated = (run: Run) => `[${run.map(({ nodeValue }) => nodeValue).join('')}]`;

/** Puts a node of the browser's own in place of each run. */
const replace = (make: (page: XmlDocument, words: string) => XmlNode) => (element: XmlElement) => {
  for (const run of runsIn(element)) {
    element.insertBefore(make(run[0].ownerDocument as XmlDocument, translated(run)), run[0]);
    run.forEach((node) => element.removeChild(node));
  }
};

/** As Chrome does. */
const wrap = replace((page, words) => {
  const font = page.createElement('font');

  font.textContent = words;

  return font;
});

/** As Firefox does. */
function merge(element: XmlElement) {
  for (const run of runsIn(element)) {
    const [first, ...others] = run;

    first.nodeValue = translated(run);
    others.forEach((node) => element.removeChild(node));
  }
}

const Name = ({ children }: { children: ComponentChildren }) => children;

const line = (count: number, more: boolean, name = 'Events') =>
  h(
    'p',
    null,
    count,
    ' of ',
    h(Name, null, name),
    h('b', null, 'now'),
    more && ' and ',
    more && h('i', null, 'more'),
    '.',
  );

test.each([
  ['an element in place of each run of text', wrap],
  ['text in place of each', replace((page, words) => page.createTextNode(words))],
  ['the words of each in its first piece', merge],
])('words that change are seen where the browser has put %s', (_, translate) => {
  const page = drawn(line(2, false));
  const paragraph = page.firstChild as unknown as XmlElement;

  /** Translates the line, then draws `next`. */
  const says = (next: ReturnType<typeof line>) => {
    translate(paragraph);
    render(next, page);

    return page.textContent;
  };

  expect(says(line(3, false))).toBe('3 of Eventsnow.');
  expect(says(line(3, true))).toBe('3 of Eventsnow and more.');
  expect(says(line(3, false))).toBe('3 of Eventsnow.');
  expect(says(line(3, false, 'Raids'))).toBe('3 of Raidsnow.');
  expect(says(line(0, false, 'Raids'))).toBe('0 of Raidsnow.');

  // Preact writes a 0 again though it is the same.
  expect(says(line(0, false, 'Raids'))).toBe('0 of Raidsnow.');
});

test('words that stay as they were stay translated', () => {
  const page = drawn(line(2, false));

  wrap(page.firstChild as unknown as XmlElement);
  render(line(2, false), page);
  expect(page.textContent).toBe('[2 of Events]now[.]');
});

test('an element among words that change is not taken off the page, which would lose the focus', () => {
  const page = drawn(line(2, false));
  const paragraph = page.firstChild as unknown as XmlElement;
  const moved: string[] = [];

  wrap(paragraph);

  for (const method of ['insertBefore', 'removeChild'] as const) {
    const real = paragraph[method].bind(paragraph) as (node: XmlNode, before?: XmlNode | null) => XmlNode;

    Object.assign(paragraph, {
      [method](node: XmlNode, before?: XmlNode | null) {
        moved.push(node.nodeName);

        return real(node, before);
      },
    });
  }

  render(line(3, false), page);
  expect(page.textContent).toBe('3 of Eventsnow.');
  expect(moved).not.toContain('b');
});
