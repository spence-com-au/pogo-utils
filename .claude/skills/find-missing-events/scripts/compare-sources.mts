/**
 * Line up everything pokemongo.com has announced against the two sources the Events page merges, and print four lists:
 * articles no source names that have not yet finished, undated ones whose headline names an event a source holds,
 * in-person listings no source names, and still-running articles `data/events.json` links to but may hold only in part.
 *
 * Reads the whole news archive, the in-person index, the ScrapedDuck feed and `data/events.json`, matches articles to
 * events by slug, and dates each unmatched article by the furthest-future date its prose names (`latestDateNamed`).
 * The feed's URL and the local list's path are the ones `src/event-feed.ts` gives the rest of the repository.
 *
 * `SKILL.md` has the reasoning behind each list it prints and how to triage it.
 */

import { existsSync, readFileSync } from 'node:fs';
import { byCodeUnit } from '../../../../src/code-unit.ts';
import { LOCAL_EVENTS, UPSTREAM_URL } from '../../../../src/event-feed.ts';
import type { FeedEvent } from '../../../../src/types.js';
import {
  type Article,
  type Candidate,
  candidatesFor,
  mapPooled,
  parseInPerson,
  revisitOf,
  walkNews,
} from './audit.mts';
import {
  articleHtml,
  articleText,
  fail,
  fetchText,
  IN_PERSON_URL,
  latestDateNamed,
  NEWS_URL,
  slugOf,
} from './newsroom.mts';

// How many articles are fetched at once when dating them.
const CONCURRENCY = 8;

/** The furthest-future date an article's prose names, or `undefined` if it names none. */
async function runsUntil(slug: string) {
  const html = await articleHtml(slug);

  return html === undefined ? undefined : latestDateNamed(articleText(html, `${NEWS_URL}/${slug}`));
}

const print = (line = '') => console.log(line);

if (!existsSync(LOCAL_EVENTS)) {
  fail(`${LOCAL_EVENTS}: not found — run this from the root of the pogo-utils checkout`);
}

const today = new Date().toISOString().slice(0, 10);
const local: FeedEvent[] = JSON.parse(readFileSync(LOCAL_EVENTS, 'utf8'));
const feed: FeedEvent[] = JSON.parse(await fetchText(UPSTREAM_URL));
const news = await walkNews(fetchText);
const inPerson = parseInPerson(await fetchText(IN_PERSON_URL));

// An article is accounted for when its slug is one a source already names. Local entries are keyed both ways because an
// `eventID` here is hand-written and need not equal the slug of the link it carries.
const known = new Set([
  ...feed.map((entry) => entry.eventID),
  ...local.map((entry) => slugOf(entry.link)),
  ...local.map((entry) => entry.eventID),
]);

const candidates: Candidate[] = [
  ...feed.map(({ eventID, name }) => ({ source: 'feed' as const, eventID, name })),
  ...local.map(({ eventID, name }) => ({ source: 'local' as const, eventID, name })),
];

const linkedFrom = (article: Article) => local.filter((entry) => slugOf(entry.link) === article.slug);
const unmatched = news.filter((article) => !known.has(article.slug));
const ours = news.filter((article) => linkedFrom(article).length > 0);
const toDate = [...unmatched, ...ours];
const dates = await mapPooled(toDate, CONCURRENCY, (article) => runsUntil(article.slug));
const until = new Map(toDate.map((article, i) => [article.slug, dates[i]]));
const runsTo = (article: Article) => until.get(article.slug);

const undated = unmatched.filter((article) => runsTo(article) === undefined);
const dated = unmatched.filter((article) => runsTo(article) !== undefined);
const live = dated.filter((article) => (runsTo(article) as string) >= today);
const ended = dated.length - live.length;

// An undated article naming an event a source already holds is one the date filter cannot see: see `SKILL.md`.
const updates = undated
  .map((article) => ({ article, found: candidatesFor(article.headline, candidates) }))
  .filter(({ found }) => found.length > 0);

const revisits = ours.flatMap((article) => {
  const entries = linkedFrom(article);
  const revisit = revisitOf(entries, runsTo(article), today);

  return revisit ? [{ article, entries, ...revisit }] : [];
});

print(
  `${news.length} articles archived at ${NEWS_URL} (${news.at(-1)?.published} to ${news[0]?.published}), ` +
    `${inPerson.length} on the in-person index; ${feed.length} feed events, ${local.length} in ${LOCAL_EVENTS}`,
);
print(
  `${news.length - unmatched.length} accounted for by slug. Of the ${unmatched.length} left, ${ended} name only past ` +
    `dates and ${undated.length} name none at all, leaving ${live.length} to decide.\n`,
);

print(`## Announced, unaccounted for, and not yet over (${live.length}) — decide each one\n`);

for (const article of live.toSorted((a, b) => byCodeUnit(runsTo(b) ?? '', runsTo(a) ?? ''))) {
  print(
    `  ${article.slug}  (published ${article.published}, prose runs to ${runsTo(article)})\n    ${article.headline}`,
  );

  for (const { score, source, eventID, name } of candidatesFor(article.headline, candidates)) {
    print(`    ?  ${score.toFixed(2)} ${source}: ${eventID} | ${name}`);
  }

  print();
}

print(`## Undated, but naming something we hold (${updates.length}) — has it been changed?\n`);

for (const { article, found } of updates.toSorted((a, b) => byCodeUnit(b.article.published, a.article.published))) {
  print(`  ${article.slug}  (published ${article.published}, names no date)\n    ${article.headline}`);

  for (const { score, source, eventID, name } of found) {
    print(`    !  ${score.toFixed(2)} ${source}: ${eventID} | ${name}`);
  }

  print();
}

if (updates.length === 0) {
  print('  Nothing — no undated article names an event a source carries.\n');
}

const listings = inPerson.filter((listing) => listing.end >= today && !known.has(listing.slug));

print(`## In-person index, not yet over, unaccounted for (${listings.length})\n`);

for (const { slug, name, start, end } of listings.toSorted((a, b) => byCodeUnit(a.start, b.start))) {
  print(`  ${slug}  (${start} to ${end})\n    ${name}\n`);
}

if (listings.length === 0) {
  print(
    '  Nothing — every current listing is already named by a source. This section being empty is the\n' +
      '  expected state, not a failure.\n',
  );
}

print(`## Held locally, not yet over (${revisits.length}) — does the article announce more than we hold?\n`);

for (const { article, entries, heldTo, past } of revisits.toSorted(
  (a, b) => Number(b.past) - Number(a.past) || byCodeUnit(a.article.slug, b.article.slug),
)) {
  print(
    `  ${article.slug}  (prose runs to ${runsTo(article) ?? 'no date'}, ours to ${heldTo || 'no date'})` +
      `${past ? '  ! runs past ours' : ''}\n    ${article.headline}`,
  );

  for (const { eventID, start, end } of entries) {
    print(`    =  ${eventID} (${start?.slice(0, 10) ?? 'no date'} to ${end?.slice(0, 10) ?? 'no date'})`);
  }

  print();
}

if (revisits.length === 0) {
  print('  Nothing — no article a local entry links to is still running.\n');
}

print(
  `Filtered out: ${ended} unmatched articles whose prose names only past dates, and ` +
    `${undated.length - updates.length} naming neither a date nor an event we hold. An event announcement ` +
    `always gives its dates, so the second group is features and mechanics — but a date this script failed to ` +
    `parse would also land there, so look in it before concluding a suspected event is absent.`,
);
