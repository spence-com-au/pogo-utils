/**
 * What `phoneOf`'s hold does with the finger: it comes up once the panel's wait is over and its screenshot taken, and
 * still comes up where the screenshot fails.
 */

import { expect, test } from 'vitest';

import { type Device } from '../../core/adb.mts';
import { type Image } from '../../core/png.mts';
import { type Touchscreen } from '../../core/touchscreen.mts';
import { phoneOf } from './phone.mts';
import { type Screen } from './screen.mts';

const AT: [number, number] = [0.3, 0.4];

/** A phone whose screenshot is `screenshot`, its touches and waits recorded in the order they happen. */
function held(screenshot: () => Promise<Image>) {
  const events: string[] = [];
  const touch = {
    down: (at) => Promise.resolve(void events.push(`down ${at.join()}`)),
    up: (at) => Promise.resolve(void events.push(`up ${at.join()}`)),
  } as Touchscreen;
  const device = {
    screenshot: () => {
      events.push('screenshot');

      return screenshot();
    },
  } as Device;
  const sleep = (ms: number) => Promise.resolve(void events.push(`sleep ${ms}`));

  return { events, phone: phoneOf({} as Screen, device, touch, sleep) };
}

test('screenshots mid-hold after the panel has come up, and lets go after', async () => {
  const image = { width: 1, height: 1 } as Image;
  const { events, phone } = held(() => Promise.resolve(image));

  await expect(phone.hold(AT)).resolves.toBe(image);
  expect(events).toEqual(['down 0.3,0.4', 'sleep 1500', 'screenshot', 'up 0.3,0.4']);
});

test('lets go of the finger where the screenshot fails', async () => {
  const { events, phone } = held(() => Promise.reject(new Error('screencap died')));

  await expect(phone.hold(AT)).rejects.toThrow('screencap died');
  expect(events).toEqual(['down 0.3,0.4', 'sleep 1500', 'screenshot', 'up 0.3,0.4']);
});
