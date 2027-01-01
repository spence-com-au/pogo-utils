/**
 * A link opened in another browser: the searches it carries for the filters it names, and what becomes of each where
 * the reader has no filter of that name, the same one or another. Each link is written with the sender's filters and
 * read with the reader's, neither of which is in storage.
 */

import { expect, test } from 'vitest';

import { keys, shape, treeOf } from '../testing/search.js';
import { arrived, differing, linkOf, withRenames } from './carried.js';
import { renames, viewIn, views, type OwnFilter } from './filters.js';
import { emptyState, isPartial, toFragment, type State } from './link.js';
import { lookup } from './references.js';
import { group, laidOut, NESTING, type Node } from './tree.js';

const holding = (tree: Node) => ({ ...emptyState(), tree });

const own = (label: string, search: string | Node): OwnFilter => ({
  label,
  fragment: toFragment(holding(laidOut(typeof search === 'string' ? treeOf(search) : search))),
});

/** The link to `search`, as a browser with the filters `from` writes it. */
const linkTo = (search: string, ...from: OwnFilter[]) => linkOf(holding(laidOut(treeOf(search))), from);

/** What a browser with the filters `mine` makes of a link: the pills, the filters it says differ and its address. */
function opened(sent: string, ...mine: OwnFilter[]) {
  const state = arrived(sent, mine);

  return { pills: shape(state.tree), others: differing(state, mine).names, link: linkOf(state, mine) };
}

/** `count` groups one inside another, each with a pill beside it. */
const nested = (count: number) =>
  Array.from({ length: count - 1 }, (_, level) => (level % 2 === 0 ? 'any' : 'all')).reduce<Node>(
    (within, junction) => group(junction, [treeOf('lucky'), within]),
    group('all', [treeOf('shiny'), treeOf('4*')]),
  );

const inner = own('Inner', nested(NESTING - 1));

const transfer = own('Transfer', '0*,1* & !shiny');
const later = own('Transfer', '0*,1*,2*');
const link = linkTo('filter(Transfer) & !traded', transfer);

test('a link carries the search of each of the reader’s own filters it names, once', () => {
  expect(link).toBe('q=A2_Xfilter.Transfer_T!traded&f=transfer.A2_O2_Tstar0_Tstar1_T!shiny');

  // After the grouping and the order, so that a link cut short still opens as one without them does.
  const state: State = {
    ...holding(treeOf('filter(a), (!filter("A") & lucky), filter(b)')),
    said: { group: ['species'] },
    chosen: { group: [], sort: keys('cp') },
  };
  const lists = [own('A', 'shiny'), own('B', '4*'), own('C', 'lucky')];

  expect(linkOf(state, lists)).toMatch(/&g=species&vo=cp&f=a\.A1_Tshiny&f=b\.A1_Tstar4$/);
});

test('a link opens laid out as it was sent, whatever the filters it names say in that browser', () => {
  const grouped = (label: string, field: string): OwnFilter => ({ label, fragment: `q=A1_Tshiny&g=${field}` });
  const mine = grouped('Mine', 'form');
  const sent = linkOf({ ...holding(treeOf('filter(Mine)')), chosen: { group: ['max'], sort: keys('cp') } }, [mine]);

  /** What the search says of the view in a browser with `theirs`, and the view it is laid out in there. */
  const seen = (fragment: string, ...theirs: OwnFilter[]) => {
    const state = arrived(fragment, theirs);

    return [state.said, viewIn(state, views(theirs))];
  };

  const asSent = { group: ['form'], sort: keys('cp') };

  // The filter says it where the reader has the same one, and otherwise the search's own tail does.
  expect(sent).toBe('q=A1_Xfilter.Mine&g=form&vg=max&vo=cp&f=mine.A1_Tshiny');
  expect(seen(sent, mine)).toEqual([{}, asSent]);
  expect(seen(sent)).toEqual([{ group: ['form'] }, asSent]);
  expect(seen(sent, grouped('Mine', 'species'))).toEqual([{ group: ['form'] }, asSent]);

  // The sender's Mine had no grouping, and the one here is not to add one.
  const plain = linkTo('filter(Mine)', own('Mine', 'shiny'));

  expect(seen(plain, mine)).toEqual([{ group: [] }, { group: [], sort: keys('recent') }]);
  expect(seen(plain)).toEqual([{}, { group: [], sort: keys('recent') }]);

  // A reload leaves the link as it is.
  for (const fragment of [sent, linkTo('filter(All Pokémon)')]) {
    expect(linkOf(arrived(fragment, [mine]), [mine])).toBe(fragment);
  }
});

test('a filter that names another is carried with that one’s search in it, and a built-in stays a name', () => {
  const junk = own('Junk', '0*,1*');
  const outer = own('Transfer', 'filter(Junk) & !filter(Nundo)');
  const sent = linkTo('filter(Transfer)', junk, outer);

  expect(sent).toBe('q=A1_Xfilter.Transfer&f=transfer.A2_O2_Tstar0_Tstar1_X!filter.Nundo');
  expect(opened(sent).pills).toEqual({ all: [{ any: ['0*', '1*'] }, '!filter(Nundo)'] });

  // The same filter, whichever way the reader has it.
  expect(opened(sent, junk, outer).others).toEqual([]);
  expect(opened(sent, own('Transfer', '(0*,1*) & !filter(Nundo)')).others).toEqual([]);
  expect(opened(sent, own('Junk', '0*'), outer).others).toEqual(['Transfer']);

  // Every browser has the built-ins.
  expect(linkTo('filter(Nundo)', junk)).toBe('q=A1_Xfilter.Nundo');
});

test('a filter the reader does not have opens up into its search, ruled out where it was', () => {
  expect(opened(link)).toEqual({
    pills: { all: [{ any: ['0*', '1*'] }, '!shiny', '!traded'] },
    others: [],
    link: 'q=A3_O2_Tstar0_Tstar1_T!shiny_T!traded',
  });
  expect(opened(linkTo('!filter(Transfer)', transfer)).pills).toEqual(shape(laidOut(treeOf('(!0* & !1*), shiny'))));

  // One that only lays the finds out asks nothing.
  expect(opened(linkTo('filter(By CP) & shiny', { label: 'By CP', fragment: 'o=cp' })).pills).toEqual({
    all: ['shiny'],
  });

  // One of the sender's own can go by a built-in's name, which here would find the built-in.
  expect(opened(linkTo('filter(Nundo)', own('Nundo', 'shiny'))).pills).toEqual({ all: ['shiny'] });
});

test('a filter the reader has the same of stays a name, with nothing to say', () => {
  expect(opened(link, transfer)).toEqual({ pills: { all: ['filter(Transfer)', '!traded'] }, others: [], link });

  // Saved again since, with the page open: theirs to change, whoever sent the link.
  const state = arrived(link, [transfer]);

  expect(differing(state, [later]).names).toEqual([]);
  expect(linkOf(state, [later])).toBe(linkTo('filter(Transfer) & !traded', later));
});

test('a filter the reader has another of is theirs, and the link keeps the other until the search changes', () => {
  expect(opened(link, later)).toEqual({ pills: { all: ['filter(Transfer)', '!traded'] }, others: ['Transfer'], link });

  const state = arrived(link, [later]);

  // Grouped, it is the same search.
  expect(differing({ ...state, said: { group: ['species'] } }, [later]).names).toEqual(['Transfer']);

  // Saved again as what the link has.
  expect(differing(state, [transfer]).names).toEqual([]);

  // Removed, for a reload to open up.
  expect(differing(state, []).names).toEqual([]);
  expect(linkOf(state, [])).toBe(link);

  // Changed, it is a search of the reader's own, which their link has their filters for.
  const changed = { ...state, tree: laidOut(treeOf('filter(Transfer) & !lucky')) };

  expect(differing(changed, [later]).names).toEqual([]);
  expect(linkOf(changed, [later])).toBe(linkTo('filter(Transfer) & !lucky', later));
});

test('a filter renamed is so in the search too, and what the link has under its old name is still offered', () => {
  const state = arrived(link, [later]);
  const mine = [own('Junk', '0*,1*,2*')];
  const renamed = withRenames(state, renames([later], 'Transfer', 'Junk'));

  expect(shape(renamed.tree)).toEqual({ all: ['filter(Junk)', '!traded'] });
  expect(differing(renamed, mine)).toEqual({
    names: ['Junk'],
    searches: new Map([['junk', laidOut(treeOf('0*,1* & !shiny'))]]),
  });
  expect(opened(linkOf(renamed, mine), ...mine).others).toEqual(['Junk']);

  // A search that does not name it is not changed at all.
  expect(withRenames(state, renames([own('Junk', 'shiny'), later], 'Junk', 'Keep'))).toBe(state);
});

test('a built-in in a link is told apart from a filter of the reader’s own by that name, which is used', () => {
  const sent = linkTo('filter(Nundo) & !traded');
  const mine = own('nundo', 'shiny');
  const pills = { all: ['filter(Nundo)', '!traded'] };
  const builtIn = shape(laidOut(lookup([]).get('nundo') ?? group('all', [])));

  // The address stays the link's, for a reload to say so again.
  expect(opened(sent, mine)).toEqual({ pills, others: ['Nundo'], link: sent });
  expect(opened(sent)).toEqual({ pills, others: [], link: sent });
  expect(opened(sent, own('Nundo 🔥', 'shiny')).others).toEqual([]);

  const state = arrived(sent, [mine]);

  expect(shape(differing(state, [mine]).searches.get('nundo') as Node)).toEqual(builtIn);

  // The reader's own link has their search, and so does this one once they change what it asks.
  const theirs = linkTo('filter(Nundo) & !traded', mine);

  expect(opened(theirs, mine)).toEqual({ pills, others: [], link: theirs });
  expect(linkOf({ ...state, tree: laidOut(treeOf('filter(Nundo)')) }, [mine])).toBe(linkTo('filter(Nundo)', mine));

  // Theirs can be the same search, which needs none in a link.
  const alike = { label: 'Nundo', fragment: toFragment(holding(lookup([]).get('nundo') as Node)) };

  expect(opened(sent, alike)).toEqual({ pills, others: [], link: sent });

  // Saved with the page open, it is what they want of the name from then on.
  expect(differing(arrived(sent, []), [mine]).names).toEqual([]);

  // In a filter the link carries, the name is opened up, whether they have that filter or not.
  const outer = own('Transfer', 'filter(Nundo)');
  const around = linkTo('filter(Transfer)', outer);

  expect(opened(around, mine).pills).toEqual(builtIn);
  expect(opened(around, mine, outer).others).toEqual(['Transfer']);
  expect(opened(around, outer).others).toEqual([]);

  // Not where the link can have had a search for the name: cut short, or their own with one nested too deep for a link.
  const deep = own('Nundo', '(filter(Inner), shiny) & lucky');

  expect(opened(`${sent}&f=nundo.A2_Tshiny`, mine).others).toEqual([]);
  expect(opened(linkTo('filter(Nundo)', inner, deep), inner, deep).others).toEqual([]);
});

test('each of two filters in one link is looked for by its own name, and said once however it is written', () => {
  const raids = own('Raids', '4*');
  const both = linkTo('filter(Transfer), filter(raids) & !filter("Raids")', transfer, raids);

  expect(opened(both, transfer, raids).others).toEqual([]);
  expect(opened(both, later, raids).others).toEqual(['Transfer']);
  expect(opened(both, later, own('Raids', 'shiny')).others).toEqual(['Transfer', 'raids']);
  expect(opened(both, later)).toEqual({
    pills: { all: [{ any: ['filter(Transfer)', '4*'] }, '!4*'] },
    others: ['Transfer'],
    link: `q=A2_O2_Xfilter.Transfer_Tstar4_T!star4&f=${link.split('&f=')[1]}`,
  });
});

test('a name comes through a link whatever is in it', () => {
  for (const name of ['Great PvP 100%', 'a.b_c', '...', 'Nidoran♀', '🔥', 'é+ü=#/?', "Ash's"]) {
    const sent = linkTo(`filter(${name})`, own(name, 'shiny'));

    expect({ name, ...opened(sent) }).toEqual({ name, pills: { all: ['shiny'] }, others: [], link: 'q=A1_Tshiny' });
    expect({ name, ...opened(sent, own(name, 'lucky')) }).toMatchObject({ others: [name], link: sent });
  }
});

test('a link without the searches opens as it did, by the names the reader has', () => {
  const older = 'q=A2_Xfilter.Transfer_T!traded';

  expect(opened(older)).toEqual({ pills: { all: ['filter(Transfer)', '!traded'] }, others: [], link: older });
  expect(opened(older, later)).toMatchObject({ pills: { all: ['filter(Transfer)', '!traded'] }, others: [] });
  expect(isPartial(older)).toBe(false);
});

test('a filter’s search that cannot be read whole is left out, and the link is said to be read in part', () => {
  const names = { all: ['filter(Transfer)', '!traded'] };
  const [older] = link.split('&f=');

  for (const f of [
    '',
    'transfer',
    'transfer.',
    '.A1_Tshiny',
    'transfer.A2_Tshiny',
    'transfer.A1_Tsparkly',
    '%E0%A4%A',
  ]) {
    expect({ f, partial: isPartial(`${older}&f=${f}`), ...opened(`${older}&f=${f}`) }).toMatchObject({
      partial: true,
      pills: names,
    });
    expect({ f, ...opened(`${older}&f=${f}`, later) }).toMatchObject({ pills: names, others: [] });
  }

  // The one beside it is read all the same, and one the search does not name goes unused.
  expect(opened(`${link}&f=raids.A2_Tshiny`).pills).toEqual(opened(link).pills);
  expect(opened(`${older}&f=raids.A1_Tshiny`)).toMatchObject({ pills: names, link: older });
  expect(isPartial(link)).toBe(false);
});

test('a search in a link is not put in another, which a hand-made link could have double with every one', () => {
  const chain = Array.from({ length: 60 }, (_, at) => `f=n${at}.A2_Xfilter.n${at + 1}_X!filter.n${at + 1}`);

  expect(opened(`q=A1_Xfilter.n0&${chain.join('&')}`)).toEqual({
    pills: { all: ['filter(n1)', '!filter(n1)'] },
    others: [],
    link: 'q=A2_Xfilter.n1_X!filter.n1',
  });
});

test('a filter nested too deep for a link is left as a name', () => {
  const deepest = own('Deepest', 'filter(Inner), shiny');
  const past = own('Past', 'filter(Deepest) & lucky, 4*');

  expect(linkTo('filter(Inner)', inner)).toContain('&f=inner.');
  expect(linkTo('filter(Past)', inner, deepest, past)).toBe('q=A1_Xfilter.Past');

  // Readable by itself, and not once it is inside the groups of the search.
  const sent = linkTo('((filter(Inner), shiny) & lucky), 4*', inner);

  expect(sent).toContain('&f=inner.');
  expect(isPartial(sent)).toBe(false);
  expect(opened(sent).pills).toEqual({
    all: [{ any: [{ all: [{ any: ['filter(Inner)', 'shiny'] }, 'lucky'] }, '4*'] }],
  });
});

test('a search in a link that would nest too deep goes unused by itself, and those beside it are used', () => {
  const lists = [inner, own('A', 'shiny & lucky'), own('B', '4*')];
  const sent = linkTo('((filter(Inner), shiny) & lucky), 4* & filter(A) & !filter(B)', ...lists);
  const names = { any: [{ all: [{ any: ['filter(Inner)', 'shiny'] }, 'lucky'] }, '4*'] };
  const offered = { pills: { all: [names, 'shiny', 'lucky', '!filter(B)'] }, others: ['B'] };

  // Whether the reader has another filter of the deep one's name or none.
  expect(opened(sent, own('B', 'traded'))).toMatchObject(offered);
  expect(opened(sent, own('B', 'traded'), own('Inner', 'traded'))).toMatchObject(offered);

  // The address keeps what is offered, for a reload.
  expect(opened(sent, own('B', 'traded')).link).toMatch(/&f=b\.A1_Tstar4$/);
});
