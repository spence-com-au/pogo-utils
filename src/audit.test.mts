/**
 * The pure parts of the `find-missing-events` audit: page parsing, the walk's stop condition and the ordering and floor
 * of the candidates it offers. As in `newsroom.test.mts`, no test touches the network: the walk is given a fake
 * archive.
 */

import {
  accountFor,
  type Article,
  type Candidate,
  candidatesFor,
  mapPooled,
  PAGE_SIZE,
  parseInPerson,
  parseNewsPage,
  partitionByDate,
  revisitOf,
  updatesAmong,
  walkNews,
} from '../.claude/skills/find-missing-events/scripts/audit.mts';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const ld = (blob: object) => `<script type="application/ld+json">${JSON.stringify(blob)}</script>`;

const stamp = (date: string) => `<pg-date-format timestamp="${Date.parse(date)}"></pg-date-format>`;

const newsPage = (articles: [slug: string, headline: string, date: string][]) =>
  ld({
    '@type': 'ItemList',
    'itemListElement': articles.map(([slug, name], i) => ({
      url: `https://pokemongo.com/en/news/${slug}`,
      name,
      position: i + 1,
    })),
  }) + articles.map(([, , date]) => stamp(date)).join('');

// `fail` stops the process; a thrown error stands in for that so the shape checks can be asserted.
beforeEach(() => {
  vi.spyOn(process, 'exit').mockImplementation((() => {
    throw new Error('exit');
  }) as never);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('parseNewsPage', () => {
  test('joins each article to the date written at the same index', () => {
    const html = newsPage([
      ['harvest-festival', 'Harvest Festival', '2026-10-01T10:00:00Z'],
      ['wild-area', 'Wild Area', '2026-09-15T10:00:00Z'],
    ]);

    expect(parseNewsPage(html, 'url')).toEqual([
      { slug: 'harvest-festival', headline: 'Harvest Festival', published: '2026-10-01' },
      { slug: 'wild-area', headline: 'Wild Area', published: '2026-09-15' },
    ]);
  });

  test('pairs each date with the article written at its index, then returns them in position order', () => {
    const html =
      ld({
        '@type': 'ItemList',
        'itemListElement': [
          { url: 'https://pokemongo.com/en/news/second', name: 'Second', position: 2 },
          { url: 'https://pokemongo.com/en/news/first', name: 'First', position: 1 },
        ],
      }) +
      stamp('2026-10-01T00:00:00Z') +
      stamp('2026-09-01T00:00:00Z');

    expect(parseNewsPage(html, 'url').map(({ slug, published }) => [slug, published])).toEqual([
      ['first', '2026-09-01'],
      ['second', '2026-10-01'],
    ]);
  });

  test('a date count that differs from the article count fails rather than mispairing', () => {
    const html = newsPage([['a', 'A', '2026-10-01T00:00:00Z']]) + stamp('2026-10-02T00:00:00Z');

    expect(() => parseNewsPage(html, 'url')).toThrow('exit');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('1 listed articles but 2 dates'));
  });

  test.each([
    ['no list', ''],
    ['two lists', ld({ '@type': 'ItemList' }).repeat(2)],
  ])('%s fails', (_, html) => {
    expect(() => parseNewsPage(html, 'url')).toThrow('exit');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('expected one schema.org ItemList'));
  });

  test('a list without its items fails rather than throwing a TypeError', () => {
    expect(() => parseNewsPage(ld({ '@type': 'ItemList' }), 'url')).toThrow('exit');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('no itemListElement array'));
  });
});

describe('walkNews', () => {
  const article = (n: number): [string, string, string] => [`article-${n}`, `Article ${n}`, '2026-10-01T00:00:00Z'];

  // An archive of `total` articles served `PAGE_SIZE` a page, its last page reaching back `overlap` into the one
  // before.
  const archive = (total: number, overlap = 0) => {
    const urls: string[] = [];

    const fetchPage = async (url: string) => {
      urls.push(url);

      const offset = Number(new URL(url).searchParams.get('nr'));
      const from = Math.max(0, offset - (offset + PAGE_SIZE > total ? overlap : 0));

      return newsPage(
        Array.from({ length: Math.max(0, Math.min(PAGE_SIZE, total - from)) }, (_, i) => article(from + i)),
      );
    };

    return { urls, fetchPage };
  };

  test('reads every page by `nr` offset and stops on the first that adds nothing', async () => {
    const { urls, fetchPage } = archive(PAGE_SIZE * 2 + 5);

    expect(await walkNews(fetchPage)).toHaveLength(PAGE_SIZE * 2 + 5);
    expect(urls.map((url) => new URL(url).searchParams.get('nr'))).toEqual(
      [0, 1, 2, 3].map((page) => String(page * PAGE_SIZE)),
    );
  });

  test('a final page overlapping the one before it adds only what is new', async () => {
    const articles = await walkNews(archive(PAGE_SIZE + 10, 19).fetchPage);

    expect(articles).toHaveLength(PAGE_SIZE + 10);
    expect(new Set(articles.map(({ slug }) => slug)).size).toBe(PAGE_SIZE + 10);
  });

  test('an empty first page fails rather than reading as an archive with nothing in it', async () => {
    await expect(walkNews(async () => newsPage([]))).rejects.toThrow('exit');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('no articles listed on the first page'));
  });

  test('a page that ignores the offset ends the walk after one repeat', async () => {
    // `?no=` answers with the newest thirty however large the offset: the second fetch adds nothing.
    const articles = Array.from({ length: PAGE_SIZE }, (_, i) => article(i));
    let calls = 0;

    const walked = await walkNews(async () => {
      calls++;

      return newsPage(articles);
    });

    expect(walked).toHaveLength(PAGE_SIZE);
    expect(calls).toBe(2);
  });

  test('an archive that never runs dry fails at the page limit', async () => {
    let n = 0;

    await expect(walkNews(async () => newsPage([article(n++)]))).rejects.toThrow('exit');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('still finding new articles'));
  });
});

describe('parseInPerson', () => {
  const event = (extra: object) => ({
    '@type': 'Event',
    'url': 'https://pokemongo.com/en/featured-in-person-events/citysafari/brisbane',
    'name': 'City Safari: Brisbane',
    'startDate': '2026-10-03',
    ...extra,
  });

  test('keys a listing by its slug and takes the end from the start when it names none', () => {
    expect(parseInPerson(ld(event({})))).toEqual([
      { slug: 'brisbane', name: 'City Safari: Brisbane', start: '2026-10-03', end: '2026-10-03' },
    ]);
    expect(parseInPerson(ld(event({ endDate: '2026-10-04' })))[0]?.end).toBe('2026-10-04');
  });

  test('reads only the Event blobs among the page data', () => {
    expect(parseInPerson(ld({ '@type': 'WebSite' }) + ld(event({})))).toHaveLength(1);
  });

  test('a page with no Event fails', () => {
    expect(() => parseInPerson(ld({ '@type': 'WebSite' }))).toThrow('exit');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('no schema.org Event found'));
  });

  test('a date-time rather than a date fails', () => {
    expect(() => parseInPerson(ld(event({ startDate: '2026-10-03T09:00:00+10:00' })))).toThrow('exit');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('is not a date'));
  });
});

describe('candidatesFor', () => {
  const events: Candidate[] = [
    { source: 'feed', eventID: 'harvest', name: 'Harvest Festival' },
    { source: 'local', eventID: 'harvest', name: 'Harvest Festival' },
    { source: 'feed', eventID: 'wild-area', name: 'Wild Area' },
    { source: 'feed', eventID: 'unrelated', name: 'Community Day' },
  ];

  test('offers the best matches first, a tie broken the same way each run, and nothing under the floor', () => {
    expect(
      candidatesFor('Rescue Shadow Zekrom during Harvest Festival', events).map(({ source, eventID, score }) => [
        source,
        eventID,
        score,
      ]),
    ).toEqual([
      ['local', 'harvest', 1],
      ['feed', 'harvest', 1],
    ]);
  });

  test('keeps a score at the floor and drops one just under it', () => {
    const scored: Candidate[] = [
      { source: 'feed', eventID: 'four-ninths', name: 'Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota' },
      { source: 'feed', eventID: 'half', name: 'Alpha Beta Gamma Delta Epsilon Zeta Eta Theta' },
      { source: 'feed', eventID: 'four-fifths', name: 'Alpha Beta Gamma Delta Epsilon' },
    ];

    expect(candidatesFor('Alpha Beta Gamma Delta', scored).map(({ eventID, score }) => [eventID, score])).toEqual([
      ['four-fifths', 4 / 5],
      ['half', 0.5],
    ]);
  });

  test('keeps the singular event a plural headline names, the pair the floor is set to admit', () => {
    const marseille: Candidate = { source: 'feed', eventID: 'marseille', name: 'City Safari: Marseille' };

    expect(candidatesFor('City Safaris in Europe', [marseille]).map(({ eventID, score }) => [eventID, score])).toEqual([
      ['marseille', 2 / 3],
    ]);
  });

  test('offers nothing for a headline close to no event', () => {
    expect(candidatesFor('A feature note about nothing', events)).toEqual([]);
  });

  test('offers at most three', () => {
    const many = Array.from({ length: 5 }, (_, i) => ({
      source: 'feed' as const,
      eventID: `harvest-${i}`,
      name: 'Harvest Festival',
    }));

    expect(candidatesFor('Harvest Festival', many).map(({ eventID }) => eventID)).toEqual([
      'harvest-4',
      'harvest-3',
      'harvest-2',
    ]);
  });
});

describe('mapPooled', () => {
  test('returns results in the items order whatever order they finish in', async () => {
    const results = await mapPooled([30, 1, 10], 3, async (ms) => {
      await new Promise((resolve) => setTimeout(resolve, ms));

      return ms;
    });

    expect(results).toEqual([30, 1, 10]);
  });

  test('never runs more than `limit` at once', async () => {
    let running = 0;
    let peak = 0;

    await mapPooled(Array.from({ length: 10 }), 3, async () => {
      peak = Math.max(peak, ++running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running--;
    });

    expect(peak).toBe(3);
  });

  test('an empty list gives an empty result', async () => {
    expect(await mapPooled([], 8, async (item) => item)).toEqual([]);
  });
});

describe('revisitOf', () => {
  const today = '2026-12-09';

  test('prose running past what is held is flagged', () => {
    expect(revisitOf([{ end: '2026-12-20T00:00:00' }], '2027-03-28', today)).toEqual({
      heldTo: '2026-12-20',
      past: true,
    });
  });

  test('the last of several entries is what is held to', () => {
    expect(revisitOf([{ end: '2026-12-10' }, { end: '2027-01-05' }], '2027-01-05', today)).toEqual({
      heldTo: '2027-01-05',
      past: false,
    });
  });

  test('an article whose entries are over but whose prose is not is still worth a look', () => {
    expect(revisitOf([{ end: '2026-11-01' }], '2027-03-28', today)).toEqual({ heldTo: '2026-11-01', past: true });
  });

  test('an article with nothing left running is dropped', () => {
    expect(revisitOf([{ end: '2026-11-01' }], '2026-11-01', today)).toBeUndefined();
    expect(revisitOf([{ end: '2026-11-01' }], undefined, today)).toBeUndefined();
  });

  test('an entry with no end holds to nothing, and a prose date still ahead is flagged', () => {
    expect(revisitOf([{ end: null }], '2027-03-28', today)).toEqual({ heldTo: '', past: true });
  });

  test('an entry with no end is still running once every date in its prose is past, or where it names none', () => {
    expect(revisitOf([{ end: null }], '2026-11-01', today)).toEqual({ heldTo: '', past: false });
    expect(revisitOf([{ end: null }], undefined, today)).toEqual({ heldTo: '', past: false });
    expect(revisitOf([{ end: '2026-11-01' }, { end: null }], '2026-11-02', today)).toEqual({
      heldTo: '2026-11-01',
      past: false,
    });
  });
});

describe('accountFor', () => {
  const article = (slug: string): Article => ({ slug, headline: slug, published: '2026-01-01' });
  const news = ['in-feed', 'linked', 'by-id', 'unknown'].map(article);

  const result = accountFor(
    news,
    [{ eventID: 'in-feed' }],
    [
      { eventID: 'hand-written', link: 'https://pokemongo.com/en/news/linked' },
      { eventID: 'by-id', link: 'https://example.com/elsewhere' },
    ],
  );

  test('accounts for a slug named by the feed, a local link or a local ID', () => {
    expect(result.unmatched.map((a) => a.slug)).toEqual(['unknown']);
    expect([...result.known].toSorted()).toEqual(['by-id', 'elsewhere', 'hand-written', 'in-feed', 'linked']);
  });

  test('lists each article a local entry links to, with those entries, whether or not another source names it', () => {
    expect(result.ours.map(({ article: a, entries }) => [a.slug, entries.map((e) => e.eventID)])).toEqual([
      ['linked', ['hand-written']],
    ]);
  });
});

describe('partitionByDate', () => {
  const article = (slug: string): Article => ({ slug, headline: slug, published: '2026-01-01' });
  const unmatched = ['future', 'today', 'past', 'none', 'begun', 'begun-undated'].map(article);
  const dates: Record<string, string> = {
    future: '2026-12-11',
    today: '2026-12-10',
    past: '2026-12-09',
    begun: '2026-02-28',
  };

  const result = partitionByDate(
    unmatched,
    ({ slug }) => ({ to: dates[slug], endless: slug.startsWith('begun') }),
    '2026-12-10',
  );

  test('keeps an article naming today or later or saying it has no end, and counts one naming only past dates', () => {
    expect(result.live.map((a) => a.slug)).toEqual(['future', 'today', 'begun', 'begun-undated']);
    expect(result.ended).toBe(1);
  });

  test('sets aside an article naming no date', () => {
    expect(result.undated.map((a) => a.slug)).toEqual(['none']);
  });
});

describe('updatesAmong', () => {
  const candidates: Candidate[] = [{ source: 'local', eventID: 'boston', name: 'City Safari Boston' }];
  const article = (headline: string): Article => ({ slug: headline, headline, published: '2026-01-01' });

  test('finds an undated article whose headline names an event we hold, and drops one that names nothing', () => {
    const found = updatesAmong([article('City Safari Boston update'), article('New feature notes')], candidates);

    expect(found.map(({ article: a }) => a.slug)).toEqual(['City Safari Boston update']);
    expect(found[0]?.found[0]?.eventID).toBe('boston');
  });
});
