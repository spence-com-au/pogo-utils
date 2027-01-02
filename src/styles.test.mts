/**
 * The stylesheets against the markup and modules they are written for. A page is a component, so what a rule selects is
 * written in a `.tsx` rather than in the markup `html-validate` reads, and a rule that matches nothing is an error to
 * nobody: the build succeeds, the page renders, and the only sign is that something looks wrong.
 *
 * The first check is the ids the stylesheets select on, against the ids the markup actually renders. It has happened
 * once. Porting the search builder replaced `<code id="query">` with a ref and took `.output code#query` with it, which
 * carried the `user-select: all` the Copy button's clipboard fallback depends on.
 *
 * Ids only, deliberately, there: every one a stylesheet selects is a literal in some component, where classes are built
 * from data in a dozen places and asking the same question of them would answer with noise. The checks after it each
 * name what they hold.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

import postcss, { Container, Rule, type AtRule, type Declaration, type Node } from 'postcss';
import { expect, test } from 'vitest';

import { PAGES } from './page-table.ts';
import { DEFAULT_BACKUP_PASSWORD } from './pgsharp/password.ts';
import { ART_SHOWN, COLOURS } from './search/picture.ts';
import { contrast } from './testing/contrast.mts';

const ROOT = join(import.meta.dirname, '..');
const STYLES = join(ROOT, 'src');

/** Every file under `src/`, recursively, whose name ends `ext`. */
const sources = (ext: string) =>
  readdirSync(STYLES, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(ext))
    .map((entry) => join(entry.parentPath, entry.name));

/** What a page's sheet declares outside every `@media` block, each value by its selector and property. */
function declaredIn(page: string) {
  const declared = new Map<string, string>();

  postcss.parse(readFileSync(join(STYLES, `${page}.css`), 'utf8')).walkDecls(({ parent, prop, value }) => {
    if (parent instanceof Rule && parent.parent?.type !== 'atrule') {
      parent.selectors.forEach((selector) => declared.set(`${selector} ${prop}`, value));
    }
  });

  return declared;
}

/** What a page's sheet declares in the media queries asked for, each value by its selector and property. */
function queriedIn(page: string, asked: (params: string) => boolean) {
  const queried = new Map<string, string>();

  postcss.parse(readFileSync(join(STYLES, `${page}.css`), 'utf8')).walkAtRules('media', (media) => {
    if (asked(media.params)) {
      // The rules are inside the query, or the query is inside the rule.
      media.walkDecls(({ parent, prop, value }) => {
        const rule = (parent === media ? media.parent : parent) as Rule;

        rule.selectors.forEach((selector) => queried.set(`${selector} ${prop}`, value));
      });
    }
  });

  return queried;
}

/** What a page's sheet declares up to a width, by default a phone's at 200% page zoom. */
const narrowIn = (page: string, width = 280) => queriedIn(page, (params) => params === `(width <= ${width}px)`);

/** What a page's sheet declares for a contrast theme. */
const forcedIn = (page: string) => queriedIn(page, (params) => params.includes('forced-colors'));

/** The padding at each side of a box on a phone at 200% page zoom, which the last rule there to set it decides. */
function sidesIn(page: string, selector: string) {
  let sides = NaN;

  postcss.parse(readFileSync(join(STYLES, `${page}.css`), 'utf8')).walkDecls(/^padding(-inline)?$/, (declaration) => {
    const rule = declaration.parent as Rule;
    const media = rule.parent?.type === 'atrule' ? (rule.parent as AtRule).params : undefined;

    if (rule.selectors.includes(selector) && (media === undefined || media === '(width <= 280px)')) {
      const [first, inline = first] = declaration.value.split(' ');

      sides = parseInt(inline ?? '', 10);
    }
  });

  return sides;
}

/**
 * The ids a stylesheet selects on, read out of selector text rather than out of the file whole: `#fff` is a colour and
 * `#1a1d25` is another, and both live in declarations. Walking the parsed rules leaves the selectors, including a rule
 * nested right after a `{`: the first under a page's wrapper, or in an `@media` block.
 */
function selectedIds(css: string) {
  const ids = new Set<string>();

  postcss.parse(css).walkRules((rule) => {
    for (const [, id] of rule.selector.matchAll(/#([A-Za-z_][\w-]*)/g)) {
      if (id !== undefined) {
        ids.add(id);
      }
    }
  });

  return ids;
}

test('every id a stylesheet selects on is one the markup renders', () => {
  /**
   * Where an id can be written: a component, or the one document. A literal `id="…"` in either, since that is the form
   * every id these stylesheets name is written in — a computed one would need the check loosened, and none is.
   */
  const markup = [...sources('.tsx'), join(ROOT, 'index.html')].map((path) => readFileSync(path, 'utf8')).join('\n');
  const rendered = new Set([...markup.matchAll(/\bid="([^"{}]+)"/g)].map(([, id]) => id));

  const orphaned: string[] = [];

  for (const sheet of sources('.css')) {
    for (const id of selectedIds(readFileSync(sheet, 'utf8'))) {
      if (!rendered.has(id)) {
        orphaned.push(`${sheet.slice(ROOT.length + 1)} selects #${id}`);
      }
    }
  }

  // Named rather than counted, so a failure says which rule has stopped reaching anything and in which sheet.
  expect(orphaned).toEqual([]);
});

test('what the site says with JavaScript off is laid out as the privacy policy is', () => {
  const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
  const [, message = ''] = /<noscript>([\s\S]*)<\/noscript>/.exec(read('index.html')) ?? [];

  // No script has set `data-page`, so no page's sheet reaches it, and `body` has no margin of its own.
  expect(message.trim()).toMatch(/^<main class="privacy">[\s\S]*<\/main>$/);
  expect(read('privacy.html')).toContain('<main class="privacy">');
});

/**
 * Every class name a sheet paints, split by whether the rule narrowed it to one kind of element.
 *
 * `bare` is a rule whose last simple selector is that one class and nothing else, so it paints anything wearing the
 * class. `tagged` is one that put an element type in front of it — `button.ghost` — which is a rule saying *this* kind
 * of element wears the class and something else does too.
 *
 * A second class narrows just as well as a tag does, so `.card.active` is neither: it cannot reach a button, and a
 * sheet pairing it with `.viewtoggle button.active` is not ambiguous about anything.
 */
function paintedClasses(css: string) {
  const bare = new Set<string>();
  const tagged = new Set<string>();

  postcss.parse(css).walkRules((rule) => {
    for (const selector of rule.selectors) {
      // Arguments and attribute values hold spaces, combinators and classes of their own that are not the subject.
      const last =
        selector
          .replace(/\([^()]*\)|\[[^\]]*\]/g, '')
          .trim()
          .split(/[\s>+~]+/)
          .at(-1) ?? '';
      const found = /^([a-zA-Z][\w-]*)?((?:\.[\w-]+)+)/.exec(last);
      const name = found?.[2]?.split('.').at(-1);

      if (!found || name === undefined) {
        continue;
      }

      if (found[1]) {
        tagged.add(name);
      } else if ((found[2]?.match(/\./g) ?? []).length === 1) {
        bare.add(name);
      }
    }
  });

  return { bare, tagged };
}

test('no stylesheet gives one class name to two kinds of element', () => {
  /*
   * The other half of the problem the wrapper comment in `search.css` describes. That one is the page sheets in one
   * document meaning different things by `.chip`; this one is a single sheet doing it, which the wrapper cannot help
   * with and which is quieter — a bare rule and a tagged rule mostly set the same properties, so the tagged one wins
   * and nothing looks wrong until the bare rule holds a property the other does not.
   *
   * It has happened once. The pill that follows the pointer on the Search page was called `.ghost`, which that sheet
   * already gives to the Clear button beside the string. `.output button.ghost` outranked it on every colour the two
   * shared, so the only declaration that leaked was the one the bare rule held alone — and Clear went
   * `position: fixed` and climbed into the Copy button.
   */
  const shared: string[] = [];

  for (const sheet of sources('.css')) {
    const { bare, tagged } = paintedClasses(readFileSync(sheet, 'utf8'));

    for (const name of bare) {
      if (tagged.has(name)) {
        shared.push(`${sheet.slice(ROOT.length + 1)} paints .${name} both bare and behind an element`);
      }
    }
  }

  // Named rather than counted, so a failure says which word has been given two jobs and in which sheet.
  expect(shared.sort()).toEqual([]);
});

/**
 * Every class name a sheet's selectors mention, wherever in the selector it sits. Read through the parser for the
 * reason `hiddenHides` gives, so a nested rule is read by its own selector, and nothing in a comment or a declaration —
 * a `url(x.png)` — is taken for one.
 */
function selectedClasses(css: string) {
  const classes = new Set<string>();

  postcss.parse(css).walkRules((rule) => {
    for (const [, name] of rule.selector.matchAll(/\.([A-Za-z_][\w-]*)/g)) {
      if (name !== undefined) {
        classes.add(name);
      }
    }
  });

  return classes;
}

test('no other stylesheet selects a class the top bar is styled by', () => {
  /*
   * What the wrapper in `search.css` does not cover. It keeps each page's sheet off the other pages, but the bar is
   * inside the body on every page, so a page's rule for one of its own names paints the bar too wherever the bar uses
   * the same name.
   *
   * It has happened once. The Search page's section headings are `.label`, which was also the text beside each tab's
   * icon, so on that page alone every tab's label went 11px, bold and uppercase — and grey on the open tab, the
   * heading's colour set on the label itself outranking the accent it would have inherited from the tab.
   *
   * Any mention rather than only a rule that could reach the bar today: `.card .label` cannot, but whether a context
   * can is a question about the markup that reading the sheets does not answer. The names are the bar's to keep.
   */
  const bar = selectedClasses(readFileSync(join(STYLES, 'nav.css'), 'utf8'));
  const taken: string[] = [];

  for (const sheet of sources('.css').filter((file) => file !== join(STYLES, 'nav.css'))) {
    for (const name of selectedClasses(readFileSync(sheet, 'utf8'))) {
      if (bar.has(name)) {
        taken.push(`${sheet.slice(ROOT.length + 1)} selects .${name}, which the top bar is styled by`);
      }
    }
  }

  // Named rather than counted, so a failure says which name a page has taken from the bar and in which sheet.
  expect(taken.sort()).toEqual([]);

  // And that the bar's names were read at all, rather than a walk that found nothing to hold the others against.
  expect(bar.size).toBeGreaterThan(0);
});

/**
 * The elements the top bar renders: every lower-case tag in `nav.tsx` and the components it imports, followed through
 * relative imports that land on a `.tsx`. A tag written in a `.ts` helper, or built from a string, is not seen.
 */
function barElements() {
  const tags = new Set<string>();
  const queue = [join(STYLES, 'nav.tsx')];

  for (const file of queue) {
    const source = readFileSync(file, 'utf8');

    for (const [, tag] of source.matchAll(/<([a-z][a-z0-9]*)[\s/>]/g)) {
      if (tag !== undefined) {
        tags.add(tag);
      }
    }

    for (const [, path] of source.matchAll(/from '(\.[^']+)\.js'/g)) {
      const imported = join(file, '..', `${path}.tsx`);

      if (existsSync(imported) && !queue.includes(imported)) {
        queue.push(imported);
      }
    }
  }

  return tags;
}

/**
 * The selectors in a sheet that reach an element by its name alone, from the page's wrapper down, each with the
 * element it has to match. One with a class, an id or an attribute anywhere in it or in a rule it is nested in has a
 * context, and is let through; otherwise the outermost name is the one that has to match, since `footer a` reaches
 * an `a` only inside a `footer`. A selector list nested under another is read item by item against its parents whole.
 */
function bareElementSelectors(css: string) {
  const found: { element: string; selector: string }[] = [];
  const wrapper = (selector: string) => selector.startsWith('body[data-page=');
  const context = (selector: string) => /[.#[]/.test(selector);

  postcss.parse(css).walkRules((rule) => {
    const parents: string[] = [];

    for (let node: Node | undefined = rule.parent; node instanceof Container; node = node.parent) {
      if (node instanceof Rule && !wrapper(node.selector)) {
        parents.unshift(node.selector);
      }
    }

    if (wrapper(rule.selector) || parents.some(context)) {
      return;
    }

    for (const selector of rule.selectors.filter((item) => !context(item))) {
      const element = (parents[0] ?? selector).match(/^[a-z][a-z0-9]*/)?.[0];

      if (element !== undefined) {
        found.push({ element, selector: [...parents, selector].join(' ') });
      }
    }
  });

  return found;
}

test('no page sheet reaches an element of the top bar by its name alone', () => {
  /*
   * The element-name half of the check above. A page sheet's `p` or `label` rule is scoped to the page, but the bar is
   * in the body on every page, so it paints the bar's elements of that name on that page.
   *
   * It has happened once. The Battle page styled every `label` for its form, column-wise, 11px, bold and uppercase,
   * and the phone panel's Connect automatically checkbox, a `label`, went the same way on that page alone (#1859).
   */
  const bar = barElements();
  const reaching = PAGES.flatMap(({ name }) =>
    bareElementSelectors(readFileSync(join(STYLES, `${name}.css`), 'utf8'))
      .filter(({ element }) => bar.has(element))
      .map(({ selector }) => `${name}.css selects \`${selector}\`, which reaches the top bar`),
  );

  // Named rather than counted, so a failure says which sheet reaches the bar and through which rule.
  expect(reaching.sort()).toEqual([]);

  // And that the bar's markup was read at all, through the components it imports as well as its own.
  expect([bar.has('nav'), bar.has('label')]).toEqual([true, true]);
});

test('the element check can tell a bare name from one with a context', () => {
  // The same reason the others have one: a reader that found nothing would report no bare names however many there
  // were.
  const css = `body[data-page='x'] {
    p, .a span { margin: 0 }
    footer a { color: red }
    :where(.x) label { color: red }
    .panel { input { color: red } }
    @media (width <= 640px) { select { color: red } }
  }`;

  expect(bareElementSelectors(css)).toEqual([
    { element: 'p', selector: 'p' },
    { element: 'footer', selector: 'footer a' },
    { element: 'select', selector: 'select' },
  ]);
});

/**
 * A selector with every `:not(…)` removed, innermost first until it stops changing. `:not([hidden])` selects an element
 * that is *shown*, so a rule keyed on one has nothing to do with hiding and must not be asked to hide unconditionally —
 * `.filters:not([hidden]) ~ .x {display: none}` hides a sibling while the panel is open, and an `!important` there
 * would be wrong. It is the likeliest such shape to arrive, being the alternative the comment in `events.css`
 * discusses and rejects.
 *
 * Two shapes it gets wrong, in opposite directions and neither of them written anywhere. A `[hidden]` behind a second
 * bracketed form inside the `:not` is never reached, so `:not(.a:has([hidden]))` over-reports as keyed; and double
 * negation strips twice, so `:not(:not([hidden]))` loses its key altogether and a hide this gate should hold goes
 * unseen. Closing either wants a selector parser.
 */
function withoutNot(selector: string) {
  let bare = selector;
  let was: string;

  do {
    was = bare;
    bare = bare.replace(/:not\([^()]*\)/g, '');
  } while (bare !== was);

  return bare;
}

/**
 * The rules keyed on the `hidden` attribute, split by what they do with it: `weak` hides the element but can be
 * outranked, `strong` hides it unconditionally, and `kept` is a rule that styles a hidden element without hiding it,
 * as one that only dims it would, which there is nothing to report about.
 *
 * Parsed rather than matched. Every selector in these sheets is nested inside a `body[data-page='…']` wrapper, and a
 * regex over `{…}` cannot read a rule that holds a nested child, a selector list or a descendant without either
 * missing it or taking a declaration above it for part of its selector. A `display` is read off the rule's own
 * declarations rather than through `walkDecls`, which would reach into a nested child and credit its `display` here.
 */
function hiddenHides(css: string) {
  const weak: string[] = [];
  const strong: string[] = [];
  const kept: string[] = [];

  postcss.parse(css).walkRules((rule) => {
    if (!withoutNot(rule.selector).includes('[hidden]')) {
      return;
    }

    const hides = rule.nodes.findLast(
      (node): node is Declaration => node.type === 'decl' && node.prop === 'display' && node.value.trim() === 'none',
    );
    const selector = rule.selector.replace(/\s+/g, ' ').trim();

    if (hides === undefined) {
      kept.push(selector);
    } else {
      (hides.important ? strong : weak).push(selector);
    }
  });

  return { weak, strong, kept };
}

test('every rule that hides an element by its `hidden` attribute outranks the sheet around it', () => {
  /*
   * An author `display` beats the UA stylesheet's `[hidden] {display: none}`, so a sheet that lays an element out has
   * to hide it back — and the rule doing that has to win against every other `display` the sheet gives the same
   * element. Specificity is not enough to promise it: an attribute selector scores as a class, so `.foo[hidden]` ties
   * `.foo.bar` and loses to it on order, which is how a hidden element reads out as laid out again further down.
   *
   * `!important` is what makes the hide unconditional, and it is the one declaration in these sheets that wants to be:
   * nothing on any page has a reason to lay out an element the markup has hidden.
   */
  const weak: string[] = [];
  let found = 0;

  for (const sheet of sources('.css')) {
    const hides = hiddenHides(readFileSync(sheet, 'utf8'));

    found += hides.weak.length + hides.strong.length + hides.kept.length;
    weak.push(...hides.weak.map((selector) => `${sheet.slice(ROOT.length + 1)} hides ${selector} without !important`));
  }

  // Named rather than counted, so a failure says which rule can be outranked and in which sheet.
  expect(weak.sort()).toEqual([]);

  /*
   * And that there were rules to check at all, rather than a walk that found no sheets. A floor and nothing more: a
   * parser either reads the sheet or throws on it, so there is no pattern here that can quietly stop matching and no
   * second count to hold it to.
   */
  expect(found).toBeGreaterThan(0);
});

/**
 * The page names a sheet scopes itself to, out of its `body[data-page='…']` wrappers. Comments are stripped first,
 * because the wrapper is discussed in prose in most of these sheets.
 */
function scopedPages(css: string) {
  const pages = new Set<string>();
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');

  for (const [, page] of bare.matchAll(/\[data-page=['"]([^'"]*)['"]\]/g)) {
    if (page !== undefined) {
      pages.add(page);
    }
  }

  return pages;
}

/**
 * The page names the router's table holds. Imported from `src/page-table.ts` rather than read out of `src/router.ts`
 * as text, since `router.ts` reaches `history` and this project carries no DOM lib, and a regex over source is the one
 * part of a check that could stop matching and report nothing.
 */
const routerPages = () => new Set<string>(PAGES.map((page) => page.name));

test('every page a stylesheet scopes itself to is one the router has', () => {
  /*
   * `data-page` is written onto the body from `PAGES`, so a sheet scoping to a name that table no longer holds paints
   * nothing at all. Neither check above would notice: the rules parse, the ids still resolve, the page renders — and
   * every class in the sheet is simply unstyled.
   *
   * Renaming a page is what reaches this. The router entry, the chunk table and the stylesheet import are checked by
   * `tsc`; the attribute value in the sheet is a string on both ends and was checked by nothing.
   */
  const named = routerPages();

  const orphaned: string[] = [];

  for (const sheet of sources('.css')) {
    for (const page of scopedPages(readFileSync(sheet, 'utf8'))) {
      if (!named.has(page)) {
        orphaned.push(`${sheet.slice(ROOT.length + 1)} scopes to [data-page='${page}']`);
      }
    }
  }

  // Named rather than counted, so a failure says which sheet has stopped reaching its page, and which page it wanted.
  expect(orphaned.sort()).toEqual([]);
});

/**
 * The top-level nodes of a page sheet that sit outside its `body[data-page='…']` wrapper, as the selector or at-rule
 * they open with. A `@keyframes` is let through because its name is global wherever it sits, so scoping it would change
 * nothing and a style rule cannot hold one; `GLOBAL` names the rest, which are global on purpose.
 */
function unwrapped(css: string, page: string) {
  const wrapper = `body[data-page='${page}']`;
  const stray: string[] = [];

  postcss.parse(css).each((node) => {
    if (node.type === 'comment' || (node.type === 'atrule' && node.name === 'keyframes')) {
      return;
    }

    const opens =
      node.type === 'rule'
        ? node.selector.replace(/\s+/g, ' ').trim()
        : node.type === 'atrule'
          ? `@${node.name} ${node.params}`
          : node.type;

    if (opens !== wrapper && !GLOBAL.has(`${page}: ${opens}`)) {
      stray.push(opens);
    }
  });

  return stray;
}

/** The rules a page sheet keeps outside its wrapper on purpose, each as `<page>: <selector>`. */
const GLOBAL = new Set(['map: html, body']);

test('every top-level rule in a page sheet sits inside its own wrapper', () => {
  /*
   * `main.tsx` bundles every page sheet into the one `main.css`, which is safe only because each is wrapped in
   * `body[data-page='…']` and so inert on the other pages. The check above covers a wrapper that names a page the
   * router lacks; this covers a wrapper that is missing or names another page, and a rule written after it at the top
   * level. Any of them restyles every other tab and passes everything else here, since the collision checks compare
   * class names only within one sheet or against the bar's.
   *
   * `theme.css`, `nav.css` and `chrome.css` are the shell's own and global by design, so only the sheets named for a
   * page are read.
   */
  const stray = PAGES.flatMap(({ name }) =>
    unwrapped(readFileSync(join(STYLES, `${name}.css`), 'utf8'), name).map(
      (opens) => `${name}.css has \`${opens}\` outside its wrapper`,
    ),
  );

  // Named rather than counted, so a failure says which sheet leaks and through which rule.
  expect(stray).toEqual([]);
});

test('the wrapper check can tell a wrapped rule from a stray one', () => {
  // The same reason the others have one: a walk that visited nothing would report no strays however many there were.
  expect(unwrapped("body[data-page='map'] { .a { color: red } }", 'map')).toEqual([]);
  expect(unwrapped("body[data-page='map'] { color: red } .a { color: red }", 'map')).toEqual(['.a']);

  // Another page's wrapper is not this page's, and a media query at the top level has escaped the wrapper too.
  expect(unwrapped("body[data-page='search'] { color: red }", 'map')).toEqual(["body[data-page='search']"]);
  expect(unwrapped('@media (width <= 560px) { .a { color: red } }', 'map')).toEqual(['@media (width <= 560px)']);

  // The two ways through: a keyframe set, and a rule `GLOBAL` names for that page alone.
  expect(unwrapped('@keyframes spin { from { opacity: 0 } }', 'map')).toEqual([]);
  expect(unwrapped('html,\nbody { height: 100% }', 'map')).toEqual([]);
  expect(unwrapped('html, body { height: 100% }', 'events')).toEqual(['html, body']);
});

test('the page check can tell a scoped sheet from an unscoped one', () => {
  // The same reason the other two have one: a selector regex that matched nothing would report no orphans however many
  // there were.
  expect(scopedPages("body[data-page='search'] { .chip { color: red } }")).toEqual(new Set(['search']));
  expect(scopedPages('body[data-page="map"] .sidebar { color: red }')).toEqual(new Set(['map']));

  // An unscoped sheet names no page, and a wrapper quoted in prose is not one either.
  expect(scopedPages('.backup { color: red }')).toEqual(new Set());
  expect(scopedPages("/* body[data-page='gone'] */ .backup { color: red }")).toEqual(new Set());

  // And that the router's real table is what the check reads it against.
  const pages = routerPages();

  expect([pages.has('events'), pages.has('integrations'), pages.has('pgsharp')]).toEqual([true, true, false]);
});

test('the class check can tell a shared name from a narrowed one', () => {
  // The same reason the id check has one of these: a selector regex that matched nothing would report no collisions
  // however many there were.
  const collides = paintedClasses('.ghost { position: fixed } .output button.ghost { color: red }');

  expect([collides.bare.has('ghost'), collides.tagged.has('ghost')]).toEqual([true, true]);

  // A second class narrows a rule as well as a tag does, so this pair is not ambiguous and must not be reported.
  const narrowed = paintedClasses('.card.active { color: red } .viewtoggle button.active { color: blue }');

  expect([narrowed.bare.has('active'), narrowed.tagged.has('active')]).toEqual([false, true]);

  // A descendant is not a narrowing of this kind — a base rule and a contextual override are ordinary CSS — so the
  // pair that is looked for is a tag against a bare class and nothing else.
  const nested = paintedClasses('.pill { color: red } .parts .pill { color: blue }');

  expect([nested.bare.has('pill'), nested.tagged.has('pill')]).toEqual([true, false]);
});

test('the bar check reads every class a selector mentions and nothing else', () => {
  // The same reason the others have one: a reader that found nothing would report no taken names however many there
  // were.
  expect(selectedClasses('.topnav .tab .tab-label:hover, .menu > .x { color: red }')).toEqual(
    new Set(['topnav', 'tab', 'tab-label', 'menu', 'x']),
  );

  // Nested under a page's wrapper, which is the shape every page sheet is in.
  expect(selectedClasses("body[data-page='search'] { --w: 9px; .label { color: red } }")).toEqual(new Set(['label']));

  // A comment and a declaration's value are not selectors.
  expect(selectedClasses('/* .gone */ .a { background: url(x.png) }')).toEqual(new Set(['a']));
});

test('the check can tell a missing id from a present one', () => {
  // Otherwise the assertion above passes on an empty set for the wrong reason — a selector regex that matched nothing
  // would report no orphans however many there were, which is exactly how this bug went unnoticed in the first place.
  expect(selectedIds('.output code#query { color: red }')).toEqual(new Set(['query']));
  expect(selectedIds('#sidebar header { padding: 0 }')).toEqual(new Set(['sidebar']));

  // A colour is not an id, and neither is one inside a declaration.
  expect(selectedIds('body { color: #fff; background: #1a1d25 }')).toEqual(new Set());

  // More than one in a list, and more than one in a selector.
  expect(selectedIds('#a .x, #b .y { color: red }')).toEqual(new Set(['a', 'b']));

  // Nested under a page's wrapper or an at-rule, where the first rule follows a `{` rather than a `}`.
  expect(selectedIds("body[data-page='map'] { #root { color: red } }")).toEqual(new Set(['root']));
  expect(selectedIds('@media (width < 600px) { #a { color: red } }')).toEqual(new Set(['a']));
});

test('the hiding check can tell an outranked rule from an unconditional one', () => {
  // The same reason the other three have one: a reader that found nothing would report no weak rules however many
  // there were.
  expect(hiddenHides('.pane[hidden] { display: none }')).toEqual({ weak: ['.pane[hidden]'], strong: [], kept: [] });
  expect(hiddenHides('.pane[hidden] { display: none !important }')).toEqual({
    weak: [],
    strong: ['.pane[hidden]'],
    kept: [],
  });

  // A rule nested under the wrapper's own declarations keeps its selector and nothing of theirs, which is the shape
  // `pokedex.css` is in.
  expect(hiddenHides("body[data-page='x'] { --w: 9px; [hidden] { display: none !important } }")).toEqual({
    weak: [],
    strong: ['[hidden]'],
    kept: [],
  });

  /*
   * The four shapes a regex over `{…}` got wrong, each of which is valid CSS this check has no business failing: a
   * rule keyed on `[hidden]` that dims rather than hides, one that hides a descendant of the hidden element, one in a
   * selector list, and one holding a nested child.
   */
  expect(hiddenHides('.chip[hidden] { opacity: 0 }')).toEqual({ weak: [], strong: [], kept: ['.chip[hidden]'] });
  expect(hiddenHides('.pane[hidden] .x { display: none !important }')).toEqual({
    weak: [],
    strong: ['.pane[hidden] .x'],
    kept: [],
  });
  expect(hiddenHides('.a[hidden],\n.b { display: none !important }')).toEqual({
    weak: [],
    strong: ['.a[hidden], .b'],
    kept: [],
  });
  expect(hiddenHides('.a[hidden] { display: none !important; & .y { color: red } }')).toEqual({
    weak: [],
    strong: ['.a[hidden]'],
    kept: [],
  });

  // A nested child's own `display` is the child's, not the hiding rule's, so a rule that only hides through one of
  // those is still a rule that does not hide the hidden element.
  expect(hiddenHides('.a[hidden] { color: red; & .y { display: none } }')).toEqual({
    weak: [],
    strong: [],
    kept: ['.a[hidden]'],
  });

  // `hidden` is not the only attribute a sheet selects on, and one it is not keyed on is not this check's business.
  expect(hiddenHides('.tab[aria-selected] { display: flex }')).toEqual({ weak: [], strong: [], kept: [] });
});

test('a rule keyed on a shown element is not a hiding rule', () => {
  /*
   * `:not([hidden])` is the other way round — it selects what is *on* screen — so neither of these is this check's
   * business, and the first is ordinary CSS an `!important` would be wrong on: hide a sibling while the panel is open.
   */
  expect(hiddenHides('.filters:not([hidden]) ~ .x { display: none }')).toEqual({ weak: [], strong: [], kept: [] });
  expect(hiddenHides('.newly:not([hidden]) { display: flex }')).toEqual({ weak: [], strong: [], kept: [] });

  // Both forms in one selector is still keyed, the `.b[hidden]` half being a hide that can be outranked.
  expect(hiddenHides('.a:not([hidden]) .b[hidden] { display: none }')).toEqual({
    weak: ['.a:not([hidden]) .b[hidden]'],
    strong: [],
    kept: [],
  });

  // Stripping is innermost-first and repeats, so a stack of them goes.
  expect(hiddenHides('.a:not(.b):not([hidden]) { display: flex }')).toEqual({ weak: [], strong: [], kept: [] });

  /*
   * Both limits `withoutNot` documents, pinned rather than left to be discovered, and they fall opposite ways. A
   * `[hidden]` behind a second bracketed form inside the `:not` is never reached, so the first over-reports as keyed;
   * double negation strips twice and the second loses its key, so a hide of a hidden element goes unseen. No sheet
   * writes either, and closing them wants a selector parser — this says what the check does, not what it should.
   */
  expect(hiddenHides('.z:not(.a:has([hidden])) { display: none }')).toEqual({
    weak: ['.z:not(.a:has([hidden]))'],
    strong: [],
    kept: [],
  });
  expect(hiddenHides('.a:not(:not([hidden])) { display: none }')).toEqual({ weak: [], strong: [], kept: [] });

  /*
   * `:is`, `:where` and `:has` around a plain `[hidden]` stay keyed, which is the right answer rather than a limit:
   * each selects the hidden element, where `:not` selects the shown one, so each is a hide to be held to the flag.
   */
  expect(hiddenHides('.a:is([hidden]) { display: none }')).toEqual({
    weak: ['.a:is([hidden])'],
    strong: [],
    kept: [],
  });
});

test('the filter in use is outlined on the Search page, which a contrast theme leaves', () => {
  // Such a theme takes a fill and a shadow away, and draws every border in one colour.
  const outlines: string[] = [];

  postcss.parse(readFileSync(join(STYLES, 'search.css'), 'utf8')).walkDecls('outline', ({ parent, value }) => {
    if (parent instanceof Rule && parent.selector === ".filters .saved:has([aria-current='true'])") {
      outlines.push(value);
    }
  });

  expect(outlines).toEqual(['2px solid var(--accent)']);
});

test('the card that holds the Search box has its lower edge in sight, and the shadow of the cards below it', () => {
  // The band under it, which hides what scrolls there, painted over that edge and over a longer shadow (#2639).
  const declared = declaredIn('search');

  expect(declared.get('.output border')).toMatch(/^1px /);
  expect(declared.get('.output::after inset')).toBe('calc(100% + 1px) 0 auto');
  expect(declared.get('.output box-shadow')).toBe(declared.get('.panel box-shadow'));
});

/**
 * Both are drawn in the one `.popup`. The list floats, so a key does not move the page. What is said once a row is
 * taken stays up with nothing left to pick, and floating it would hide Copy, Save and `?` on a phone and Compact on a
 * desktop, and take their presses (#1927).
 */
test('what the Search box says under its text covers no button, where its list floats over them', () => {
  const positions = new Map<string, string>();

  postcss.parse(readFileSync(join(STYLES, 'search.css'), 'utf8')).walkDecls('position', ({ parent, value }) => {
    if (parent instanceof Rule) {
      positions.set(parent.selector, value);
    }
  });

  expect(positions.get('.output .popup')).toBe('absolute');
  expect(positions.get('.output .popup:has(.suggestions[hidden])')).toBe('static');
});

test('a pill takes the same room while it is hovered or in use as it does at rest', () => {
  /*
   * One that grows moves its own ✕ as the pointer reaches it, and one that shrinks as the focus leaves it moves Copy on
   * a phone in the middle of the press, which then does nothing (#2608). So what depends on either state only paints.
   */
  const paints = new Set(['background', 'border-color', 'color', 'outline', 'outline-offset', 'visibility']);
  const states: string[] = [];
  const moves: string[] = [];

  postcss.parse(readFileSync(join(STYLES, 'search.css'), 'utf8')).walkDecls(({ parent, prop }) => {
    for (const selector of parent instanceof Rule ? parent.selectors : []) {
      if (/\.pill\b.*:(?:hover|focus)/.test(selector)) {
        states.push(selector);
        moves.push(...(paints.has(prop) ? [] : [`${selector} { ${prop} }`]));
      }
    }
  });

  expect(states).toContain('.pill:not(:hover, :focus-within) .bounds.shut > .dash');
  expect(moves).toEqual([]);
});

test('the buttons of the Search card and its results, and those of the Pokédex, change under the mouse', () => {
  for (const [page, ...buttons] of [
    ['search', '.pill .face', '.group-by', '.sort-key button', '.add-key', '.send button', '.results .back'],
    ['pokedex', '.mode', '.round', '.chip', '.ghost'],
  ] as const) {
    const hovered = new Set<string>();

    postcss.parse(readFileSync(join(STYLES, `${page}.css`), 'utf8')).walkRules(/:hover/, ({ selectors }) => {
      for (const selector of selectors) {
        const [, several, one] = /^(?::is\((.+)\)|(.+?)):hover(?::not\(.+\))?$/.exec(selector) ?? [];

        (several?.split(', ') ?? [one ?? '']).forEach((button) => hovered.add(button));
      }
    });

    expect([...hovered]).toEqual(expect.arrayContaining([...buttons]));
  }
});

test('the buttons of a prompt from the top bar are drawn as those of a dialog on Search are', () => {
  const [nav, search] = [declaredIn('nav'), declaredIn('search')];

  for (const prop of ['min-width', 'border', 'border-radius', 'background', 'color', 'font-size', 'font-weight']) {
    expect(nav.get(`.forget-buttons button ${prop}`), prop).toBe(search.get(`button.use ${prop}`) ?? 'missing');
  }

  for (const prop of ['background', 'color']) {
    expect(nav.get(`.forget-buttons .forget-accept ${prop}`), prop).toBe(
      search.get(`.naming button.confirm ${prop}`) ?? 'missing',
    );
  }

  expect(nav.get('.forget-buttons button padding')).toBe(search.get('.naming .buttons button padding') ?? 'missing');
});

test('a pill keeps to the box it is in at every width, so its ✕ stays in sight', () => {
  // A window a little wider than a phone has less room for the box, with Copy and the rest beside it (#2776).
  const declared = declaredIn('search');

  expect(declared.get('.pill max-width')).toBe('100%');
  expect(declared.get('.pill flex-wrap')).toBe('wrap');
  expect(declared.get('.pill .face white-space')).toBe('normal');
  expect(declared.get(".pill:not([data-kind='range']) .face overflow-wrap")).toBe('anywhere');
});

test('a row of buttons takes another line where a phone zoomed in to 200% has no room for them all', () => {
  // Those that did not went past the edge of the window, where the last of them could not be reached (#2778).
  for (const [sheet, row] of [
    ['events', '.viewtoggle'],
    ['nav', '.menu-actions'],
    ['nav', '.read-bar-actions'],
    ['search', '.naming .buttons'],
    ['search', '.sending .buttons'],
    ['map', '.route'],
  ] as const) {
    expect(declaredIn(sheet).get(`${row} flex-wrap`), row).toBe('wrap');
  }
});

test('the three buttons under the Search box share the row on a phone zoomed in to 200%', () => {
  // The last ran 7px past the edge of a phone 320px wide, as each was held to a width of its own (#3076).
  const declared: string[] = [];

  postcss.parse(readFileSync(join(STYLES, 'search.css'), 'utf8')).walkDecls(({ parent, prop, value }) => {
    if (
      parent instanceof Rule &&
      ['.output .buttons > button', '.output .buttons > button.guide'].every((one) => parent.selectors.includes(one)) &&
      (parent.parent as AtRule).params === '(width <= 200px)'
    ) {
      declared.push(`${prop}: ${value}`);
    }
  });

  expect(declared).toEqual(['flex: 1', 'min-width: 0', 'padding-inline: 0']);
});

test('the page behind an open window keeps its place, and does not move sideways as the window opens', () => {
  const declared = declaredIn('theme');

  // A swipe or the wheel goes on to the page once the window has no more to scroll (#2602).
  expect(declared.get('html:has(dialog:modal) overflow')).toBe('hidden');

  // The scrollbar goes with that. The Map never has one, so there its room would be an empty strip.
  expect(declared.get("html:not(:has(> body[data-page='map'])) scrollbar-gutter")).toBe('stable');
});

test('what a sheet draws where nothing can hover is drawn on a phone that says it can', () => {
  // Some Samsung phones say so in browsers built on Chromium 148 or earlier, and their pointer is a finger (#2767).
  const queries = new Set<string>();

  for (const sheet of sources('.css')) {
    postcss.parse(readFileSync(sheet, 'utf8')).walkAtRules('media', ({ params }) => {
      if (params.includes('hover')) {
        queries.add(params);
      }
    });
  }

  expect(queries).toEqual(new Set(['(hover: none), (pointer: coarse)']));
});

test('the text of every box is large enough on a touch screen that an iPhone does not zoom in on it', () => {
  // Safari there zooms in on a box whose text is under 16px, and stays zoomed once the keyboard has gone (#2632).
  const sizes = new Map<string, string>();
  const outranking: string[] = [];

  for (const sheet of sources('.css')) {
    postcss.parse(readFileSync(sheet, 'utf8')).walkDecls('font-size', ({ parent, value }) => {
      const media = [parent, parent?.parent].find((one) => one?.type === 'atrule') as AtRule | undefined;
      const { selectors } = (parent === media ? parent?.parent : parent) as Rule;

      for (const selector of selectors) {
        if (media?.params === '(pointer: coarse)') {
          sizes.set(selector, value);
        } else if (/(input|select|textarea)#\S+$/.test(selector)) {
          outranking.push(selector);
        }
      }
    });
  }

  expect(sizes.get('#root :is(input, select, textarea)')).toBe('16px');

  // A box sized by its id outranks that, so it has a size of its own there. The tints line up with the words over them.
  expect(outranking).toEqual(['.output input#query']);
  expect(sizes.get('.output input#query')).toBe('16px');
  expect(sizes.get('.output .tints')).toBe('16px');
});

test('what grows while pinned is held to a share of the window and scrolls', () => {
  /*
   * The card holding the search stays at the top of the window, so whatever grows with the search has to stop short of
   * covering the results. The names Compact shortened did not, and thirty of them filled a phone's window (#1924). The
   * Events toolbar is pinned whole, and what of it the window has no room for is out of reach (#1959). A window it is
   * let go of in is the one place it takes its own height.
   */
  const boxes = [
    ['search.css', '.output .pills'],
    ['search.css', '.output .pairs'],
    ['search.css', '.output .arrange:has(.sort-key:nth-child(6))'],
    ['events.css', '.toolbar'],
  ] as const;

  for (const [sheet, selector] of boxes) {
    const style: Record<string, string> = {};

    postcss.parse(readFileSync(join(STYLES, sheet), 'utf8')).walkDecls(({ parent, prop, value }) => {
      const free = parent?.some((one) => one.type === 'decl' && one.prop === 'position' && one.value === 'static');

      if (parent instanceof Rule && parent.selectors.includes(selector) && !free) {
        style[prop] = value;
      }
    });

    expect(style, selector).toMatchObject({ 'max-height': expect.stringContaining('dvh'), 'overflow-y': 'auto' });
  }
});

test('a narrow and short window lets go of what Events and Search pin over most of it', () => {
  // What the toolbar covers is measured by the page, so the room kept for it has to go with it (#2777).
  // At 200% zoom, a phone is 195px wide and 422px high.
  for (const [page, pinned, under, windows] of [
    [
      'search',
      '.output:not(:has(.typed))',
      '.output:not(:has(.typed)) ~ *',
      '(width <= 560px) and (height <= 320px), (width <= 280px) and (height <= 480px)',
    ],
    ['events', '.toolbar', 'main > *', '(width <= 560px) and (height <= 480px)'],
  ] as const) {
    const style = new Map<string, string>();

    postcss.parse(readFileSync(join(STYLES, `${page}.css`), 'utf8')).walkAtRules('media', (media) => {
      if (media.params === windows) {
        media.walkDecls(({ parent, prop, value }) => void style.set(`${(parent as Rule).selector} ${prop}`, value));
      }
    });

    expect(style.get(`${pinned} position`), page).toMatch(/^(relative|static)$/);
    expect(style.get(`${under} --pinned-h`), page).toBe('0px');
  }
});

test("Search's card is printed in its own place rather than where it was stuck", () => {
  // Scrolled down the results, it was printed over the cards there and left a gap where it belongs (#3588).
  const printed = new Map<string, string>();

  postcss.parse(readFileSync(join(STYLES, 'search.css'), 'utf8')).walkAtRules('media', (media) => {
    if (media.params === 'print') {
      media.walkDecls(({ parent, prop, value }) => void printed.set(`${(parent as Rule).selector} ${prop}`, value));
    }
  });

  expect(declaredIn('search').get('.output position')).toBe('sticky');
  expect(printed.get('.output position')).toBe('relative');
});

test('an open dialog is printed once, all of it, by itself, or else left out of the page behind it', () => {
  // A browser puts one on every page, each time cut off at the height of the window (#3589, #3626 and #3816).
  const printed = queriedIn('chrome', (params) => params === 'print');

  for (const left of [
    '#root dialog:not(.printed)',
    '#root:has(.printed[open]) :not(:has(.printed[open]), .printed[open], .printed[open] *)',
    '#root .printed :is(.buttons, .foot)',
    '#root .printed::backdrop',
  ]) {
    expect(printed.get(`${left} display`), left).toBe('none');
  }

  expect(printed.get('#root .printed position')).toBe('absolute');
  expect(printed.get('#root .printed bottom')).toBe('auto');
  expect(printed.get('#root .printed height')).toBe('auto');
  expect(printed.get('#root .printed max-height')).toBe('none');
  expect(printed.get('#root .printed overflow')).toBe('visible');
});

test('the dialogs with something to read on paper are the ones printed', () => {
  const dialogs = sources('.tsx').flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/<dialog\s[^]*?class="([^"]+)"/g)].map(([, names = '']) =>
      names.split(' '),
    ),
  );

  const printed = dialogs.filter((names) => names.includes('printed')).map((names) => names.at(-2));

  expect(printed.sort()).toEqual(['detail', 'mon-detail', 'subscribe', 'syntax']);
  expect(dialogs.length).toBeGreaterThan(printed.length);
});

test("a Pokémon's detail is printed without its arrows, and with no list cut by the foot of a page", () => {
  const printed = queriedIn('search', (params) => params === 'print');

  expect(printed.get('.mon-detail .step visibility')).toBe('hidden');
  expect(printed.get('.mon-detail .facts-section break-inside')).toBe('avoid');
});

test('the foot of a printed page cuts no card on Events, nor a day of its calendar', () => {
  const style = declaredIn('events');

  for (const whole of ['.card', '.agenda-all', '.agenda-day']) {
    expect(style.get(`${whole} break-inside`), whole).toBe('avoid');
  }
});

test("a short window lets go of the Pokédex's bar, and keeps what a press on a tile did in sight", () => {
  // At 400% zoom, a window of 1280x900 is 320px wide and 225px high, and the bar covered over half of it (#3619).
  const style = new Map<string, string>();

  postcss.parse(readFileSync(join(STYLES, 'pokedex.css'), 'utf8')).walkAtRules('media', (media) => {
    if (media.params === '(height <= 320px)') {
      media.walkDecls(({ parent, prop, value }) => void style.set(`${(parent as Rule).selector} ${prop}`, value));
    }
  });

  expect(style.get('.dexbar position')).toBe('static');
  expect(style.get('.dexroot --bar')).toBe('0px');
  expect(style.get('.marking position')).toBe('fixed');
});

test('the Pokédex is printed without its bar', () => {
  // It was fixed to the window, so it was on every one of 42 pages, over the species (#3626).
  const printed = queriedIn('pokedex', (params) => params === 'print');
  const fixed = [...declaredIn('pokedex')].flatMap(([name, value]) => (value === 'fixed' ? [name.split(' ')[0]] : []));

  // The bar is the one thing the sheet fixes, and a browser fixes an open dialog itself.
  expect(fixed.filter((selector) => selector?.startsWith('.'))).toEqual(['.dexbar']);

  expect(printed.get('.dexbar display')).toBe('none');
  expect(printed.get('.dexroot --bar')).toBe('0px');
});

test('a panel under the top bar takes the height the window has left, and shades its foot while there is more', () => {
  // One that ends just above its last buttons with room left under it, or between two rows of the bell's list, looks
  // complete (#2723).
  const declared = declaredIn('nav');
  const px = (name: string) => parseInt(declared.get(name) ?? '', 10);
  const kept = Number(
    /^min\(calc\(100dvh - (\d+)px\), \d+px\)$/.exec(declared.get('.menu-panel max-height') ?? '')?.[1],
  );
  const under = kept - px('.menu-panel.floating top') - px('.menu-panel margin-top');

  expect(under).toBeGreaterThan(0);
  expect(under).toBeLessThanOrEqual(12);

  // What covers the shade at the end scrolls with the contents, and is painted over the shade, which stays put.
  const layers = postcss.list.comma(declaredIn('theme').get(':root --panel-scrolls') ?? '');

  expect(layers.map((layer) => layer.endsWith(' local'))).toEqual([true, false, false]);
  expect(declared.get('.menu-panel background')).toBe('var(--panel-scrolls)');
});

test('the tabs have a row of their own on a phone at 200% zoom, over one that the three controls fit', () => {
  // With larger text as well, the controls left the tabs 4px and ran off the screen (#3119).
  const narrow = new Map<string, string>();

  postcss.parse(readFileSync(join(STYLES, 'nav.css'), 'utf8')).walkAtRules('media', (media) => {
    if (media.params === '(width <= 280px)') {
      media.walkDecls(({ parent, prop, value }) => void narrow.set(`${(parent as Rule).selector} ${prop}`, value));
    }
  });

  expect(narrow.get('.topbar flex-wrap')).toBe('wrap');
  expect(narrow.get('.topnav flex-basis')).toBe('100%');

  // An icon is 42px wide with text at 200%, and a phone 320px wide has a page of 160px at that zoom.
  const wide = parseInt(narrow.get('.menu-toggle min-width') ?? '', 10);

  expect(narrow.get('.menu-toggle padding')).toMatch(/ 0$/);
  expect(wide).toBeGreaterThanOrEqual(42);
  expect(wide * 3).toBeLessThanOrEqual(160);

  // The panels take what the window has left under both rows, however tall those are.
  expect(narrow.get('.menu-panel:not(.floating) max-height')).toContain('100dvh - 100%');
});

test("the Map's list shades its foot while there is more, on its own and as part of the sidebar", () => {
  // On some phones it ended right under a continent, and looked complete with others below it (#2705).
  const grounds: string[] = [];

  postcss.parse(readFileSync(join(STYLES, 'map.css'), 'utf8')).walkRules(/^#(list|sidebar)$/, (rule) => {
    const declared = new Map<string, string>();

    rule.walkDecls(({ prop, value }) => void declared.set(prop, value));

    if (declared.get('overflow-y') === 'auto') {
      grounds.push(`${rule.selector} scrolls on ${declared.get('background')}`);
    } else if (declared.get('overflow') === 'visible') {
      grounds.push(`${rule.selector} is drawn on ${declared.get('background')}`);
    }
  });

  expect(grounds).toEqual([
    '#list scrolls on var(--panel-scrolls)',
    '#sidebar scrolls on var(--panel-scrolls)',
    '#list is drawn on none',
  ]);

  // A link to a place left its row at the very foot, where its own ground covered the shade.
  const shade = postcss.list.comma(declaredIn('theme').get(':root --panel-scrolls') ?? '')[1];

  expect(shade).toContain(` ${declaredIn('map').get(':is(#sidebar, #list) scroll-padding-bottom')} no-repeat`);
});

test('the Search box fades at an edge that hides more of the search', () => {
  // On a phone it often ended right under a row of pills, and looked complete with up to five terms below it (#2644).
  const declared = declaredIn('search');
  const masks: string[] = [];

  postcss.parse(readFileSync(join(STYLES, 'search.css'), 'utf8')).walkAtRules('keyframes', ({ params, nodes = [] }) => {
    if (declared.get('.output .pills animation')?.startsWith(`${params} `)) {
      nodes.forEach((stop) => (stop as Rule).walkDecls('mask', ({ value }) => void masks.push(value)));
    }
  });

  // The mask is taller than the box by one of its two fades, so the edge it is held to is the one that fades.
  expect(declared.get('.output .pills animation-timeline')).toBe('scroll(self)');
  expect(masks).toEqual([
    'var(--edges) bottom / 100% calc(100% + 24px) no-repeat',
    'var(--edges) top / 100% calc(100% + 24px) no-repeat',
  ]);

  // What the focus goes to is scrolled clear of the fade.
  expect(declared.get('.output .pills --edges')).toContain('#000 24px calc(100% - 24px)');
  expect(declared.get('.output .pills scroll-padding-block')).toBe('24px');
});

test("the layer behind Search's lists covers the pinned search, and neither the lists nor the top bar", () => {
  // It takes a press beside the list on a phone, but for one on a tab, which still goes to that page (#2605).
  const bar = declaredIn('nav');
  const layer = Number(bar.get('.menu-behind z-index'));
  let lists = 0;

  postcss.parse(readFileSync(join(STYLES, 'search.css'), 'utf8')).walkDecls('z-index', ({ parent, value }) => {
    if (
      (parent as AtRule).params === '(width <= 740px)' &&
      (parent?.parent as Rule).selector.includes('.sort-orders')
    ) {
      lists = Number(value);
    }
  });

  expect(layer).toBeGreaterThan(Number(declaredIn('search').get('.output z-index')));
  expect(layer).toBeLessThan(lists);
  expect(layer).toBeLessThan(Number(bar.get('.topbar z-index')));
});

test("the fade on a long sort is off while one of Search's lists is open, which it would hide", () => {
  const fades: string[] = [];

  postcss.parse(readFileSync(join(STYLES, 'search.css'), 'utf8')).walkDecls('animation', ({ parent, value }) => {
    const selectors = [(parent?.parent as Rule).selector, (parent as Rule).selector];

    if (selectors.some((selector) => selector?.startsWith('.output .arrange'))) {
      fades.push(`${selectors.at(-1)}: ${value}`);
    }
  });

  expect(fades).toEqual([
    '.output .arrange:has(.sort-key:nth-child(6)): fade-edges linear',
    "&:has([aria-expanded='true']): none",
  ]);
});

test("the headings of Search's lists are inside them in Safari", () => {
  // Floated, a legend is laid out in its fieldset, but Safari does so only where that is a block (#2678).
  const declared = declaredIn('search');

  for (const list of ['.group-fields', '.sort-orders']) {
    expect(declared.get(`${list} legend float`)).toBe('left');
    expect(declared.get(`${list} display`) ?? 'block').toBe('block');
  }
});

test('the Pokédex tabs show part of the next one beside the one they scroll to', () => {
  // A row that ends with the open tab looks complete, though more of them follow (#2682).
  const declared = declaredIn('pokedex');
  const beside = parseInt(declared.get('.modes scroll-padding-inline') ?? '', 10);

  expect(beside - parseInt(declared.get('.modes gap') ?? '', 10)).toBeGreaterThanOrEqual(24);
});

test('the Pokédex tabs fade where the row goes on, and nothing under them shows through', () => {
  // With larger text the row can end between two tabs at any width (#2742).
  const declared = declaredIn('pokedex');
  const masks: string[] = [];

  postcss
    .parse(readFileSync(join(STYLES, 'pokedex.css'), 'utf8'))
    .walkAtRules('keyframes', ({ params, nodes = [] }) => {
      if (declared.get('.modes animation')?.startsWith(`${params} `)) {
        nodes.forEach((stop) => (stop as Rule).walkDecls('mask', ({ value }) => void masks.push(value)));
      }
    });

  // The mask is wider than the row by one of its two fades, so the end it is held to is the one that fades.
  expect(declared.get('.modes animation-timeline')).toBe('scroll(self inline)');
  expect(masks).toEqual([
    'var(--ends) right / calc(100% + 40px) no-repeat',
    'var(--ends) left / calc(100% + 40px) no-repeat',
  ]);

  // A mask on the row leaves a tab's own blur nothing to work on, and the tiles would read through its pill.
  expect(declared.get('.mode backdrop-filter')).toBeUndefined();
  expect(declared.get('.mode background')).toMatch(/ var\(--card\)$/);
});

test('what the shell draws over any page keeps a margin on the Map, which sets no content width', () => {
  // One `var()` with nothing to stand in for it drops the whole declaration, margin and all (#2720).
  const lined = [...declaredIn('chrome'), ...declaredIn('nav')].filter(([, value]) =>
    /calc\(.*--content-w/.test(value),
  );

  expect(lined.map(([declaration]) => declaration)).toContain('.unloaded margin');
  expect(lined.filter(([, value]) => /var\(--(content-w|gutter)\)/.test(value))).toEqual([]);
});

test('what the shell draws over the Pokédex lines up with the card and the grid at every width', () => {
  const sheet = postcss.parse(readFileSync(join(STYLES, 'pokedex.css'), 'utf8'));
  const sides = new Set<string>();

  for (const box of ['header.dexhead', '.dex']) {
    sheet.walkRules(box, (rule) => {
      rule.walkDecls(/^(padding|margin)(-inline)?$/, ({ prop, value }) => {
        const [first, inline = first] = value.split(' ');

        if (inline !== 'auto') {
          sides.add(`${prop} ${inline}`);
        }
      });
    });
  }

  // What the shell draws over the two can only follow `--gutter`, so neither may set a side of its own.
  expect([...sides]).toEqual(['padding var(--gutter)']);

  const lined = [...declaredIn('chrome'), ...declaredIn('nav')].filter(([, value]) => value.includes('--content-w, '));

  expect(lined.map(([declaration]) => declaration)).toEqual([
    '.status.loading padding',
    '.construction margin',
    '.unloaded margin',
    '.read-bar padding',
  ]);

  expect(lined.filter(([, value]) => !value.includes('var(--gutter, 22px)'))).toEqual([]);
});

test.each(['events', 'search'])('the room the %s sheet keeps above what the focus goes to is measured', (page) => {
  // A property nothing set would drop the room in silence, and tabbing back up the page would go behind what it keeps
  // pinned again (#1960, #2201).
  const sheet = readFileSync(join(STYLES, `${page}.css`), 'utf8');
  const [, measured] = /scroll-margin-top:[^;]*var\((--[\w-]+)\)/.exec(sheet) ?? [];

  expect(measured).toBeDefined();
  expect(readFileSync(join(STYLES, 'focus.ts'), 'utf8')).toContain(`setProperty('${measured}'`);
  expect(readFileSync(join(STYLES, 'pages', `${page}.tsx`), 'utf8')).toMatch(/^ {2}usePinned\(/m);
});

test('the room the Pokédex keeps over the bar at its foot follows the height of that bar', () => {
  // A set number was less than the bar's height with larger text, and the bar lay over the end of the footer (#3070).
  const declared = declaredIn('pokedex');

  expect([...declared].filter(([declaration]) => declaration.endsWith(' --bar'))).toEqual([
    ['.dexroot --bar', 'calc(var(--pinned-h) + 50px)'],
  ]);
  expect(declared.get('footer padding-bottom')).toContain('var(--bar)');
  expect(declared.get('.tile scroll-margin-bottom')).toBe('var(--bar)');
  expect(readFileSync(join(STYLES, 'pages', 'pokedex.tsx'), 'utf8')).toMatch(/^ {2}usePinned\(barRef, '\.dexroot'\)/m);
});

test('the round buttons of the Pokédex have the room their tags take, once one is short of it', () => {
  // With larger text the tags ran off a phone's screen and over each other, and up over the icons (#2741).
  const declared = declaredIn('pokedex');
  const narrowest = new Map<string, string>();

  postcss.parse(readFileSync(join(STYLES, 'pokedex.css'), 'utf8')).walkDecls(({ parent, prop, value }) => {
    if (parent instanceof Rule && (parent.parent as AtRule).params === '(width <= 280px)') {
      narrowest.set(`${parent.selector} ${prop}`, value);
    }
  });

  expect(Object.fromEntries(declared)).toMatchObject({
    // They have nearly the width of the screen, and those that do not fit in it go on another line.
    '.actions.roomy flex-wrap': 'wrap',
    '.actions.roomy margin': '0 -8px -8px',
    '.actions.roomy padding': '0',

    // One with no tag is level with the others, which have room below for theirs.
    '.actions.roomy align-items': 'flex-start',
    '.actions.roomy justify-content': 'space-evenly',
    '.actions.roomy gap': '10px 2px',
    '.roomy .round margin': '0 var(--beside, 0) var(--below, 0)',

    // A tag goes under the curve of a button with none, so the fifth that a search brings in is less often a line more.
    '.actions.roomy --under': '14px',
    '.roomy .search margin-inline': 'calc(-1 * var(--under))',
    '.roomy .clear margin-left': 'calc(-1 * var(--under))',
    '.roomy .clear + .round margin-left': 'calc(var(--beside) - var(--under))',

    // Larger words grow down from there, and not up over the icon.
    '.roomy .tag top': 'calc(100% - 9px)',
    '.roomy .tag bottom': 'auto',
  });

  // On a phone zoomed in both the buttons and their tags are smaller, and so is the curve to go under.
  expect(Object.fromEntries(narrowest)).toMatchObject({
    '.actions.roomy --under': '8px',
    '.roomy .round flex': '0 0 32px',
    '.roomy .tag top': 'calc(100% - 5px)',
  });

  const page = readFileSync(join(STYLES, 'pages', 'pokedex.tsx'), 'utf8');

  expect(page).toMatch(/^ {2}useRoomForTags\(actionsRef, searching\)/m);
  expect(page).toContain('<div ref={actionsRef} class="actions">');
});

test('an icon on the Pokédex is no wider than its round button, which it would stretch into an oval', () => {
  // Five share the width of a small phone at 200% zoom with a search on, at 22px each (#3109).
  const declared = declaredIn('pokedex');

  expect(declared.get('.round svg width')).toBe('min(28px, 100%)');
  expect(declared.get('.round svg height')).toBe('auto');
});

test("a Pokémon's picture is as small in its details on Search as on the Pokédex, on a phone held sideways", () => {
  // At its full size it left no room for any of the details, and nothing said that there were more below it (#2665).
  const pictures = ['search.css', 'pokedex.css'].map((sheet) => {
    const widths: string[] = [];

    postcss.parse(readFileSync(join(STYLES, sheet), 'utf8')).walkDecls('width', ({ parent, value }) => {
      if (parent instanceof Rule && (parent.parent as AtRule).params === '(height <= 480px)') {
        widths.push(`${parent.selector} ${value}`);
      }
    });

    return widths;
  });

  expect(pictures).toEqual([
    ['.mon-detail .portrait clamp(80px, 30dvh, 120px)'],
    ['.detail .picture .sprite clamp(80px, 30dvh, 120px)'],
  ]);
});

test('nothing on the Pokédex is held to one line or to a number of columns on a phone', () => {
  // Larger text takes more room than either leaves it, so it is cut short or the page is wider than the phone (#2692).
  const held: string[] = [];
  let read = 0;

  postcss.parse(readFileSync(join(STYLES, 'pokedex.css'), 'utf8')).walkDecls(({ parent, prop, value }) => {
    if (parent instanceof Rule && /\(width <=/.test((parent.parent as AtRule).params ?? '')) {
      read += 1;

      if (/^nowrap$|^ellipsis$|repeat\(\d/.test(value)) {
        held.push(`${parent.selector} ${prop}: ${value}`);
      }
    }
  });

  expect(held).toEqual([]);
  expect(read).toBeGreaterThan(0);
});

test('an answer on the Pokédex goes under its label where larger text leaves it no room beside it', () => {
  // A species' entry cut off its facts (#2779).
  const declared = declaredIn('pokedex');

  expect(declared.get('.facts > div flex-wrap')).toBe('wrap');

  // A label as wide as the room kept for it leaves the answer just what it asks for, with a gap that no text closes.
  const kept = parseFloat(declared.get('.facts dt min-width') ?? '');
  const gap = parseFloat(declared.get('.facts > div gap')?.split(' ')[1] ?? '');

  expect(gap).toBeGreaterThan(0);
  expect(declared.get('.facts dd flex')).toMatch(new RegExp(`^1 1 max\\(100% - ${kept + gap}px, \\d+px\\)$`));
});

/** The selectors of `css` whose rules let a word too long for its box break, one under an `@media` block among them. */
function breakingSelectors(css: string) {
  const breaking = new Set<string>();

  postcss.parse(css).walkDecls('overflow-wrap', ({ parent, value }) => {
    if (parent instanceof Rule && value === 'anywhere') {
      parent.selectors.forEach((selector) => breaking.add(selector));
    }
  });

  return breaking;
}

test('the filters on the Search page are three to a row in the widest panel, each pressed anywhere on its card', () => {
  // One width keeps the rows even. A short filter leaves part of its card blank, which has to take a press too.
  const declared = declaredIn('search');
  const px = (value: string | undefined) => Number(value?.match(/^(\d+)px$/)?.[1]);
  const side = (selector: string) => px(declared.get(`${selector} padding`)?.split(' ')[1]);
  const [, least] =
    declared.get('.filters grid-template-columns')?.match(/^repeat\(auto-fill, minmax\(min\((\d+px),/) ?? [];
  const gap = px(declared.get('.filters gap'));
  const border = 1;
  const room =
    px(declared.get("body[data-page='search'] --content-w")) - 2 * (side('.builder') + side('.panel') + border);

  expect(Math.floor((room + gap) / (px(least) + gap))).toBe(3);
  expect(declared.get('.filters .saved .grip + button flex')).toBe('1');
});

test("a filter's words have the whole width of their card on a phone at 200% zoom", () => {
  // Beside its grip and its eye they were broken every letter or two (#3136).
  const narrow = narrowIn('search');

  expect(narrow.get('.filters .saved flex-wrap')).toBe('wrap');
  expect(narrow.get('.filters .saved .grip + button flex')).toBe('1 0 100%');
  expect(narrow.get('.filters .saved .grip + button order')).toBe('-1');
});

test("every box the Search page draws a filter's own words in breaks a word too long for it", () => {
  /*
   * A reader names and describes a filter as they like, a link included, and a word with no spaces sets the least width
   * the boxes around it can have, so one that cannot break makes the whole page wider than a phone (#1926). Only
   * `anywhere` lowers that width: `break-word` breaks the word but leaves the width asked for as it was.
   */
  const breaking = breakingSelectors(readFileSync(join(STYLES, 'search.css'), 'utf8'));
  const drawn = [
    '.filters button',
    '.naming .help',
    '.sending .pick .name',
    ".pill:not([data-kind='range']) .face",
    '.help code',
    '.broken code',
    '.results-head code',
  ];

  // Named rather than counted, so a failure says which box a long word would run out of.
  expect(drawn.filter((selector) => !breaking.has(selector))).toEqual([]);
});

test("whatever is said of a PGSharp filter below its name starts under the name, clear of the filter's switch", () => {
  // What it watches had no room on its left, which showed once it was too long to stay beside the name (#3089).
  const declared = declaredIn('pokedex');
  const px = (declaration: string) => Number(declared.get(declaration)?.match(/^(-?\d+)px$/)?.[1]);
  const switched = px('.feeds label input width') + px('.feeds label gap');
  const [, side] = declared.get('.feeds > li padding')?.split(' ') ?? [];

  expect(px('.feeds label margin-left')).toBe(-switched);
  expect(px('.feeds > li:has(> label) padding-left')).toBe(parseInt(side ?? '', 10) + switched);

  // Each of those lines is then where the row starts.
  const moved = /^\.feeds \.(?:watches|note|buttons) (?:margin|padding)/;

  expect([...declared.keys()].filter((one) => moved.test(one))).toEqual([]);
});

test("a PGSharp filter's buttons start at the left of its row on a phone at 200% zoom", () => {
  // Under the name, Rename ran 30px off a screen 160px wide with larger text (#3128).
  const narrow = narrowIn('pokedex');
  const px = (declaration: string) => parseInt(narrow.get(declaration) ?? '', 10);
  const moved = px('.feeds .buttons margin-left');

  expect(moved).toBeLessThan(0);
  expect(moved).toBe(px('.feeds > li padding-inline') - px('.feeds > li:has(> label) padding-left'));
});

test("every line of the Pokédex's PGSharp filters that says a filter's name or search breaks a long word", () => {
  // A long word broke in the name of the filter's own row, and ran out of the window in the lines around it (#2798).
  const breaking = breakingSelectors(readFileSync(join(STYLES, 'pokedex.css'), 'utf8'));
  const lines = ['.pgsharp p', '.feeds .name', '.feeds .note', '.feeds .deleted'];

  expect(lines.filter((selector) => !breaking.has(selector))).toEqual([]);
});

test("an event's name in the Calendar view has the date's room on a phone at 200% zoom, and breaks if it must", () => {
  // Beside the date it had 34px of the 180 such a phone lays the page out in, and most words are wider than that.
  const sheet = readFileSync(join(STYLES, 'events.css'), 'utf8');
  const columns: string[] = [];

  postcss.parse(sheet).walkDecls('grid-template-columns', ({ parent, value }) => {
    if ((parent as Rule).selector === '.agenda-day' && (parent?.parent as AtRule).params === '(width <= 280px)') {
      columns.push(value);
    }
  });

  expect(columns).toEqual(['minmax(0, 1fr)']);
  expect(breakingSelectors(sheet)).toContain('.agenda-name');
});

test('the number in an Events heading goes on after its last word on a phone at 200% zoom', () => {
  // Beside the label, it ran off the screen with larger text (#3096).
  const sheet = readFileSync(join(STYLES, 'events.css'), 'utf8');
  const shown: string[] = [];

  postcss.parse(sheet).walkDecls('display', ({ parent, value }) => {
    if ((parent as Rule).selector === 'h2.group .gname') {
      shown.push(`${(parent?.parent as AtRule).params ?? 'any width'}: ${value}`);
    }
  });

  // At any other width the two stand apart in the heading's row.
  expect(shown).toEqual(['any width: contents', '(width <= 280px): block']);
  expect(breakingSelectors(sheet)).toContain('h2.group .gname');
  expect(readFileSync(join(STYLES, 'pages', 'events-cards.tsx'), 'utf8')).toMatch(
    /<span class="gname">\s*\{label\} <span class="gcount">/,
  );
});

test('no page has a word or a button off the screen on a small phone at 200% zoom with larger text', () => {
  // The words that were wider than their boxes, which made the page wider than the screen (#3128).
  for (const [page, box] of [
    ['chrome', '.construction'],
    ['chrome', '.unloaded'],
    ['chrome', 'footer p'],
    ['events', '.card .body'],
    ['events', '.controls .refresh'],
    ['integrations', '.backup'],
    ['map', '#banner'],
    ['map', '.leaflet-control-attribution'],
    ['map', '.continent'],
    ['map', '.country'],
    ['map', '.route .event'],
    ['pokedex', '.dexhead h1'],
    ['search', '.label'],
    ['search', '.results-head > h2'],
    ['search', '.results .back'],
    ['search', '.sort-key'],
    ['search', '.group-fields'],
    ['search', '.sort-orders'],
    ['search', '.mon-detail .body'],
    ['search', '.mon-detail .buttons'],
  ] as const) {
    expect(breakingSelectors(readFileSync(join(STYLES, `${page}.css`), 'utf8')), box).toContain(box);
  }

  // What `index.html` says where no script loaded wears `.unloaded` too, and a rule for its id would outrank that one.
  expect(readFileSync(join(STYLES, 'chrome.css'), 'utf8')).not.toContain('#unstarted');

  // The results line up with the panels above them, which have less space at their sides there.
  expect(sidesIn('search', '.results')).toBe(8);
  expect(sidesIn('search', '.panel')).toBe(8);

  // The import password does not break, so it has to fit: each letter is 0.6 of its size wide, with text at 200%, in a
  // page of 160px less the padding and the 1px border at its sides.
  const share = Number(
    /^min\(1em, ([\d.]+)vw\)$/.exec(narrowIn('integrations').get('.backup code font-size') ?? '')?.[1],
  );

  const sides = 2 * (sidesIn('integrations', '.backup') + sidesIn('integrations', '.backup .body') + 1);

  expect(share * 0.6 * DEFAULT_BACKUP_PASSWORD.length * 2).toBeLessThan(100 * (1 - sides / 160));
});

test("the Map's list fits on a phone at 200% zoom", () => {
  const narrow = narrowIn('map');
  const [, right] = (narrow.get('.continent-items .country-items .route padding-inline') ?? '').split(' ');

  // Room for the longest word of a continent beside its number, with text at 200% (#3139).
  expect(sidesIn('map', '.continent')).toBeLessThanOrEqual(6);

  // The eye is drawn 6px into the padding, and its tap area reaches 7px on from inside its 1px border.
  expect(parseInt(right ?? '', 10)).toBeGreaterThanOrEqual(6 + 7 - 1);

  // A name's link is no wider than its text and leaves room for the marker, 8px wide, and the gap after it. Its words
  // break only where the buttons are on a line of their own, which wraps as well.
  expect(narrow.get('.route .name flex')).toBe('0 1 auto');
  expect(narrow.get('.continent-items .country-items .route column-gap')).toBe('4px');
  expect(narrow.get('.route .name max-width')).toBe(`calc(100% - ${8 + 4}px)`);
  expect(narrow.get('.route .name overflow-wrap')).toBe('break-word');
  expect(narrow.get('.route .end flex-wrap')).toBe('wrap');
});

test('a step on Organise has its button under its name on a phone too small for both on a line', () => {
  const small = new Map<string, string>();

  postcss.parse(readFileSync(join(STYLES, 'organise.css'), 'utf8')).walkAtRules('media', (media) => {
    // The names of the tags that the settings start with break inside a word beside it at 350px, and not at 360px.
    if (Number(/^\(width < (\d+)px\)$/.exec(media.params)?.[1]) >= 360) {
      media.walkDecls(({ parent, prop, value }) => void small.set(`${(parent as Rule).selector} ${prop}`, value));
    }
  });

  expect(small.get('.step grid-template-columns')).toBe('minmax(0, 1fr)');
  expect(small.get('.searches > ul grid-area')).toBe('auto');
});

test('the tags the Organise settings start with have room in their boxes at every width', () => {
  const at = new Map<string, string>();

  postcss.parse(readFileSync(join(STYLES, 'organise.css'), 'utf8')).walkDecls(({ parent, prop, value }) => {
    const rule = parent as Rule;
    const media = rule.parent?.type === 'atrule' ? (rule.parent as AtRule).params : 'any width';

    at.set(`${media}: ${rule.selector} ${prop}`, value);
  });

  // Two lists side by side leave too little for one until the page is at its full width (#3603).
  expect(declaredIn('organise').get("body[data-page='organise'] --content-w")).toBe('880px');
  expect(at.get('(width <= 880px): .rules grid-template-columns')).toBe('minmax(0, 1fr)');

  // On a small phone a name goes over its tag, and the three boxes for trades stay level under names of two lines.
  expect(at.get('(280px < width <= 400px): .rules tr display')).toBe('grid');
  expect(at.get('(280px < width <= 400px): .rules tbody th grid-column')).toBe('1 / -1');
  expect(at.get('any width: fieldset label justify-content')).toBe('space-between');
});

test("a card's × has a line of its own over the type on a phone at 200% zoom, where no picture is under it", () => {
  const declared = declaredIn('events');
  const under = parseInt(narrowIn('events').get('.card:not(:has(.thumb)) .body padding-top') ?? '', 10);

  expect(under).toBeGreaterThan(
    parseInt(declared.get('.dismiss top') ?? '', 10) + parseInt(declared.get('.dismiss height') ?? '', 10),
  );
});

test('the breaking check reads the one value that narrows a box', () => {
  expect(
    breakingSelectors(
      '.a, .b { overflow-wrap: anywhere } .c { overflow-wrap: break-word } @media print { .d { overflow-wrap: anywhere } }',
    ),
  ).toEqual(new Set(['.a', '.b', '.d']));
});

test.each([
  ['integrations', '.backup .body', '.backup .status:empty'],
  ['pokedex', '.controls', '.controls > p:empty'],
])('a line on %s that says how a press went costs no gap while it is empty', (page, column, line) => {
  // The line is drawn even while it is empty, for a screen reader, so its margin has to be as large as that gap.
  const declared = declaredIn(page);

  expect(declared.get(`${line} margin-top`)).toBe(`-${declared.get(`${column} gap`)}`);
});

test('a switch that only says what is on show is not filled as a button that does something is', () => {
  const events = declaredIn('events');
  const chrome = declaredIn('chrome');

  expect(events.get('.controls button background')).toBe('var(--accent)');

  for (const prop of ['background', 'color', 'box-shadow']) {
    const lit = events.get(`.viewtoggle button.active ${prop}`);

    expect(lit, prop).toBe(chrome.get(`.pane-tab[aria-selected='true'] ${prop}`));
  }
});

test('a mark a stylesheet draws is no part of a name, and is drawn by a browser that cannot be told so', () => {
  const marks: string[][] = [];

  for (const path of sources('.css')) {
    postcss.parse(readFileSync(path, 'utf8')).walkRules((rule) => {
      const drawn = rule.nodes.flatMap((node) => (node.type === 'decl' && node.prop === 'content' ? node.value : []));

      // Something to see, with no letter to read.
      if (/^'[^\p{Letter}]+'/u.test(drawn[0] ?? '')) {
        marks.push(drawn);
      }
    });
  }

  expect(marks.length).toBeGreaterThan(0);
  expect(marks).toEqual(marks.map(([mark]) => [mark, `${mark} / ''`]));
});

test('every box centred by `left: 50%` is given a width', () => {
  // One with none is only ever as wide as the half of its container to the right of its `left` (#1967).
  const sized = new Map<string, boolean>();

  for (const path of sources('.css')) {
    postcss.parse(readFileSync(path, 'utf8')).walkDecls('left', ({ parent, value }) => {
      if (parent instanceof Rule && value === '50%') {
        sized.set(
          parent.selector,
          parent.some((node) => node.type === 'decl' && node.prop === 'width'),
        );
      }
    });
  }

  expect(sized.size).toBeGreaterThan(0);
  expect([...sized].filter(([, width]) => !width)).toEqual([]);
});

/** Each way the Pokédex is coloured: the blue one and the shiny one's gold, in each theme. */
const DEXES = [
  { theme: 'light', dex: 'blue' },
  { theme: 'dark', dex: 'blue' },
  { theme: 'light', dex: 'gold' },
  { theme: 'dark', dex: 'gold' },
] as const;

/**
 * The custom properties `pokedex.css` sets, as one of `DEXES` has them. The dark values stand after the light ones they
 * replace and the gold after the blue, so reading the sheet in order leaves each at what the cascade gives it.
 */
function dexPalette({ theme, dex }: (typeof DEXES)[number]) {
  const palette = new Map<string, string>();

  postcss.parse(readFileSync(join(STYLES, 'pokedex.css'), 'utf8')).walkDecls(/^--/, (declaration) => {
    const { parent, prop, value } = declaration;
    const { selector } = (parent?.type === 'atrule' ? parent.parent : parent) as Rule;

    if ((theme === 'dark' || !inDark(declaration)) && (dex === 'gold' || !selector.includes('shiny'))) {
      palette.set(prop, value);
    }
  });

  return palette;
}

test.each(DEXES)(
  'the words of marking read at 4.5:1 over any tile, on the $dex Pokédex in the $theme theme',
  (shown) => {
    // The tiles scroll under it, so what it is drawn on has to be a solid colour of its own rather than glass.
    const palette = dexPalette(shown);
    const declared = declaredIn('pokedex');
    const drawn = (property: string) => colourOf(declared.get(property) ?? `missing ${property}`, palette);

    for (const [ink, ground] of [
      ['.marking color', '.marking background'],
      ['.round.done color', '.round.done background'],
    ] as const) {
      expect(contrast(drawn(ink), drawn(ground)), ground).toBeGreaterThanOrEqual(4.5);
    }
  },
);

test.each(DEXES)('the small words on the sky and on a tile read at 4.5:1 on the $dex Pokédex, $theme', (shown) => {
  const palette = dexPalette(shown);
  const declared = declaredIn('pokedex');

  // The sky stays put as the page scrolls, so any of its colours can be behind the words.
  const skies = palette.get('--sky')?.match(/#[\da-f]{6}/g) ?? [];

  expect(skies).toHaveLength(3);

  for (const sky of skies) {
    // The words, and what is drawn under them from the sky up.
    for (const [ink, ...grounds] of [
      ['footer a color'],
      ['.pgsharp a color'],
      [".sheet [role='group'] > h2 color"],
      ['.tile color', '.tile background'],
      ['.tile:hover color', '.tile:hover background'],
      ['.tile .forms color', '.tile:hover background', '.tile .forms background'],
      ['.ghost color', '.feeds > li background', '.feeds .ghost background'],
    ] as const) {
      const drawn = (property: string, behind: string) =>
        colourOf(declared.get(property) ?? `missing ${property}`, palette, behind);

      const under = grounds.reduce((behind, ground) => drawn(ground, behind), sky);

      expect(contrast(drawn(ink, under), under), `${ink} on ${sky}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test.each(DEXES)("a region's bar stands out from its card at 3:1 along its empty part, in $dex and $theme", (shown) => {
  const palette = dexPalette(shown);
  const declared = declaredIn('pokedex');
  const card = colourOf(declared.get('.regioncard background') ?? 'missing', palette);

  // By its fill in the dark theme, and by its edge in the light one, where the card is nearly as white.
  const [, edge] = /^0 0 0 1px (.+)$/.exec(declared.get('.regioncard .bar box-shadow') ?? '') ?? [];
  const drawn = shown.theme === 'dark' ? declared.get('.regioncard .bar background') : edge;

  expect(contrast(colourOf(drawn ?? 'missing', palette, card), card)).toBeGreaterThanOrEqual(3);
});

test('one rule draws the focus ring of every page but the Pokédex', () => {
  expect(declaredIn('theme').get(':focus-visible outline')).toBe('2px solid var(--track)');

  // A sheet with a whole ring of its own is how two buttons beside each other come to have different ones.
  const others = sources('.css')
    .map((path) => basename(path, '.css'))
    .filter((sheet) => sheet !== 'theme' && sheet !== 'pokedex');

  const own = others.flatMap((sheet) =>
    [...declaredIn(sheet)].filter(
      ([declaration, value]) => /:focus(-visible)? outline$/.test(declaration) && value !== 'none',
    ),
  );

  expect(own).toEqual([]);
});

test('the focus ring of what is pressed stands out from what it is drawn on in a contrast theme', () => {
  // `chrome.css` opts what is pressed out of the theme's colours, and so its ring, which would otherwise be the site's.
  const forced = forcedIn('chrome');
  const pressed = "#root :is([aria-pressed='true'], [aria-selected='true'])";

  expect(forced.get(`${pressed} forced-color-adjust`)).toBe('none');

  // A ring around the fill is on the page, where the fill's own text colour can be next to the page's.
  expect(forced.get(`${pressed} outline-color`)).toBe('CanvasText');

  // One inside the fill is on that, as the text is.
  const inside = Object.entries({ events: '.viewtoggle', pokedex: '.views' });

  for (const [page, group] of inside) {
    const offset = declaredIn(page).get(`${group} button:focus-visible outline-offset`);

    expect(parseFloat(offset ?? ''), group).toBeLessThan(0);
  }

  const groups = inside.map(([, group]) => group).join(', ');

  expect(forced.get(`#root :is(${groups}) > [aria-pressed='true'] outline-color`)).toBe('HighlightText');
});

test('everything the Pokédex draws has a focus ring, and every one is as wide', () => {
  const rings = [...declaredIn('pokedex')].filter(([declaration]) => declaration.endsWith(':focus-visible outline'));

  expect(rings.map(([declaration]) => declaration)).toContain(':where(.dexroot) :focus-visible outline');
  expect(rings.filter(([, value]) => !value.startsWith('3px solid '))).toEqual([]);
});

test.each(DEXES)('the focus ring has 3:1 on the sky of the $dex Pokédex in the $theme theme', (shown) => {
  const palette = dexPalette(shown);
  const [, ring = 'missing'] = (declaredIn('pokedex').get(':where(.dexroot) :focus-visible outline') ?? '').split(
    ' solid ',
  );

  for (const sky of palette.get('--sky')?.match(/#[\da-f]{6}/g) ?? []) {
    expect(contrast(colourOf(ring, palette), sky), sky).toBeGreaterThanOrEqual(3);
  }
});

test.each(DEXES)('the ring of a window is where it has 3:1, in $dex and $theme', (shown) => {
  const palette = dexPalette(shown);
  const declared = declaredIn('pokedex');

  // A sheet's is inside it, on the sky it shares with the page.
  expect(declared.get('.sheet:focus-visible outline-offset')).toBe('-3px');
  expect(declared.get('.sheet background')).toBe('var(--sky)');

  // An entry's is outside it, on the page dimmed behind it, and is no custom property, as the entry has its own: a
  // shiny tile turns it gold on the blue Pokédex too.
  const ring = colourOf(declared.get('.detail:focus-visible outline-color') ?? 'missing', new Map());

  expect(declared.get('.detail:focus-visible outline-offset')).toBe('0');

  for (const sky of palette.get('--sky')?.match(/#[\da-f]{6}/g) ?? []) {
    const dimmed = colourOf(declared.get('.detail::backdrop background') ?? 'missing', palette, sky);

    expect(contrast(ring, dimmed), sky).toBeGreaterThanOrEqual(3);
  }

  // On a phone the entry fills the screen, so its ring is a box over the entry and its own sky, from top to foot.
  const narrow = narrowIn('pokedex', 560);

  expect(narrow.get('.detail width')).toBe('100vw');
  expect(narrow.get('.detail:focus-visible::after position')).toBe('fixed');
  expect(narrow.get('.detail:focus-visible::after inset')).toBe('0');

  const [, over = 'missing'] = /^3px solid (.+)$/.exec(narrow.get('.detail:focus-visible::after border') ?? '') ?? [];
  const inside = colourOf(over, palette);

  for (const stop of ['--sky-top', '--sky-name', '--sky-row', '--sky-tabs', '--sky-foot']) {
    expect(contrast(inside, colourOf(`var(${stop})`, palette)), stop).toBeGreaterThanOrEqual(3);
  }
});

test.each(DEXES)('the ring on an arrow of an entry has 3:1 on the sky around it, in $dex and $theme', (shown) => {
  const palette = dexPalette(shown);
  const declared = declaredIn('pokedex');
  const rings = [...declared.keys()].filter((declaration) => declaration.includes(':focus-visible outline'));

  // The one for every button of the entry leaves them out of its weight with `:where`, so the arrows' after it wins.
  const shared = '.entry :where(button, a):focus-visible outline';

  expect(rings).toContain(shared);
  expect(rings.indexOf('.step:focus-visible outline-color')).toBeGreaterThan(rings.indexOf(shared));

  const ring = colourOf(declared.get('.step:focus-visible outline-color') ?? 'missing', palette);

  // How far down the paler half it reaches is most on a phone held sideways, with its 80px picture: from 23% to 82%.
  for (const share of [77, 18]) {
    const sky = colourOf(`color-mix(in srgb, var(--sky-top) ${share}%, var(--sky-name))`, palette);

    expect(contrast(ring, sky), sky).toBeGreaterThanOrEqual(3);
  }
});

test.each(DEXES)('the words of an entry read on its sky, its tiles and its counts, in $dex and $theme', (shown) => {
  const palette = dexPalette(shown);
  const declared = declaredIn('pokedex');
  const drawn = (value: string | undefined, behind?: string) => colourOf(value ?? 'missing', palette, behind);
  const words = drawn(declared.get('.detail color'));

  // The sky deepens to `--sky-row` by the foot of the name, which is large enough for 3:1.
  expect(contrast(words, drawn('var(--sky-name)'))).toBeGreaterThanOrEqual(3);

  for (const stop of ['--sky-row', '--sky-tabs', '--sky-foot']) {
    const sky = drawn(`var(${stop})`);
    const tile = drawn(declared.get('.case background'), sky);

    expect(contrast(words, sky), stop).toBeGreaterThanOrEqual(4.5);
    expect(contrast(drawn(declared.get('.case color')), tile), `a tile on ${stop}`).toBeGreaterThanOrEqual(4.5);

    // The counts are under the row of types, so below where the sky is at `--sky-row`.
    if (stop !== '--sky-row') {
      const box = drawn(declared.get('.counts background'), sky);

      expect(contrast(words, box), `the counts on ${stop}`).toBeGreaterThanOrEqual(4.5);
    }
  }

  // The arrows are halfway down the paler half, where 3:1 is what an icon needs.
  const halfway = drawn('color-mix(in srgb, var(--sky-top) 50%, var(--sky-name))');

  expect(contrast(drawn(declared.get('.step color')), halfway)).toBeGreaterThanOrEqual(3);
});

test('every button and box on the Pokédex has an edge in a contrast theme', () => {
  /*
   * A fill and a shadow are all that mark most of them, and such a theme takes both away. So one with no border of its
   * own is given one there, by a rule below its own, whose `border: 0` would otherwise win.
   */
  const bare = new Set<string>();

  postcss.parse(readFileSync(join(STYLES, 'pokedex.css'), 'utf8')).walkDecls('border', ({ parent, value }) => {
    const { selectors } = (parent?.type === 'atrule' ? parent.parent : parent) as Rule;

    for (const selector of selectors) {
      bare[value === '0' ? 'add' : 'delete'](selector);
    }
  });

  // The counts at the top have no fill or shadow to lose.
  expect([...bare]).toEqual(['.dexhead .stats button']);
});

test('whether the switch of a Pokédex entry is on is drawn by more than its colour', () => {
  // By which end of its track the knob is at.
  const declared = declaredIn('pokedex');
  const off = parseFloat(declared.get('.switch .knob margin-left') ?? '');
  const on = parseFloat(declared.get(".switch[aria-checked='true'] .knob margin-left") ?? '');

  expect(on - off).toBeGreaterThanOrEqual(20);
});

test('the number on the bell starts at the middle of it at every width, so the bell stays in sight', () => {
  const placed: string[] = [];

  postcss.parse(readFileSync(join(STYLES, 'nav.css'), 'utf8')).walkDecls(/^(left|right|inset.*)$/, (declaration) => {
    if ((declaration.parent as Rule).selector === '.notices-count') {
      placed.push(`${declaration.prop}: ${declaration.value}`);
    }
  });

  // From the button's own edge it would move over the bell where a narrow window has less space beside it.
  expect(placed).toEqual(['left: 50%']);
});

test('the dot on the phone button says that a phone is connected by more than its colour', () => {
  const declared = declaredIn('nav');

  expect(declared.get('.phone-held::after content')).toBe("''");
  expect(declared.get('.phone-held::after border')).toBe('solid var(--panel)');

  // Such a theme draws a border in its own text colour, which can be close to the dot's.
  expect(forcedIn('nav').get('.phone-held::after border-color')).toBe('Canvas');
});

test('the Pokédex region list says what is open and how much is registered in a contrast theme', () => {
  // Such a theme draws every border in its own colour and takes every fill that is not one of its own.
  const forced = forcedIn('pokedex');

  // The open region's edge is as wide as ever, and the rest's narrower than that.
  expect(declaredIn('pokedex').get('.regioncard border')).toMatch(/^4px /);
  expect(forced.get(".regioncard:not([aria-current='true']) border-width")).toBe('1px');

  // The bar's outline is what the part filled is out of.
  expect(forced.get('.regioncard .bar border')).toBe('1px solid');
  expect(forced.get('.regioncard .bar span background')).toBe('ButtonText');
});

test('Done is at the right of every sheet on the Pokédex, a count beside it or not', () => {
  expect(declaredIn('pokedex').get('.controls .meta justify-content')).toBe('flex-end');
});

test("the Map's list marks the selected row alone, and which kind each entry is, in a contrast theme", () => {
  // Such a theme draws a clear border in the colour of its text, and takes every fill that is not one of its own.
  const forced = forcedIn('map');

  expect(declaredIn('map').get('.route border-left')).toBe('3px solid transparent');
  expect(forced.get('.route border-left-color')).toBe('Canvas');
  expect(forced.get('.route.active border-left-color')).toBe('Highlight');

  for (const marker of ['.route', '.route.waypoint', '.route:has(.eventline)']) {
    expect(forced.get(`${marker}::before background`), marker).toBe('CanvasText');
  }
});

test('a list on Battle is as tall as a text box is', () => {
  const declared = declaredIn('battle');
  const line = declaredIn('theme').get('body line-height');
  const [padding = NaN, border = NaN] = ['padding', 'border'].map((side) =>
    parseInt(declared.get(`:where(.battle) :is(input, select) ${side}`) ?? '', 10),
  );

  // A box comes to this by itself, and a list does not, as a browser draws it with a line height of its own.
  expect(declared.get(':where(.battle) select height')).toBe(`calc(${line}em + ${2 * (padding + border)}px)`);
});

test('a box that is off on Battle is as faint as Stop is, in a browser that would leave it as it was', () => {
  const declared = declaredIn('battle');

  expect(declared.get(':where(.battle) :is(input, select):disabled opacity')).toBe('0.5');
  expect(declared.get(".ghost[aria-disabled='true'] opacity")).toBe('0.5');
});

test('Battle says how much is left in a contrast theme', () => {
  // Such a theme takes every fill that is not one of its own, so a shield that is left looked used (#2731).
  const forced = forcedIn('battle');

  expect(forced.get('.shields i.on background')).toBe('CanvasText');
  expect(forced.get('.balls i.on background')).toBe('CanvasText');
  expect(forced.get('.hp span background')).toBe('CanvasText');

  // The bar's outline is what the part filled is out of.
  expect(forced.get('.hp border')).toBe('1px solid');
});

test("the bars in a Pokémon's details on Search say how full each is in a contrast theme", () => {
  const forced = forcedIn('search');

  // The outline is what the part filled is out of, as on Battle. A full bar has a colour of its own to take off.
  expect(forced.get('.mon-detail .track border')).toBe('1px solid');
  expect(forced.get('.mon-detail .fill background')).toBe('CanvasText');
  expect(forced.get('.mon-detail .track.full .fill background')).toBe('CanvasText');
});

test('the bars on Organise and Search for work under way say how far along it is in a contrast theme', () => {
  const forced = forcedIn('chrome');

  // The outline is what the part filled is out of, and each browser draws that part by a name of its own.
  expect(forced.get('progress border')).toBe('1px solid');
  expect(forced.get('progress::-webkit-progress-value background')).toBe('CanvasText');
  expect(forced.get('progress::-moz-progress-bar background')).toBe('CanvasText');
});

test('Tracks marks today and a new event, and Search a lucky Pokémon, in a contrast theme', () => {
  const events = forcedIn('events');

  expect(events.get('.track-today background')).toBe('CanvasText');
  expect(events.get('.bar.new:not(.dismissed, :focus-visible) outline')).toBe('2px solid');
  expect(forcedIn('search').get('.mon.lucky .portrait outline')).toBe('2px solid');
});

test('the sides of the results on Search have no line down them in a contrast theme', () => {
  expect(declaredIn('search').get('.results border-inline')).toBe('1px solid transparent');
  expect(forcedIn('search').get('.results border-color')).toBe('Canvas');
});

test('Copy and Send on Search are in the grey of a contrast theme while they are off', () => {
  const forced = forcedIn('search');

  for (const off of [".output button.copy[aria-disabled='true']", ".sending button.confirm[aria-disabled='true']"]) {
    expect(forced.get(`${off} color`), off).toBe('GrayText');
    expect(forced.get(`${off} border-color`), off).toBe('GrayText');
  }
});

test('the words of the Pokédex region list keep clear of the starters and of each other, however large', () => {
  const declared = declaredIn('pokedex');

  // The starters have what the words leave of the card. A panel laid over it would have a long name running onto it.
  expect(declared.get('.regioncard .words min-width')).toBe('min-content');
  expect(declared.has('.regioncard .art position')).toBe(false);
  expect(declared.get('.listhead flex-wrap')).toBe('wrap');
});

/**
 * The sheets under `src/` that `main.tsx` imports, resolved to paths. Only relative specifiers are this check's: a
 * package's sheet — `leaflet/dist/leaflet.css` — lives outside `src/` and is no file the walk would find.
 */
function importedSheets(source: string) {
  return new Set(
    [...source.matchAll(/^import\s+['"](\.{1,2}\/[^'"]+\.css)['"];?$/gm)].map(([, spec]) => join(STYLES, spec ?? '')),
  );
}

test('every stylesheet under src/ is imported from main.tsx', () => {
  /*
   * The half of "every sheet is imported from the entry" that `scripts/assemble.mts` cannot see. A sheet imported from
   * a page reaches `dist/src/` and is caught there as one no document links; a sheet nothing imports never enters
   * esbuild's graph, never reaches `dist/`, and leaves its page unstyled with the build and every check above green —
   * those walk `src/`, so they check a forgotten sheet's scoping as carefully as a loaded one's.
   */
  const imported = importedSheets(readFileSync(join(STYLES, 'main.tsx'), 'utf8'));
  const missing = sources('.css')
    .filter((sheet) => !imported.has(sheet))
    .map((sheet) => `${sheet.slice(ROOT.length + 1)} is not imported from src/main.tsx`);

  // Named rather than counted, so a failure says which sheet is never loaded.
  expect(missing.sort()).toEqual([]);

  // And that the imports were read at all, rather than a pattern matching nothing against a walk that found nothing.
  expect(imported.size).toBeGreaterThan(0);
});

test('the import check reads relative sheets and nothing else', () => {
  const imported = importedSheets(
    [
      "import './theme.css';",
      'import "./nested/page.css"',
      "import 'leaflet/dist/leaflet.css';",
      "import { byId } from './dom.js';",
      "// import './commented.css';",
    ].join('\n'),
  );

  expect(imported).toEqual(new Set([join(STYLES, 'theme.css'), join(STYLES, 'nested/page.css')]));
});

/**
 * `#rgb`, `#rrggbb` or `rgb(r g b)` as lower-case `#rrggbb`, so `#fff` in one file and `#ffffff` in another compare
 * equal. A colour that lets some of what is behind it through has no such form, and comes out as one that equals none.
 */
function hex(colour: string) {
  const solid = /^rgb\((\d+) (\d+) (\d+)\)$/.exec(colour);

  if (solid) {
    return joined(solid.slice(1).map(Number));
  }

  const digits = colour.trim().toLowerCase().replace(/^#/, '');

  return `#${digits.length === 3 ? [...digits].map((digit) => digit + digit).join('') : digits}`;
}

/** Whether a rule or a declaration sits under the `prefers-color-scheme: dark` query, however deep. */
function inDark({ parent }: Node): boolean {
  return (
    parent !== undefined &&
    ((parent.type === 'atrule' && /prefers-color-scheme:\s*dark/.test((parent as AtRule).params)) || inDark(parent))
  );
}

/**
 * The custom properties `theme.css` sets on `on`, in the light palette and in the dark one: a rule for it at the top
 * level is light, one under the `prefers-color-scheme: dark` query is dark, and one anywhere else is neither.
 */
function palettes(css: string, on = ':root') {
  const light = new Map<string, string>();
  const dark = new Map<string, string>();

  postcss.parse(css).walkRules((rule) => {
    if (!rule.selectors.includes(on)) {
      return;
    }

    const into = rule.parent?.type === 'root' ? light : inDark(rule) ? dark : null;

    for (const node of rule.nodes) {
      if (into !== null && node.type === 'decl' && node.prop.startsWith('--')) {
        into.set(node.prop, node.value.trim());
      }
    }
  });

  return { light, dark };
}

test('the map keeps every colour of the light theme in the dark one, as its tiles are light in both', () => {
  const css = readFileSync(join(STYLES, 'theme.css'), 'utf8');
  const map = palettes(css, '#map');

  expect(map.light).toEqual(palettes(css).light);
  expect(map.dark.size).toBe(0);
});

test("nothing in Leaflet's own stylesheet moves or fades for a reader who asked for less movement", () => {
  // The Map zoomed in steps all the same (#2708).
  const timed = new Set<string>();
  const still = new Map<string, string>();

  postcss.parse(readFileSync(join(ROOT, 'node_modules/leaflet/dist/leaflet.css'), 'utf8')).walkDecls((decl) => {
    if (decl.prop === 'transition' && decl.value !== 'none') {
      (decl.parent as Rule).selectors.forEach((selector) => timed.add(selector));
    }
  });

  postcss.parse(readFileSync(join(STYLES, 'map.css'), 'utf8')).walkAtRules('media', (media) => {
    if (media.params === '(prefers-reduced-motion: reduce)') {
      media.walkDecls(({ parent, prop, value }) =>
        (parent as Rule).selectors.forEach((selector) => still.set(`${selector} ${prop}`, value)),
      );
    }
  });

  expect(timed.size).toBeGreaterThan(0);
  expect([...timed].filter((selector) => still.get(`${selector} transition`) !== 'none')).toEqual([]);

  // A tile's fade is Leaflet's script's, which writes it on the tile.
  expect(still.has('.leaflet-tile opacity')).toBe(true);
});

test('a ticked box is one colour on every page but the Pokédex, which has a palette of its own', () => {
  const set: string[] = [];

  for (const sheet of sources('.css')) {
    postcss.parse(readFileSync(sheet, 'utf8')).walkDecls('accent-color', ({ parent, value }) => {
      set.push(`${sheet.slice(STYLES.length + 1)} ${(parent as Rule).selector}: ${value}`);
    });
  }

  expect(set.filter((one) => !one.startsWith('pokedex.css '))).toEqual(['theme.css :root,\n#map: var(--track)']);
});

test('every copy of a theme colour outside the stylesheets matches the token it copies', () => {
  /*
   * The browser chrome, the installed app and the tab icon are painted from files that cannot read a custom property —
   * a `<meta>`, a JSON manifest and an SVG a browser renders on its own — so each carries the colour by hand. Retuning
   * `theme.css` would leave every one of them on the old value with the build green, and `scripts/build-icons.mts`
   * paints the maskable icon's plate from `background_color`, so the installed icon would drift with it.
   */
  const { light, dark } = palettes(readFileSync(join(STYLES, 'theme.css'), 'utf8'));
  const token = (palette: Map<string, string>, name: string) => hex(palette.get(name) ?? `missing ${name}`);

  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const themeColor = (scheme: string) =>
    new RegExp(`<meta name="theme-color" content="([^"]+)" media="\\(prefers-color-scheme: ${scheme}\\)"`).exec(
      html,
    )?.[1];

  expect({ light: themeColor('light'), dark: themeColor('dark') }).toEqual({
    light: token(light, '--panel'),
    dark: token(dark, '--panel'),
  });

  const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8')) as Record<string, string>;

  expect({ background: manifest['background_color'], theme: manifest['theme_color'] }).toEqual({
    background: token(light, '--bg'),
    theme: token(light, '--panel'),
  });

  /*
   * The favicon's colours as a set rather than element by element: the red half is `--accent`, the band, the button's
   * outline and the light rim are `--text`, and the dark rim is the dark `--text`. The ball's white is the ball's own
   * rather than a token's, so it is named as a literal.
   */
  const svg = readFileSync(join(ROOT, 'favicon.svg'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const painted = new Set([...svg.matchAll(/#(?:[\da-f]{6}|[\da-f]{3})\b/gi)].map(([colour]) => hex(colour)));

  expect(painted).toEqual(
    new Set([token(light, '--accent'), token(light, '--text'), token(dark, '--text'), '#ffffff']),
  );
});

test('the results picture is in the light theme’s colours, its marks inked as the page’s cards have them', () => {
  const { light } = palettes(readFileSync(join(STYLES, 'theme.css'), 'utf8'));
  const declared = declaredIn('search');
  const { marks, lucky, ...tokens } = COLOURS;

  expect(tokens).toEqual(Object.fromEntries(Object.keys(tokens).map((name) => [name, light.get(`--${name}`)])));
  expect(marks).toEqual(
    Object.fromEntries(Object.keys(marks).map((kind) => [kind, declared.get(`.mon .overlay.${kind} color`)])),
  );
  expect(lucky).toEqual(declared.get('.mon.lucky .portrait background')?.match(/#[\da-f]+|rgb\([^)]+\)/g));
});

test('a background’s art is drawn whole across on Search’s cards, as much of it as on the results picture', () => {
  // The stage is about twice as wide as it is tall, so art that filled it would show only half of a square picture.
  const declared = declaredIn('search');
  const [, past] = /^0 -(\d+)%$/.exec(declared.get('.mon .stage.art .portrait::before inset') ?? '') ?? [];

  // The portrait it lies behind is square, and it reaches `past` each side of that.
  expect(declared.get('.mon .portrait aspect-ratio')).toBe('1');
  expect(100 / (100 + 2 * Number(past))).toBe(ART_SHOWN);
  expect(declared.get('.mon .stage.art background')).toBeUndefined();
});

/** The red, green and blue of `#rrggbb`. */
const channels = (colour: string) => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));

/** `channels` back as `#rrggbb`, each held to what a screen can draw. */
const joined = (parts: readonly number[]) =>
  `#${parts.map((part) => Math.min(255, Math.round(part)).toString(16).padStart(2, '0')).join('')}`;

/**
 * The colour `value` paints under `palette`, followed through each custom property and each mix of two it names. One
 * that lets some of what is behind it through is drawn over `behind`, where that is given, and one laid over another as
 * a gradient of itself is drawn over that other.
 */
function colourOf(value: string, palette: Map<string, string>, behind?: string): string {
  const [, laid, below] = /^linear-gradient\((.+), \1\) (.+)$/.exec(value) ?? [];

  if (laid !== undefined && below !== undefined) {
    return colourOf(laid, palette, colourOf(below, palette, behind));
  }

  const [, tint, strength] = /^(rgb\(.+) \/ ([\d.]+)%\)$/.exec(value) ?? [];

  if (behind !== undefined && tint !== undefined) {
    return colourOf(`color-mix(in srgb, ${tint}) ${strength}%, ${behind})`, palette);
  }

  const [, one, share, other] = /^color-mix\(in srgb, (.+) ([\d.]+)%, (.+)\)$/.exec(value) ?? [];

  if (one !== undefined && other !== undefined) {
    const [from, to] = [channels(colourOf(other, palette, behind)), channels(colourOf(one, palette, behind))];

    return joined(from.map((channel, at) => channel + (((to[at] ?? NaN) - channel) * Number(share)) / 100));
  }

  const name = /^var\((--[\w-]+)\)$/.exec(value)?.[1];

  return name === undefined ? hex(value) : colourOf(palette.get(name) ?? `missing ${name}`, palette, behind);
}

test.each(['light', 'dark'] as const)('the words in an empty box read at 4.5:1 in the %s theme', (theme) => {
  // Left to the browser they are a grey of its own, as light as 2.2:1 in Safari's engine, and Firefox fades them.
  const declared = declaredIn('theme');
  const palette = palettes(readFileSync(join(STYLES, 'theme.css'), 'utf8'))[theme];

  expect(declared.get('::placeholder opacity')).toBe('1');

  for (const ground of ['--bg', '--panel']) {
    const ratio = contrast(
      colourOf(declared.get('::placeholder color') ?? '', palette),
      colourOf(`var(${ground})`, palette),
    );

    expect(ratio, ground).toBeGreaterThanOrEqual(4.5);
  }
});

test.each(['light', 'dark'] as const)('the edge of every box is at 3:1 in the %s theme', (theme) => {
  const palette = palettes(readFileSync(join(STYLES, 'theme.css'), 'utf8'))[theme];
  const boxes: string[] = [];

  for (const ground of ['--panel', '--bg']) {
    const ratio = contrast(colourOf('var(--box-edge)', palette), colourOf(`var(${ground})`, palette));

    expect(ratio, ground).toBeGreaterThanOrEqual(3);
  }

  for (const page of ['theme', 'chrome', 'nav', 'events', 'map', 'search', 'organise', 'battle', 'integrations']) {
    for (const [what, value] of declaredIn(page)) {
      const box = /^(.*(?:\b(?:input|select|textarea)\b[^ ]*|\.field|\.typed|\.pills)) border$/.exec(what)?.[1];

      // The boxes in a pill have an edge in the colour of the pill, and the Search box's own frame is round its field.
      if (box !== undefined && !box.startsWith('.pill ') && value !== '0') {
        boxes.push(box);
        expect(value, box).toBe('1px solid var(--box-edge)');
      }
    }
  }

  expect(boxes.length).toBeGreaterThanOrEqual(10);
});

test.each(['light', 'dark'] as const)('the green words for what worked read at 4.5:1 in the %s theme', (theme) => {
  const palette = palettes(readFileSync(join(STYLES, 'theme.css'), 'utf8'))[theme];
  const words = [
    { sheet: 'integrations', says: '.backup .status.ok', on: '.backup .body' },
    { sheet: 'chrome', says: '#root .worked', on: '#root .worked' },
    { sheet: 'organise', says: '.copy.used', on: '.copy' },
    { sheet: 'search', says: '.sending .pick.added .note', on: '.modal', from: 'chrome' },
  ];

  for (const { sheet, says, on, from = sheet } of words) {
    const text = declaredIn(sheet).get(`${says} color`) ?? '';
    const ground = declaredIn(from).get(`${on} background`) ?? '';

    expect(contrast(colourOf(text, palette), colourOf(ground, palette)), says).toBeGreaterThanOrEqual(4.5);
  }
});

/** `#rrggbb` as `filter: brightness()` draws it. */
const brightened = (colour: string, by: number) => joined(channels(colour).map((channel) => channel * by));

/** The fills a button or a mark is drawn in with words on it. */
const FILLS = ['var(--accent)', 'var(--track)'];

test.each(['light', 'dark'] as const)('the accent and the text on a fill read at 4.5:1 in the %s theme', (theme) => {
  /*
   * The accent is one red both to read, as words on the page, on a panel and on its own pale tint, and to read words
   * on, as the fill of a button. The blue of `--track` is a link's colour, and is weighed as a fill wherever a sheet
   * puts words on it. A hover that brightens the button takes white closer to it, and one that mixes another colour in
   * may too, so a fill is weighed that way as well.
   */
  const palette = palettes(readFileSync(join(STYLES, 'theme.css'), 'utf8'))[theme];
  const faint: string[] = [];
  const hovered = new Set<string>();

  const weigh = (what: string, text: string, ground: string) => {
    const ratio = contrast(text, ground);

    if (!(ratio >= 4.5)) {
      faint.push(`${what}: ${ratio.toFixed(2)}`);
    }
  };

  for (const ground of ['--panel', '--bg', '--accent-soft']) {
    weigh(`--accent on ${ground}`, colourOf('var(--accent)', palette), colourOf(`var(${ground})`, palette));
  }

  for (const ground of ['--panel', '--bg']) {
    weigh(`--track on ${ground}`, colourOf('var(--track)', palette), colourOf(`var(${ground})`, palette));
  }

  for (const sheet of sources('.css')) {
    const root = postcss.parse(readFileSync(sheet, 'utf8'));
    const hovers: { of: string; by: number; ground: string | undefined }[] = [];

    const valueOf = ({ nodes }: Rule, prop: string) =>
      nodes.find((node): node is Declaration => node.type === 'decl' && node.prop === prop)?.value;

    root.walkRules(/:hover/, (rule) => {
      const by = Number(/^brightness\(([\d.]+)\)$/.exec(valueOf(rule, 'filter') ?? '')?.[1] ?? 1);

      for (const selector of rule.selectors) {
        // Of the element itself, not of one it is inside.
        const of = /^(.+):hover(?::not\(.*\))?$/.exec(selector)?.[1];

        if (of !== undefined) {
          hovers.push({ of, by, ground: valueOf(rule, 'background') });
        }
      }
    });

    root.walkRules((rule) => {
      const [text, ground] = [valueOf(rule, 'color'), valueOf(rule, 'background')];

      // A stripe or a line filled with it carries no text.
      if (ground === undefined || !FILLS.includes(ground) || text === undefined) {
        return;
      }

      const ink = colourOf(text, palette);

      for (const selector of rule.selectors) {
        const name = `${sheet.slice(ROOT.length + 1)} ${selector}`;

        weigh(name, ink, colourOf(ground, palette));

        // The hover may name the element more loosely than its fill does, as `.b:hover` does after `.a .b`.
        for (const hover of hovers.filter(({ of }) => ` ${selector}`.endsWith(` ${of}`))) {
          const under = colourOf(hover.ground ?? ground, palette);

          hovered.add(ground);
          weigh(`${name}, hovered`, brightened(ink, hover.by), brightened(under, hover.by));
        }
      }
    });
  }

  expect(faint).toEqual([]);

  // And that the red buttons were read, and a hover of one with them.
  expect([...hovered]).toContain('var(--accent)');
});

/**
 * The colour the Events sheet gives each event type, by the selector of the rule that does, and `--track`, which a type
 * with no rule falls back to. With them, the sheet and the palette it is drawn in.
 *
 * The dark values stand after the light ones they replace, so reading the sheet in order leaves each property at what
 * the cascade gives it in dark, and a type given no dark colour at its light one. Light passes over them.
 */
function eventTypes(theme: 'light' | 'dark') {
  const palette = palettes(readFileSync(join(STYLES, 'theme.css'), 'utf8'))[theme];
  const sheet = postcss.parse(readFileSync(join(STYLES, 'events.css'), 'utf8'));
  const fills = new Map([['no type', 'var(--track)']]);

  sheet.walkDecls(/^--/, (declaration) => {
    const { parent, prop, value } = declaration;

    if (theme === 'light' && inDark(declaration)) {
      return;
    }

    if (prop === '--type-color') {
      fills.set((parent as Rule).selector, value);
    } else {
      palette.set(prop, value);
    }
  });

  return { palette, sheet, fills };
}

test.each(['light', 'dark'] as const)('the text on an event type reads at 4.5:1 in the %s theme', (theme) => {
  /*
   * The dark palette is pale where the light one is deep, so a text colour that reads on one can vanish on the other,
   * as white does on the dark one, and a bar's text is all the Tracks view has to name an event by. Weighed on every
   * type the sheet colours, so one the feed adds later is held to it too.
   */
  const { palette, sheet, fills } = eventTypes(theme);
  const texts: string[] = [];
  const faint: string[] = [];

  sheet.walkDecls('color', ({ parent, value }) => {
    const { selector } = parent as Rule;

    if (selector === '.card .badge' || selector === '.bar') {
      texts.push(selector);

      for (const [type, fill] of fills) {
        const ratio = contrast(colourOf(value, palette), colourOf(fill, palette));

        // Not `ratio < 4.5`, which a colour that could not be read, and so a ratio of NaN, would pass.
        if (!(ratio >= 4.5)) {
          faint.push(`${selector} on ${type}: ${ratio.toFixed(2)}`);
        }
      }
    }
  });

  expect(faint).toEqual([]);

  // And that both were read, and the palette with them, rather than a walk that found nothing to weigh.
  expect(texts).toEqual(['.card .badge', '.bar']);
  expect(fills.size).toBeGreaterThan(1);
});

test.each(['light', 'dark'] as const)('the words of a chip that is off read at 4.5:1 in the %s theme', (theme) => {
  const { palette } = eventTypes(theme);
  const declared = declaredIn('events');

  // It would fade the words with the chip.
  expect(declared.has('.chip.off opacity')).toBe(false);
  expect(declared.get('.chip.off background')).toBe('none');

  for (const chip of ['.chip.off', '.chip.off:hover']) {
    const words = colourOf(declared.get(`${chip} color`) ?? '', palette);

    expect(contrast(words, colourOf('var(--panel)', palette)), chip).toBeGreaterThanOrEqual(4.5);
  }
});

test.each(['light', 'dark'] as const)('the words of an event gone by read at 4.5:1 in the %s theme', (theme) => {
  const { palette, fills } = eventTypes(theme);
  const declared = declaredIn('events');

  const ratioOf = (says: string, ground: string) =>
    contrast(colourOf(declared.get(`${says} color`) ?? '', palette), ground);

  for (const gone of ['ended', 'dismissed']) {
    expect(ratioOf(`.agenda-row.${gone}`, colourOf('var(--panel)', palette)), gone).toBeGreaterThanOrEqual(4.5);
    expect(ratioOf(`.bar.${gone} .beside`, colourOf('var(--bg)', palette)), gone).toBeGreaterThanOrEqual(4.5);

    // It would fade the words with the colour they are on or beside.
    expect(['.agenda-row', '.bar'].filter((box) => declared.has(`${box}.${gone} opacity`))).toEqual([]);

    for (const [type, fill] of fills) {
      const dimmed = declared.get(`.bar.${gone} --bar-fill`)?.replace('var(--type-color, var(--track))', fill) ?? '';
      const hovered =
        declared.get('.bar:hover background')?.replace('var(--bar-fill)', colourOf(dimmed, palette)) ?? '';

      for (const ground of [dimmed, hovered]) {
        expect(ratioOf(`.bar.${gone}`, colourOf(ground, palette)), `${gone}, ${type}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

test.each(['light', 'dark'] as const)('the words on a card gone by read at 4.5:1 in the %s theme', (theme) => {
  const { palette, fills } = eventTypes(theme);
  const declared = declaredIn('events');
  const card = '.card:is(.ended, .dismissed)';

  const ratioOf = (says: string, ground = declared.get(`${card} background`)) =>
    contrast(colourOf(declared.get(`${says} color`) ?? '', palette), colourOf(ground ?? '', palette));

  // It would fade the words with the card they are on.
  expect([card, '.card.ended', '.card.dismissed'].filter((box) => declared.has(`${box} opacity`))).toEqual([]);

  // The name and the dates have no colour of their own, so they take the card's.
  expect(['.card h3', '.card .when'].filter((says) => declared.has(`${says} color`))).toEqual([]);
  expect(ratioOf(card)).toBeGreaterThanOrEqual(4.5);

  expect(ratioOf('.card .rel')).toBeGreaterThanOrEqual(4.5);

  for (const [type, fill] of fills) {
    const dimmed = declared.get(`${card} .badge background`)?.replace('var(--type-color, var(--track))', fill);

    expect(ratioOf(`${card} .badge`, dimmed), type).toBeGreaterThanOrEqual(4.5);
  }
});

test('an event gone by is in the grey of a contrast theme, which takes off the colours that dim it', () => {
  const forced = forcedIn('events');

  for (const says of [
    '.agenda-row',
    '.agenda-row .agenda-when',
    '.bar',
    '.bar .beside',
    '.card',
    '.card .badge',
    '.card .rel',
  ]) {
    const gone = says.replace(/^[^ ]+/, '$&:is(.ended, .dismissed)');

    expect(forced.get(`${gone} color`), gone).toBe('GrayText');
  }
});

test.each(['light', 'dark'] as const)('the words of what is hidden read at 4.5:1 in the %s theme', (theme) => {
  const palette = palettes(readFileSync(join(STYLES, 'theme.css'), 'utf8'))[theme];
  const [map, search] = [declaredIn('map'), declaredIn('search')];

  const ratioOf = (words: string | undefined, ground: string | undefined) =>
    contrast(colourOf(words ?? '', palette), colourOf(ground ?? '', palette));

  // It would fade the words with the row or the card they are on.
  expect(['.route.faded', '.route.faded:not(.active)'].filter((row) => map.has(`${row} opacity`))).toEqual([]);
  expect(search.has('.filters .saved.hidden opacity')).toBe(false);

  const name = map.get('.route.faded:not(.active) color');

  for (const ground of ['var(--panel)', map.get('.route:hover background')]) {
    expect(ratioOf(name, ground), ground).toBeGreaterThanOrEqual(4.5);
    expect(ratioOf(map.get('.route .meta color'), ground), ground).toBeGreaterThanOrEqual(4.5);
  }

  // A selected row's name and distance take the page's text colour, as the grey is too faint on its ground.
  expect(map.has('.route.active color')).toBe(false);
  expect(map.get('.route.active .meta color')).toBe('inherit');
  expect(ratioOf('var(--text)', map.get('.route.active background'))).toBeGreaterThanOrEqual(4.5);

  const event = '.route.faded .event';

  expect(ratioOf(map.get(`${event} color`), map.get(`${event} background`))).toBeGreaterThanOrEqual(4.5);

  const card = search.get('.filters .saved background');
  const filter = ".filters .saved.hidden:not(:hover, :has([aria-current='true'])) button";

  expect(ratioOf(search.get(`${filter} color`), card)).toBeGreaterThanOrEqual(4.5);
  expect(ratioOf(search.get('.filters button .note color'), card)).toBeGreaterThanOrEqual(4.5);
});

test('what is hidden is in the grey of a contrast theme, which takes off the colour that dims it', () => {
  expect(forcedIn('map').get('.route.faded :is(.name, .meta, .event) color')).toBe('GrayText');

  for (const words of ['button:not([class])', '.note']) {
    expect(forcedIn('search').get(`.filters .saved.hidden ${words} color`), words).toBe('GrayText');
  }
});

test.each(['light', 'dark'] as const)('the number beside a group reads at 4.5:1 in the %s theme', (theme) => {
  /*
   * It is drawn in the colour of the heading or button it is on, and Upcoming's and a country's grey is only just over
   * 4.5:1 before any `opacity`. A button changes colour and ground with the pointer over it, so it is weighed that way
   * as well.
   */
  const palette = palettes(readFileSync(join(STYLES, 'theme.css'), 'utf8'))[theme];
  const groups = [
    { sheet: 'events.css', number: 'h2.group .gcount', on: 'h2.group', ground: '--bg' },
    { sheet: 'events.css', number: 'h2.group .gcount', on: 'h2.group.group-active', ground: '--bg' },
    { sheet: 'map.css', number: '.continent .gcount', on: '.continent', ground: '--panel' },
    { sheet: 'map.css', number: '.continent .gcount', on: '.continent:hover', ground: '--bg' },
    { sheet: 'map.css', number: '.country .gcount', on: '.country', ground: '--panel' },
    { sheet: 'map.css', number: '.country .gcount', on: '.country:hover', ground: '--bg' },
  ];

  for (const { sheet, number, on, ground } of groups) {
    const declared = new Map<string, string>();

    postcss.parse(readFileSync(join(STYLES, sheet), 'utf8')).walkDecls(({ parent, prop, value }) => {
      if (parent instanceof Rule) {
        parent.selectors.forEach((selector) => declared.set(`${selector} ${prop}`, value));
      }
    });

    // That there is a rule for the number, so a new name for it does not leave this weighing the group alone.
    expect(declared.has(`${number} font-size`), number).toBe(true);

    const strength = 100 * Number(declared.get(`${number} opacity`) ?? 1);
    const drawn = `color-mix(in srgb, ${declared.get(`${on} color`)} ${strength}%, var(${ground}))`;

    expect(contrast(colourOf(drawn, palette), colourOf(`var(${ground})`, palette)), on).toBeGreaterThanOrEqual(4.5);
  }
});

test.each(['light', 'dark'] as const)('the weekday over a day gone by reads at 4.5:1 in the %s theme', (theme) => {
  const palette = palettes(readFileSync(join(STYLES, 'theme.css'), 'utf8'))[theme];
  const declared = declaredIn('events');
  const strength = 100 * Number(declared.get('.agenda-day.past .agenda-date opacity') ?? 1);
  const drawn = `color-mix(in srgb, ${declared.get('.agenda-date color')} ${strength}%, var(--panel))`;

  expect(contrast(colourOf(drawn, palette), colourOf('var(--panel)', palette))).toBeGreaterThanOrEqual(4.5);

  // Dimmed by the large number under it, which so says that the day is past.
  expect(declared.get('.agenda-day.past .agenda-date .dn color')).toBe(declared.get('.agenda-date color'));
});

test('the row names and the dates in the Tracks view stay pinned, and off a bar the keyboard reaches', () => {
  /*
   * A sticky element cannot leave the box that holds it, so the names stay at the left edge only in a grid as wide as
   * its columns, and a grid given no width is only as wide as the scroller. The view opens looking right either way:
   * the names slide off once the timeline has scrolled about that far.
   *
   * Pinned, they cover the edge a browser scrolls a bar to when Shift+Tab reaches it, so the scroller is padded by
   * their width. That width is the page's to set, and a property the page did not set would drop the padding in
   * silence, so the name the sheet reads is looked for in the page.
   */
  const declared = new Map<string, string>();

  postcss.parse(readFileSync(join(STYLES, 'events.css'), 'utf8')).walkDecls(({ parent, prop, value }) => {
    declared.set(`${(parent as Rule).selector} ${prop}`, value);
  });

  expect(declared.get('.tracks-inner width')).toBe('max-content');

  // The dates stick to the nearest box that scrolls, which `hidden` or `auto` would make of the one round the view.
  expect(declared.get('.tracks overflow')).toBe('clip');
  expect(declared.get('.tracks-dates top')).toBe('var(--pinned-h)');

  const padding = declared.get('.tracks-scroll scroll-padding-left');

  expect(padding).toMatch(/^var\(--[\w-]+\)$/);
  expect(readFileSync(join(STYLES, 'pages', 'events-tracks.tsx'), 'utf8')).toContain(
    `'${padding?.slice('var('.length, -1)}': \`\${TRACK_LABEL_PX}px\``,
  );
});

test('what is written on the Tracks view is centred in its height, which larger text does not add to', () => {
  // A line as tall as the bar grows with the text, and put every name through the bar's foot from 175% (#2703).
  const declared = declaredIn('events');

  for (const box of ['.track-label', '.axis-tick', '.bar', '.bar .beside']) {
    expect(declared.get(`${box} display`), box).toBe('flex');
    expect(declared.get(`${box} align-items`), box).toBe('center');
    expect(declared.get(`${box} line-height`) ?? 'normal', box).toBe('normal');
  }
});

test('a name in the Tracks view goes along its bar as the timeline scrolls, and stops beside the row names', () => {
  const declared = declaredIn('events');

  expect(declared.get('.bar .name position')).toBe('sticky');
  expect(declared.get('.bar .name left')).toBe('calc(var(--track-label) + var(--bar-pad))');

  // It sticks to the nearest box that cuts what is outside it, which these are inside the one that scrolls.
  expect(['.bar', '.track-lane', '.tracks-inner'].filter((box) => declared.has(`${box} overflow`))).toEqual([]);
});

test('the palette reader keeps the light and dark tokens apart', () => {
  // The same reason the others have one: a reader that found nothing would hold every copy against nothing.
  const both =
    ':root { --a: #fff; color-scheme: light dark } @media (prefers-color-scheme: dark) { :root { --a: #000 } }';

  expect(palettes(both)).toEqual({ light: new Map([['--a', '#fff']]), dark: new Map([['--a', '#000']]) });

  // A `:root` under some other query is neither palette.
  expect(palettes('@media print { :root { --a: #fff } }')).toEqual({ light: new Map(), dark: new Map() });

  expect([hex('#FFF'), hex('#1a1d25')]).toEqual(['#ffffff', '#1a1d25']);
});
