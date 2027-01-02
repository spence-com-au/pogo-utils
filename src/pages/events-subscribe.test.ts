/** What the calendar dialog says beside the address, read off it as it is drawn. */

import { h, render } from 'preact';
import { expect, onTestFinished, test, vi } from 'vitest';

import { drawn, press } from '../testing/drawn.js';
import { Subscribe } from './events-subscribe.js';

test('the steps for Google Calendar say that the hours there can be wrong, and no others do', () => {
  // Google reads the feed's local times as UTC, where an iPhone shows them as they are written.
  vi.stubGlobal('document', { baseURI: 'https://example.invalid/' });
  onTestFinished(() => void vi.unstubAllGlobals());

  const [steps] = drawn(h(Subscribe, { dialogRef: { current: null } })).getElementsByTagName('dl');
  const [, google, iphone] = (steps?.textContent ?? '').split(/Google Calendar|iPhone/);

  expect(google).toContain('wrong hour');
  expect(iphone).toContain('Add Subscription Calendar');
  expect(iphone).not.toContain('hour');
});

test('the button beside the address says that it has copied it, in the look every copy has', async () => {
  vi.stubGlobal('document', { baseURI: 'https://example.invalid/' });
  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('navigator', { clipboard: { writeText: async () => {} } });
  onTestFinished(() => void vi.unstubAllGlobals());

  const subscribe = () => h(Subscribe, { dialogRef: { current: null } });
  const page = drawn(subscribe());
  const copy = page.getElementsByTagName('button')[0] as Element;

  expect(copy.getAttribute('class')).toBeNull();
  press(copy);

  await vi.waitFor(() => {
    render(subscribe(), page);
    expect(copy.textContent).toBe('Copied');
  });

  expect(copy.getAttribute('class')).toBe('worked');
});
