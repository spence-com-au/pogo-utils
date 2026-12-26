/**
 * A page as it is first drawn, for a test of what it says to a reader. The tree is `@xmldom/xmldom`'s, as in `xml.ts`:
 * Preact asks a document for elements, attributes and text and for little else, so no browser has to stand behind it.
 *
 * Nothing in it is laid out, no press reaches a handler and no `useEffect` runs, so what a page does with its document
 * once drawn is not here to test.
 */

import { DOMImplementation, Element as XmlElement } from '@xmldom/xmldom';
import { options, render, type ComponentChild } from 'preact';

export function drawn(page: ComponentChild): Element {
  const root = new DOMImplementation().createDocument(null, 'root').documentElement as unknown as Element;

  // What Preact asks of an element that xmldom's has not got: a place for handlers, and one for a `style` given apart.
  Object.assign(XmlElement.prototype, { addEventListener() {}, style: { setProperty() {} } });

  // Neither the effects nor a second drawing, which are for a page somebody has open.
  options.requestAnimationFrame = () => {};
  options.debounceRendering = () => {};

  // Not the address the router goes by, so the page writes nothing over it.
  Object.assign(globalThis, { location: { hash: '' } });
  render(page, root);

  return root;
}
