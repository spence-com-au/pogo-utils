/**
 * The pure parts of the `find-missing-events` audit in `compare-sources.mts`, split out so a test can import them: that
 * script runs at import time, fetching the live site.
 */

import { byCodeUnit } from '../../../../src/code-unit.ts';
import type { FeedEvent } from '../../../../src/types.js';
import { containment } from './matching.mts';
import { fail, IN_PERSON_URL, jsonLd, NEWS_URL, slugOf } from './newsroom.mts';

// Articles per page, fixed by the site: a page answers with thirty however the offset is phrased.
export const PAGE_SIZE = 30;

// A guard on the walk, not a horizon. The archive ran to eight pages when this was written, so tripping this means the
// stop condition has stopped working rather than that the archive is deep.
const MAX_PAGES = 20;

// How much of a candidate's name has to appear in the headline before it is worth putting in front of a reader. Set low
// on purpose, to keep a plural headline that names a series rather than one event: "City Safaris in Europe" against
// "City Safari: Marseille" shares two of three words and scores 0.67. A true pair usually scores 1.0 and the weakest
// genuine one seen (a Wild Area ticketing update against the Wild Area itself) scores 0.86, while unrelated events
// sharing only "City" or "Safari" sit at 0.6, so the tail is weak by design and the reader sorts it.
const CANDIDATE_FLOOR = 0.5;

export interface Article {
  slug: string;
  headline: string;
  published: string;
}

export interface Listing {
  slug: string;
  name: string;
  start: string;
  end: string;
}

export interface Candidate {
  source: 'feed' | 'local';
  eventID: string;
  name: string;
}

export interface Scored extends Candidate {
  score: number;
}

/**
 * One page of the archive.
 *
 * The `ItemList` gives identity and the `<pg-date-format>` timestamps give dates, and the two are joined by the order
 * each is written in because neither carries the other's key; only afterwards are the articles sorted by their
 * `position`, so the sort cannot shift a date onto another headline. A count mismatch means the page's shape has moved,
 * so it fails here rather than silently pairing a headline with somebody else's date.
 */
export function parseNewsPage(html: string, url: string): Article[] {
  const lists = jsonLd(html, 'ItemList');

  if (lists.length !== 1) {
    fail(`${url}: expected one schema.org ItemList, found ${lists.length}`);
  }

  const listed = lists[0]?.itemListElement;

  if (!Array.isArray(listed)) {
    fail(`${url}: the schema.org ItemList has no itemListElement array — the page layout has changed`);
  }

  const items = listed as { url: string; name: string; position: number }[];
  const stamps = [...html.matchAll(/<pg-date-format[^>]*timestamp="(\d+)"/g)].map(([, stamp]) => Number(stamp));

  if (items.length !== stamps.length) {
    fail(`${url}: ${items.length} listed articles but ${stamps.length} dates — the page layout has changed`);
  }

  return items
    .map((item, i) => ({ item, stamp: stamps[i] }))
    .toSorted((a, b) => a.item.position - b.item.position)
    .map(({ item, stamp }) => ({
      slug: slugOf(item.url),
      headline: item.name,
      published: new Date(stamp ?? NaN).toISOString().slice(0, 10),
    }));
}

/**
 * The whole news archive, newest first.
 *
 * Stops when a page contributes nothing new rather than on a page count or an empty page, because the last page
 * overlaps the one before it — the final fetch returned nineteen already-seen articles, not zero. `fetchPage` is the
 * page fetch, taken as an argument so that a test can walk a fake archive.
 */
export async function walkNews(fetchPage: (url: string) => Promise<string>) {
  const articles: Article[] = [];
  const seen = new Set<string>();

  for (let page = 0; page < MAX_PAGES; page++) {
    // `?nr=`, not `?no=`: the page ignores `no` and serves the newest thirty, so a walk on it re-reads page one.
    const url = `${NEWS_URL}?nr=${page * PAGE_SIZE}`;

    const fresh = parseNewsPage(await fetchPage(url), url).filter((article) => !seen.has(article.slug));

    // An empty first page passes both of `parseNewsPage`'s shape checks, and would otherwise read as an archive with
    // nothing in it to miss.
    if (fresh.length === 0 && page === 0) {
      fail(`${url}: no articles listed on the first page — the page layout has changed`);
    }

    if (fresh.length === 0) {
      return articles;
    }

    for (const article of fresh) {
      seen.add(article.slug);
    }

    articles.push(...fresh);
  }

  fail(`${NEWS_URL}: still finding new articles after ${MAX_PAGES} pages — the stop condition has stopped working`);
}

/**
 * Every listing on the in-person events index, `end` falling back to `start`.
 *
 * Worth reading despite the news archive covering the same announcements, because it is scoped to exactly what this
 * skill hunts — in person, in one place — and states its dates in the markup instead of burying them in prose, which is
 * the step most likely to be got wrong. Its weakness is that it is curated and short, carrying City Safari, GO Fest and
 * the championships and nothing else, so it confirms coverage rather than replacing the archive. Its `eventStatus` is
 * not to be trusted either: it still read `EventScheduled` for a City Safari the news had already postponed.
 */
export function parseInPerson(html: string): Listing[] {
  const events = jsonLd(html, 'Event') as { url: string; name: string; startDate: string; endDate?: string }[];

  if (events.length === 0) {
    fail(`${IN_PERSON_URL}: no schema.org Event found — the page shape has changed`);
  }

  const day = (date: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? date
      : fail(`${IN_PERSON_URL}: ${date} is not a date — the page shape has changed`);

  return events.map((event) => ({
    slug: slugOf(event.url),
    name: event.name,
    start: day(event.startDate),
    end: day(event.endDate ?? event.startDate),
  }));
}

/** Descending by score, ties broken the same way on the source, ID and name, so that a run reads the same twice. */
export function byScore(a: Scored, b: Scored) {
  return (
    b.score - a.score ||
    byCodeUnit(b.source, a.source) ||
    byCodeUnit(b.eventID, a.eventID) ||
    byCodeUnit(b.name, a.name)
  );
}

/** The few events a headline most plausibly refers to, best first, or nothing if none is close enough. */
export function candidatesFor(headline: string, events: Candidate[]) {
  return events
    .map((candidate) => ({ ...candidate, score: containment(candidate.name, headline) }))
    .toSorted(byScore)
    .slice(0, 3)
    .filter((candidate) => candidate.score >= CANDIDATE_FLOOR);
}

/** `fn` over every item, at most `limit` at a time, in the items' order. */
export async function mapPooled<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>) {
  const results: R[] = [];
  let next = 0;

  const worker = async () => {
    while (next < items.length) {
      const i = next++;

      results[i] = await fn(items[i] as T);
    }
  };

  await Promise.all(Array.from({ length: limit }, worker));

  return results;
}

/**
 * What a local article link is still worth revisiting for: the last date the entries behind it hold, and whether its
 * prose names a date after that which is still to come. `undefined` once both the entries and the prose are over, so
 * there is nothing to revisit. An entry with no end is never over, whether its article says there is none or only gives
 * none.
 */
export function revisitOf(entries: Pick<FeedEvent, 'end'>[], runsTo: string | undefined, today: string) {
  const heldTo = entries.map((entry) => entry.end?.slice(0, 10) ?? '').reduce((a, b) => (a > b ? a : b));
  const running = heldTo >= today || entries.some((entry) => !entry.end);
  const ahead = (runsTo ?? '') >= today;

  return running || ahead ? { heldTo, past: ahead && (runsTo ?? '') > heldTo } : undefined;
}

/**
 * Which slugs a source already names, and which articles are left to date: `unmatched` ones no source names and `ours`
 * ones a local entry links to, each with the entries that link to it. Local entries are keyed both ways because an
 * `eventID` here is hand-written and need not equal the slug of the link it carries.
 */
export function accountFor<Entry extends Pick<FeedEvent, 'eventID' | 'link'>>(
  news: Article[],
  feed: Pick<FeedEvent, 'eventID'>[],
  local: Entry[],
) {
  const known = new Set([
    ...feed.map((entry) => entry.eventID),
    ...local.map((entry) => slugOf(entry.link)),
    ...local.map((entry) => entry.eventID),
  ]);

  return {
    known,
    unmatched: news.filter((article) => !known.has(article.slug)),
    ours: news
      .map((article) => ({ article, entries: local.filter((entry) => slugOf(entry.link) === article.slug) }))
      .filter(({ entries }) => entries.length > 0),
  };
}

/** When an article's prose has its event over: the furthest-future date it names, and whether it says it has no end. */
export interface Run {
  to: string | undefined;
  endless: boolean;
}

/**
 * Splits the unmatched articles by when their prose has them over: `live` names a date from `today` on or says there is
 * no end, `undated` names no date, and `ended` counts those naming only past dates.
 */
export function partitionByDate(unmatched: Article[], runOf: (article: Article) => Run, today: string) {
  const isLive = ({ to, endless }: Run) => endless || (to ?? '') >= today;
  const live = unmatched.filter((article) => isLive(runOf(article)));
  const undated = unmatched.filter((article) => !isLive(runOf(article)) && runOf(article).to === undefined);

  return { undated, live, ended: unmatched.length - live.length - undated.length };
}

/** The undated articles whose headline names an event a source already holds, with what they might be about. */
export function updatesAmong(undated: Article[], candidates: Candidate[]) {
  return undated
    .map((article) => ({ article, found: candidatesFor(article.headline, candidates) }))
    .filter(({ found }) => found.length > 0);
}
