/**
 * Keeps the words right on a page the browser has translated. Imported by `main.tsx` for what it adds to Preact, which
 * holds on to each piece of text it draws and changes a word by writing to that piece. A browser translating the page
 * takes the pieces off it and puts its own in their place, often one for several, so what Preact writes to one is never
 * seen, and the browser's stays when Preact takes one away.
 *
 * So when an element is drawn with other words in it than before, or with other elements among them, whatever Preact
 * did not put there goes and Preact's own pieces go back, which the browser then finds and translates. An element drawn
 * with the words it had is left as it is, translation and all.
 *
 * This runs as an element is drawn, so a component that draws itself again wants an element around its words.
 */

import { options, type VNode } from 'preact';

/** An element, a piece of text or a component as it is drawn. */
interface Drawn extends VNode {
  /** Its node on the page, by the name Preact's own hooks know it by. */
  __e: Node;

  /** What it was drawn to hold, by the name they know that by. */
  __k: readonly (Drawn | null)[] | null;
}

const isText = ({ type }: Drawn) => (type as unknown) === null;

/** The elements and pieces of text right under an element, where a component stands for what it drew. */
const under = ({ __k: parts }: Drawn): Drawn[] =>
  (parts ?? []).flatMap((part) => (part === null ? [] : typeof part.type === 'function' ? under(part) : [part]));

/** What was right under each element with words in it when it was last drawn: the words, and the elements' nodes. */
const last = new WeakMap<Node, readonly unknown[]>();

const { diffed } = options;

options.diffed = (vnode) => {
  diffed?.(vnode);

  if (typeof vnode.type !== 'string') {
    return;
  }

  const { __e: element } = vnode as Drawn;
  const parts = under(vnode as Drawn);
  const before = last.get(element);

  if (before === undefined && !parts.some(isText)) {
    return;
  }

  const now = parts.map((part) => (isText(part) ? part.props : part.__e));

  last.set(element, now);

  // An empty piece or a 0 counts as changed, as Preact writes those again each time, over what the browser put there.
  if (before === undefined || (now.length === before.length && now.every((one, at) => one && one === before[at]))) {
    return;
  }

  const { childNodes } = element;
  const own = new Set(parts.map((part) => part.__e));

  for (const node of [...childNodes].filter((one) => !own.has(one))) {
    element.removeChild(node);
  }

  for (const [at, part] of parts.entries()) {
    // A browser may also write the words of several pieces into the first of them.
    if (isText(part) && part.__e.nodeValue !== String(part.props)) {
      part.__e.nodeValue = String(part.props);
    }

    // Only what is out of place, since an element taken off the page loses the focus.
    if (childNodes[at] !== part.__e) {
      element.insertBefore(part.__e, childNodes[at] ?? null);
    }
  }
};
