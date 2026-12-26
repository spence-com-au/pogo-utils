/** The channel between the site's browser tabs where the browser makes one, refuses to and has none to make. */

import { afterEach, expect, test, vi } from 'vitest';

import { tabChannel } from './tab-channel.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('two tabs of the same name hear each other', async () => {
  const [here, there] = [tabChannel('pogo-utils:test'), tabChannel('pogo-utils:test')];
  const heard = new Promise((resolve) => there?.addEventListener('message', ({ data }) => resolve(data)));

  here?.postMessage('hello');

  expect(await heard).toBe('hello');

  here?.close();
  there?.close();
});

/** Firefox throws this with cookies blocked, where Chrome makes the channel all the same. */
test('a browser that refuses one goes without', () => {
  vi.stubGlobal('BroadcastChannel', function refused() {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  });

  expect(tabChannel('pogo-utils:test')).toBeNull();
});

test('a browser with none goes without', () => {
  vi.stubGlobal('BroadcastChannel', undefined);

  expect(tabChannel('pogo-utils:test')).toBeNull();
});
