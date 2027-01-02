/**
 * `said` exists because `catch` binds `unknown` and a `throw` is not obliged to have thrown an `Error`. Every page here
 * reports a failure by putting this string in front of a reader, so the case it guards against is the one that reads
 * worst: a banner saying something went wrong and then saying `undefined` about what.
 */

import { expect, test } from 'vitest';

import { messageOf, said, sentence, storageRefusal } from './errors.js';

test('a caught value says what it is, whether or not it was ever an Error', () => {
  // The ordinary case, and the only one that reaching straight for `.message` would have got right.
  expect(said(new Error('no route named Melbourne Zoo'))).toBe('no route named Melbourne Zoo');
  expect(said(new TypeError('tzlookup is not a function'))).toBe('tzlookup is not a function');

  // A thrown string reads as itself. This is the one the module exists for: `.message` on a string is `undefined`, and
  // `undefined` in the banner is a page that has noticed a failure and refuses to say which.
  expect(said('fetch aborted')).toBe('fetch aborted');

  // And the two values that would otherwise throw a second time inside the handler reporting the first.
  expect([said(null), said(undefined)]).toEqual(['null', 'undefined']);

  // The check is `instanceof` rather than a `message` field, so something shaped like an error is not taken for one.
  // Worth pinning because the looser check reads as more generous and is how a plain object's message gets trusted.
  expect(said({ message: 'not an Error' })).toBe('[object Object]');
});

test('a full stop is added only where nothing ends the sentence', () => {
  expect(sentence('Could not connect: the phone is in use')).toBe('Could not connect: the phone is in use.');

  for (const ended of ['The device was disconnected.', 'the phone did not answer: is it still plugged in?', 'Stop!']) {
    expect(sentence(ended)).toBe(ended);
  }
});

test('full and blocked storage are told from any other failure, and in plain words', () => {
  const setItem = "Failed to execute 'setItem' on 'Storage': Setting the value of 'x' exceeded the quota.";

  expect(storageRefusal(new DOMException(setItem, 'QuotaExceededError'))).toBe(
    'This browser has no room to save that.',
  );
  expect(storageRefusal(new DOMException('Access is denied for this document.', 'SecurityError'))).toBe(
    'This browser is not letting the site save anything.',
  );

  expect(
    [new DOMException('', 'AbortError'), new Error('it is not a backup file'), 'a string'].map(storageRefusal),
  ).toEqual([null, null, null]);
});

/**
 * The shapes below are undici's own, measured rather than assumed: a connect failure is a `TypeError` over an
 * `AggregateError` whose own message is empty and whose entries are one per address tried. A reporter reading
 * `message` alone printed `fetch failed` for every failure below HTTP and named none of them.
 */
test('a failure is reported with its cause rather than as a bare wrapper', () => {
  const connect = new TypeError('fetch failed', {
    cause: new AggregateError([
      new Error('connect ETIMEDOUT 159.203.148.75:443'),
      new Error('connect ECONNREFUSED :::443'),
    ]),
  });

  expect(messageOf(connect)).toBe('fetch failed: connect ETIMEDOUT 159.203.148.75:443, connect ECONNREFUSED :::443');

  // A DNS failure hangs one ordinary error off `cause`, which says enough on its own.
  expect(messageOf(new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND ntfy.sh') }))).toBe(
    'fetch failed: getaddrinfo ENOTFOUND ntfy.sh',
  );

  // A cause the message above it already quotes is not said twice.
  expect(messageOf(new Error('data/one.gpx: 404', { cause: new Error('404') }))).toBe('data/one.gpx: 404');

  // A cause the message above it merely reads as a fragment of is its own reason, not a repeat of one.
  expect(messageOf(new Error('Request failed: 503 reading /api/config', { cause: new Error('503') }))).toBe(
    'Request failed: 503 reading /api/config: 503',
  );

  // `cause` is writable, so a cycle is reachable, and a walk that circled one would hang an overnight run silently.
  const circular = new Error('outer');

  circular.cause = new Error('inner', { cause: circular });

  expect(messageOf(circular)).toBe('outer: inner');

  expect(messageOf(new Error('Try later'))).toBe('Try later');
  expect(messageOf('not an error at all')).toBe('not an error at all');
});
