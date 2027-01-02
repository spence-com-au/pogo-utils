/**
 * A page as it is first drawn, for a test of what it says to a reader. The tree is `@xmldom/xmldom`'s, as in `xml.ts`:
 * Preact asks a document for elements, attributes and text and for little else, so no browser has to stand behind it.
 *
 * Nothing in it is laid out and its `useEffect`s do not run, so what a page does with its document once drawn is not
 * here to test, but for what `send` has it draw.
 */

import { DOMImplementation, Element as XmlElement, Node as XmlNode } from '@xmldom/xmldom';
import { options, render, type ComponentChild } from 'preact';

/** What Preact has each element call for an event, by the event's name. */
const handlers = new WeakMap<object, Map<string, (event: object) => void>>();

export function drawn(page: ComponentChild): Element {
  const root = new DOMImplementation().createDocument(null, 'root').documentElement as unknown as Element;

  // What Preact asks of an element that xmldom's has not got: a place for handlers, and one for a `style` given apart.
  Object.assign(XmlElement.prototype, {
    addEventListener(this: object, type: string, handler: (event: object) => void) {
      handlers.set(this, new Map(handlers.get(this)).set(type, handler));
    },
    removeEventListener(this: object, type: string) {
      handlers.get(this)?.delete(type);
    },
    style: { setProperty() {} },
  });

  // And, as something goes from the page that is drawn again, a node to take itself off it.
  Object.assign(XmlNode.prototype, {
    remove(this: XmlNode) {
      this.parentNode?.removeChild(this);
    },
  });

  // Neither the effects nor a second drawing, which are for a page somebody has open.
  options.requestAnimationFrame = () => {};
  options.debounceRendering = () => {};

  // Not the address the router goes by, so the page writes nothing over it.
  Object.assign(globalThis, { location: { hash: '' } });
  render(page, root);

  return root;
}

/** What a screen reader says of the text in an element, which is all but the parts hidden from one. */
export const spoken = (element: Element): string =>
  [...(element.childNodes as unknown as Iterable<Element>)]
    .filter((node) => node.nodeType !== 1 || node.getAttribute('aria-hidden') !== 'true')
    .map((node) => (node.nodeType === 1 ? spoken(node) : node.textContent))
    .join('')
    .trim();

/** Types `value` into a box in place of what it holds, as `send` does. */
export const fill = (box: Element, value: string) => send(box, { type: 'input', currentTarget: { value } });

/**
 * Sends `event` to an element of a page already `drawn` and draws the page again. The `useEffect`s of the drawing
 * before run first, so a test mocks them where they want more of a browser.
 */
export function send(element: Element, event: { type: string; [field: string]: unknown }) {
  options.debounceRendering = (redraw) => redraw();
  handlers.get(element)?.get(event.type)?.call(element, event);
  options.debounceRendering = () => {};
}

/**
 * Presses a button or a link, as `send` does, answering whether the press is left to the browser, which would follow
 * the link. A `detail` of 2 is the second press of a double one, and `held` names the keys held.
 */
export function press(pressed: Element, detail = 1, held: Partial<MouseEvent> = {}): boolean {
  let left = true;

  const preventDefault = () => {
    left = false;
  };

  send(pressed, { type: 'click', detail, preventDefault, ...held });

  return left;
}
