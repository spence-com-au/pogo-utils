/**
 * The DOM helpers pages share: for putting text on the clipboard, handing a file over, reading the keys, scrolling a
 * strip to one of its items and building or finding an element. An id matching nothing is a broken page rather than a
 * case to handle, so `byId` throws where the disagreement is instead of letting a `null` travel until something further
 * along trips over it.
 */

/**
 * Copy text to the clipboard, falling back to `execCommand` for insecure contexts (e.g. served over plain HTTP, where
 * the async Clipboard API is unavailable). Returns a promise that resolves to true on success.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);

      return true;
    }
  } catch {
    /* fall through to legacy path */
  }

  try {
    // An open dialog keeps the focus from what is outside it, and the browser would say it copied and copy nothing.
    const holder = document.querySelector('dialog[open]') ?? document.body;

    // Where a reader on the keyboard is, who goes on from there once the text is copied.
    const focused = document.querySelector<HTMLElement>(':focus-visible');

    const ta = document.createElement('textarea');

    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    holder.appendChild(ta);
    ta.focus();
    ta.select();

    const ok = document.execCommand('copy');

    holder.removeChild(ta);
    focused?.focus();

    return ok;
  } catch {
    return false;
  }
}

/**
 * Copy text still being worked out. A browser takes a write to the clipboard only soon after the press asking for it,
 * and Safari only during it, so where the browser can, the write starts at once and takes the text when it is ready.
 * Otherwise the text is copied once it is ready, as `copyText` copies it. Resolves false where nothing was copied,
 * which is so where the text comes to nothing or fails.
 */
export async function copyWhenReady(text: Promise<string | null>): Promise<boolean> {
  const ready = text.catch(() => null);

  if (typeof ClipboardItem === 'function' && navigator.clipboard && window.isSecureContext) {
    const blob = ready.then((written) => {
      if (written === null) {
        throw new Error('nothing to copy');
      }

      return new Blob([written], { type: 'text/plain' });
    });

    // Marked as handled, since a browser that cannot take the item never reads it.
    blob.catch(() => undefined);

    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);

      return true;
    } catch {
      /* fall through to copying it once it is ready */
    }
  }

  const done = await ready;

  return done !== null && copyText(done);
}

/**
 * Hand text or bytes over as a download, a synthetic click on an `<a download>` being the only way a page can name a
 * file. Bytes must sit over an `ArrayBuffer`, since a view of a `SharedArrayBuffer` is no `BlobPart`.
 */
export function download(part: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([part], { type }));
  const a = document.createElement('a');

  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Whether an input method is composing text with this key, such as the Enter that accepts it. `isComposing` misses that
 * Enter in [Safari](https://bugs.webkit.org/show_bug.cgi?id=165004), where the code is 229 as it is elsewhere.
 */
export const isComposingKey = ({ keyCode }: KeyboardEvent) => keyCode === 229;

/** Whether a modifier is held, which makes a press or a key the browser's, as Ctrl opens a link in a new tab. */
export const isModified = ({ altKey, ctrlKey, metaKey, shiftKey }: KeyboardEvent | MouseEvent) =>
  altKey || ctrlKey || metaKey || shiftKey;

/**
 * Steps an open dialog to the one before on the left arrow key and to the next on the right. An arrow with a modifier
 * held is the browser's, as Alt and left goes back a page, and one pressed in a `.scroll` box scrolls it sideways. One
 * that something in the dialog has answered is that thing's, as on the grip a costume is moved by.
 */
export function stepByArrow(event: KeyboardEvent, step: (by: number) => void) {
  const { key, target } = event;

  if (event.defaultPrevented || isModified(event) || (target as Element).closest('.scroll')) {
    return;
  }

  if (key === 'ArrowLeft') {
    step(-1);
  } else if (key === 'ArrowRight') {
    step(1);
  }
}

/**
 * Scrolls `strip`, where it scrolls sideways, as far as it takes to have all of the item matching `selector` in view,
 * with the strip's `scroll-padding` beside it, as a browser keeps beside what it scrolls to. By the strip's own
 * `scrollLeft` rather than `scrollIntoView`, which would scroll the page too.
 */
export function showIn(strip: HTMLElement | null, selector: string) {
  const item = strip?.querySelector<HTMLElement>(selector);

  if (!strip || !item) {
    return;
  }

  // A strip that sets none has `auto`, which is no number.
  const { scrollPaddingLeft, scrollPaddingRight } = getComputedStyle(strip);
  const left = item.offsetLeft - strip.offsetLeft - (parseFloat(scrollPaddingLeft) || 0);
  const right = item.offsetLeft - strip.offsetLeft + item.offsetWidth + (parseFloat(scrollPaddingRight) || 0);

  if (left < strip.scrollLeft) {
    strip.scrollLeft = left;
  } else if (right > strip.scrollLeft + strip.clientWidth) {
    strip.scrollLeft = right - strip.clientWidth;
  }
}

/**
 * An element, optionally with a class and some text. An empty `className` is skipped where an empty `text` is not, so
 * `el('span', null, '')` is a classless empty span rather than one reading `null`.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string | null,
  text?: string | null,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);

  if (className) {
    node.className = className;
  }

  if (text != null) {
    node.textContent = text;
  }

  return node;
}

/** The element with this id. */
export function byId(id: string): HTMLElement {
  const node = document.getElementById(id);

  if (node === null) {
    throw new Error(`#${id}: no such element`);
  }

  return node;
}
