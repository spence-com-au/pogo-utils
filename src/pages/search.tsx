/**
 * The search-string builder page: one box at the top that holds the search, and the filters and the results below.
 *
 * The box draws the search as it was arranged: pills in groups, each asking for all of its parts or any of them, a
 * group inside another drawn inside it. A typed query, a link or a built-in filter with brackets in it keeps them
 * (`layout.js`), and the string Copy writes is that tree multiplied out into the clauses the game takes, it taking no
 * brackets.
 *
 * **The box shows the search two ways, and focus is the hinge.** While the reader is not typing it holds the search as
 * pills, which is the form worth pressing: a press on one rules it out or back in, its ✕ takes it off and a span's ends
 * are boxes of their own. Pressed anywhere else, it turns into the text of the search, each word tinted by what it
 * reads as and the word at the caret offered whatever it could become (`complete.js`). Leaving it lays the text back
 * out as pills. A word not yet started is offered the catalogue's kinds, each opening its own rows, or being its one
 * row where it has only one, which is how a reader finds what there is.
 *
 * **The brackets the game has none of are typed here all the same**, because a search is often easier to say that way
 * and `parse.js` reads them either way. So the box keeps the reader's own text while it shows pills, and on the way
 * into an empty box the tree is written back with its brackets (`arranged`), so a group edited as pills comes back as
 * one.
 *
 * Nothing here knows how a clause is written. The page asks `compose` what the query says and draws what it answers.
 */

import { Fragment, type ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import { useBrieflySaid, useCopy } from '../copy.js';
import { greyed, keepFocus, usePinned } from '../focus.js';
import { COPY_ICON, DONE_ICON, icon } from '../icons.js';
import { copyHint } from '../platform.js';
import { passOverSecond, pressAgain } from '../press.js';
import { lastQuery, pushQuery, replaceQuery, writeTitle } from '../router.js';
import { onSavedElsewhere } from '../saved-elsewhere.js';
import { unquoted } from '../search/atoms.js';
import { arrived, differing, linkOf, withRenames, type LinkedState } from '../search/carried.js';
import { clausesOf, readsAsSpecies } from '../search/clauses.js';
import { footerHelp, helpAt, inKind, kindHelp, tints } from '../search/complete.js';
import {
  allFilters,
  COLLAPSED_KEY,
  loadCollapsed,
  ownPressed,
  relaid,
  saidCollapsed,
  saidOpened,
  sayingOf,
  storeCollapsed,
  toggled,
  unrepeated,
  viewIn,
  views,
  type OwnFilter,
  type Renames,
} from '../search/filters.js';
import { asLayout, layoutOf, wordsOf } from '../search/layout.js';
import { emptyState, fromFragment, isPartial, toFragment, type Boxed, type State } from '../search/link.js';
import { current } from '../search/optimise.js';
import { copyable, lengthNote, tooLong } from '../search/query.js';
import {
  allOpened,
  collapsible,
  isReference,
  lookup,
  opened,
  putBack,
  referable,
  type Collapsible,
} from '../search/references.js';
import type { ResultsGroup } from '../search/groups.js';
import { forgetStoredSort } from '../search/results.js';
import { BUILT_IN_FILTERS, RANGES_BY_ID } from '../search/terms.js';
import {
  isGroup,
  laidOut,
  leafLabel,
  leafText,
  update,
  type AtomLeaf,
  type Group,
  type Leaf,
  type Node,
  type Path,
} from '../search/tree.js';
import { unknownNames } from '../search/unknown-names.js';
import { keepUnread, keptUnread } from '../search/unread.js';
import { firstSaid, isDefaultSort, settled, tailParts, withGroup, type View } from '../search/view.js';
import { listed, spans, ticked } from '../ticked.js';
import type { Row } from '../inventory/snapshot.mts';
import { Arrange } from './search-arrange.js';
import { pathAttribute, useSpanBounds } from './search-bounds.js';
import { FiltersPanel, SavingDialog, useFilters } from './search-filters.js';
import { SearchHelp } from './search-help.js';
import { useExport, useHeld, useKeptFocus } from './search-hooks.js';
import { Results } from './search-results.js';
import { useTypeahead } from './search-typeahead.js';

const SAVE_ICON = 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z';

/** A question mark in a ring, for the help dialog. */
const HELP_ICON = 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01';

/**
 * The search the page was last at, as its link has it, and the filters opened up in it. Here rather than in the page's
 * state, so that they are still known after a look at another page.
 */
let lastOpened: { search: string; names: readonly string[] } = { search: '', names: [] };

/** What the view tail said before each filter was opened up, by the filter's name, for collapsing it to leave alone. */
const saidBefore = new Map<string, Partial<View>>();

/** The text of the box with each word wrapped in a tint, the spaces and punctuation between them left as they are. */
function tinted(text: string, rows: readonly Row[]) {
  const parts = [];
  let at = 0;

  for (const { start, end, kind, hue } of tints(text, rows)) {
    parts.push(text.slice(at, start));
    parts.push(
      <mark key={start} data-kind={kind} style={hue === undefined ? undefined : { '--hue': String(hue) }}>
        {text.slice(start, end)}
      </mark>,
    );
    at = end;
  }

  parts.push(text.slice(at));

  return parts;
}

export default function SearchPage({ query: fragment }: { query: string }) {
  const [state, setState] = useState<LinkedState>(() => arrived(fragment));

  /**
   * The tree left by a link that could be read only in part, so the note that says so goes with the first change to it.
   * Held here, as the address is written back without the lost part.
   */
  const [readInPart, setReadInPart] = useState(() => (isPartial(fragment) ? state.tree : undefined));

  /** What was changed in the search last typed, and the tree it left, so the note on it goes with the first change. */
  const [typedAs, setTypedAs] = useState<{ tree: State['tree']; changes: readonly string[] }>();

  /** Whether the box is being typed in, which is the text field rather than the pills. */
  const [editing, setEditing] = useState(false);

  const { rows, data, restoring, owned, judge } = useExport({ editing, countries: true });
  const bounds = useSpanBounds();

  /** What the Filters panel and the saving dialog share: the saved lists and whether a write of them was refused. */
  const filters = useFilters();

  /** What each filter's name holds, read once a render, for every part of the page that writes out a `filter(…)`. */
  const known = lookup(filters.own);

  /** What each filter says of the view, which a search naming it lays its results out in. */
  const laidOutBy = views(filters.own, known);

  const says = sayingOf(state, laidOutBy);

  // The same object until it says something else. The results are laid out again for a new one, and then tell the page
  // afresh what group is open, which draws the page again: with a new one at each draw, that would never end.
  const viewed = JSON.stringify(viewIn(state, laidOutBy));
  const view = useMemo(() => JSON.parse(viewed) as View, [viewed]);

  /** Each filter's name a search can hold, hidden ones too: what the box offers inside the brackets of `filter(…)`. */
  const named = allFilters(BUILT_IN_FILTERS, filters.own)
    .map(({ label }) => label)
    .filter(referable);

  /**
   * The ids of the panels the reader has folded shut. State, not storage-every-render as the filters and the hidden
   * ones are: storage that will not answer, as Safari private mode's does, answers every `loadCollapsed` the same, so a
   * panel could never be folded. The list is seeded off the first `loadCollapsed` read, every panel being open on a
   * first visit, and each toggle writes through to storage so the next visit arrives on what the reader left. A refused
   * write is silently ignored: the state carries the press for this visit, and the next one arrives with every panel
   * open where storage is still refusing.
   */
  const [collapsed, setCollapsed] = useState<readonly string[]>(() => loadCollapsed() ?? []);

  // A fold made in another tab or by an import is followed, or the next one here would write the old list over it. The
  // folds stay as they are where storage has none to read.
  useEffect(() => onSavedElsewhere([COLLAPSED_KEY], () => setCollapsed((was) => loadCollapsed() ?? was)), []);

  const namingRef = useRef<HTMLDialogElement>(null);
  const helpRef = useRef<HTMLDialogElement>(null);
  const outputRef = useRef<HTMLElement>(null);
  const [helping, setHelping] = useState(false);

  /**
   * The fragment of the last filter pressed, which the box still holds until the reader changes the search. Lost as
   * Back or Forward builds the page again, so a filter pressed after that adds an entry: one more Back, and no search
   * lost. Not read back from the address, which a link may have brought rather than a press.
   */
  const pressedRef = useRef<string | null>(null);

  /** What brings the start of the results back, while the reader has scrolled past it. */
  const [backToResults, setBackToResults] = useState<(() => void) | null>(null);

  /** The Pokémon of the results group that is open, if one is, which the sort shown goes by. */
  const [openRows, setOpenRows] = useState<ResultsGroup['rows'] | null>(null);

  /**
   * The names of the filters opened up into their pills, for the page to offer to collapse. Only these, and only in the
   * search they were opened up in, since a filter of one pill, as `shiny` saved under a name, would otherwise be
   * offered at every search with that pill in it.
   */
  const [openedUp, setOpenedUp] = useState<readonly string[]>([]);

  /**
   * The names of the filters opened up that search for nothing, as All Pokémon does. They are not in `openedUp`, since
   * there are no pills to put in their place or to find them by: the search keeps their `filter(…)`.
   */
  const [emptyOpen, setEmptyOpen] = useState<readonly string[]>([]);

  usePinned(outputRef);

  const read = current(state, known);
  const { query, unshortened } = read;
  const root = layoutOf(state.tree, known);
  const places = collapsible(root, openedUp, known);

  /**
   * The places the box tints, kept while a span box has the focus. A pill is drawn afresh as it goes into the tint or
   * out of it, and the box being typed in would lose the caret.
   */
  const tintedPlaces = useHeld(places, bounds.held);

  // Tab out of a span box is on the next button by the time the tint goes.
  useKeptFocus('.pill :is(button, input, select)', JSON.stringify(tintedPlaces));

  const typing = useTypeahead({
    editing,
    setEditing,
    setTree: (tree, said, changes) => {
      setState((was) => ({ ...was, tree, said }));
      setTypedAs({ tree, changes });
    },
    setSaid: (said) => setState((was) => ({ ...was, said })),
    said: state.said,
    dropTyped: bounds.dropTyped,
    known,
    named,
    unshortened,
    rows,
    data,
    judge,
    owned,
  });

  /**
   * Whether the box holds text that would not read, waiting to be mended while the pills go on being the last search
   * that did. Nothing is copied or saved until it is mended, cleared or replaced, or the reader would be handed a
   * search other than the one they typed. Not the refusal alone: a pill edit that would spread the search too far is
   * refused too, but it wipes `raw`, and there the pills are the search.
   */
  const refused = typing.rawError !== null && typing.raw !== '';
  const canCopy = copyable(read) && !refused;

  /**
   * Whether Compact, which is off, would bring a search too long for the game within its limit. Worked out again only
   * as the search changes, since shortening a thousand names takes longer than a keystroke can wait.
   */
  const fitsCompact = useMemo(
    () => tooLong(query) && !tooLong(current({ ...state, optimise: true }, known).query),
    [state.tree, query],
  );

  const { copied, ...copying } = useCopy<HTMLTextAreaElement>(query);
  const [saveLabel, setSaveLabel] = useBrieflySaid('Save');
  const saved = saveLabel === 'Saved';

  /**
   * The names no Pokémon has, once the reader has finished typing. None while an export kept from an earlier visit is
   * being read back, since it may hold them.
   */
  const misnamed = useMemo(
    () => unknownNames(editing || restoring ? emptyState().tree : state.tree, rows ?? []),
    [editing, restoring, state.tree, rows],
  );

  /**
   * What the notes under the box say, kept as it was until a press that leaves the box has clicked: the text is read as
   * the press goes down, and a note that came or went then would move what is pressed out from under it. *Copy*, *Save*
   * and the results go by the search as read.
   */
  const notes = useHeld(
    {
      ...read,
      rawError: typing.rawError,
      misnamed,

      /** The refused text, named in the refusal once the box is back to pills and no longer shows it. */
      unread: refused && !editing ? typing.raw : null,

      /** Whether the search fits only with its names read as species, which the line under the box says. */
      asSpecies: readsAsSpecies(state.tree, known),

      /** Whether the search is still what was left of a link that could be read only in part. */
      partial: state.tree === readInPart,

      /** The filters whose search in the link is not the one the reader has under that name. */
      others: differing(state, filters.own),

      /** What to say of a search Copy would write too long for the game. */
      long: canCopy ? `${lengthNote(query)}${fitsCompact ? ' Turn on Compact to bring it under the limit.' : ''}` : '',

      /** What was changed in the search as typed, said once the box is back to pills and the reader has finished. */
      changed: !editing && !refused && state.tree === typedAs?.tree ? typedAs.changes : [],
    },
    typing.closing,
  );

  const { rewrites, lossy, error, localOnly, unknown, mishandled, rawError, unread, asSpecies, partial, changed } =
    notes;

  const { names, searches } = notes.others;
  const { names: nameless, family, unjoined } = notes.misnamed;

  /**
   * The fragment this state would be linked as, which is both what goes in the address bar and when to put it there.
   */
  const mine = linkOf(state, filters.own);

  /**
   * The search as a saved filter carries it, its view tail with it. That is the link without the Compact toggle and the
   * view picked with the buttons: those are how this reader likes their strings and their results rather than part of
   * what they searched for, so loading a filter leaves them as they are. The searches of the filters it names are not
   * in it either, nor what those say of the view, so that saving one of them again changes this one too.
   */
  const keptWith = (said: Partial<View>) => toFragment({ ...emptyState(), tree: state.tree, said });
  const keeping = keptWith(state.said);

  /**
   * Whether there is anything to keep: a search or a view tail. A filter of a tail alone is a way of looking at every
   * Pokémon: `filter(Name)`, which pressing it in the Filters panel puts in the box, asks nothing but lays the finds
   * out its way.
   */
  const keepable = keeping !== '';

  /** What the reader picked with the buttons that a filter saved now goes without, unless they have it kept too. */
  const picked: Partial<View> = {
    group: says.group === undefined && view.group.length > 0 ? view.group : undefined,
    sort: says.sort === undefined && !isDefaultSort(view.sort) ? view.sort : undefined,
  };

  /** The search with that in its view tail, as a saved filter carries it. */
  const keepingPicked = keptWith(firstSaid(state.said, picked));

  /**
   * The ids of the notes on *Copy*: that what it copies is too long for the game, or why it is off. There are none
   * where it is off for want of a search.
   */
  const copyNotes = [
    { id: 'lengthNote', up: canCopy && notes.long !== '' },
    { id: 'refusalNote', up: !canCopy && (error !== null || rawError !== null) },
    { id: 'localNote', up: !canCopy && localOnly.length > 0 },
    { id: 'unknownNote', up: !canCopy && unknown.length > 0 },
  ]
    .filter(({ up }) => up)
    .map(({ id }) => id);

  /**
   * A link pasted into the address bar of a page already open changes the fragment without reloading, and the shell
   * hands the new query down as a prop. Reading it again here is what stops the pills describing the previous visit.
   * Text left unread at this search comes back with it.
   */
  useLayoutEffect(() => {
    const next = arrived(fragment);

    setState(next);
    setReadInPart(isPartial(fragment) ? next.tree : undefined);
    resetBoxes();

    const search = linkOf(next, filters.own);

    if (search === lastOpened.search) {
      setOpenedUp(lastOpened.names);
    }

    const kept = keptUnread(search);

    if (kept !== null) {
      typing.restore(kept, next.said);
    }
  }, [fragment]);

  /**
   * Written whenever it changes, which is what keeps the link and the pills from disagreeing about what has been
   * arranged. Keyed on the fragment rather than running after every render, which matters on the way *in*: a link
   * arriving sets the state from an effect, so the render it arrives on still holds the previous visit's. A layout
   * effect, since a press on a tab in the top bar can be what has the box read: any later, the address is that tab's
   * and the search is lost.
   */
  useLayoutEffect(() => {
    const was = lastQuery('search');

    replaceQuery('search', mine);

    // The search written over has no history entry left, so only a link would bring back the text kept with it.
    if (lastQuery('search') !== was) {
      keepUnread(was, null);
    }
  }, [mine]);

  // After the one that reads what the page was last at.
  useLayoutEffect(() => {
    lastOpened = { search: mine, names: openedUp };
  }, [mine, openedUp]);

  // A filter whose pills are typed away is no longer one opened up in this search. Told as the box is left with
  // something typed in it, since text half changed is not yet what the reader wants, and a pill pressed can be pressed
  // back. Told as it is opened too where no pill is left, since what is typed there is another search. Each filter is
  // looked for by itself, as `places` gives a pill that two of them have to one alone.
  useLayoutEffect(() => {
    if (editing ? root.parts.length > 0 : state.tree !== typedAs?.tree) {
      return;
    }

    const gone = openedUp.filter((name) => collapsible(root, [name], known).length === 0);

    if (gone.length > 0) {
      setOpenedUp((was) => was.filter((name) => !gone.includes(name)));
    }
  }, [editing]);

  useLayoutEffect(() => writeTitle('search', wordsOf(root)));

  const left = refused ? typing.raw : null;

  /**
   * Text the box could not read, kept with the search the pills hold for as long as the box has it there. After Clear
   * it is still kept with the search cleared, for Back to return to. A layout effect for the same reason.
   *
   * It has to come after the one that puts the text back. As the page opens there is no text in the box yet, so this
   * drops what was kept, which that one has read by then, and keeps it again once the box has it.
   */
  useLayoutEffect(() => {
    keepUnread(mine, left);
  }, [mine, left]);

  // The sort an earlier visit kept in storage, which the link carries now.
  useEffect(forgetStoredSort, []);

  /**
   * The box emptied, its list closed and the pause before it is read called off, the span box being typed in let go and
   * the filters opened up forgotten. A pasted link and Clear each want all of it, or the box would go on holding what
   * it held before.
   */
  function resetBoxes() {
    setOpenedUp([]);
    setEmptyOpen([]);
    bounds.dropTyped();
    typing.reset();
  }

  /**
   * A whole arrangement put in the box in place of the one there, which is what a filter and a pasted link each are,
   * laid out as the box draws it on the way in. A span box being typed in names a path in the tree being replaced, and
   * `raw` becomes `text`, the arrangement as written where it came as text, since the reader's typed form no longer
   * describes this tree. The refusal under the box goes too — it was about text that no longer sits there.
   *
   * `said` is what its view tail says, which takes the place of what the last one said. The view the reader picked with
   * the buttons stays, for what neither that nor a filter the search names says.
   *
   * A filter spreading past what a search box takes, as one in a list restored from elsewhere can, is laid out all the
   * same, as `arrived` lays out a link, so the refusal says why the box is empty.
   *
   * The search replaced is left for Back to return to. Not one that is only the last filter pressed, which can be
   * pressed again: a reader trying one filter after another goes back past them all at once.
   */
  function arrange({ tree, said }: Boxed, text = '') {
    const arranged = { ...state, tree: laidOut(tree), said: unrepeated({ tree, said }, laidOutBy) };
    const next = linkOf(arranged, filters.own);

    if (keepable && mine !== pressedRef.current && mine !== next) {
      pushQuery('search', next);
    }

    pressedRef.current = next;
    setState(arranged);
    setOpenedUp([]);
    setEmptyOpen([]);
    bounds.dropTyped();
    bounds.dropHeld();
    typing.setRaw(text);
    typing.setRawError(null);
  }

  /**
   * A panel folded shut, or opened back up. The state is what the panel reads on the next render, so the press always
   * takes — even where storage refuses writes, as Safari private mode does. The write-through keeps the choice for the
   * next visit where storage will take it, and is otherwise a no-op. Not through `written` — that flag drives the
   * filters' "could not save" alerts, and a refused fold has nothing to do with saving a filter.
   */
  function toggleCollapsed(id: string) {
    setCollapsed((was) => {
      const next = toggled(was, id);

      storeCollapsed(next);

      return next;
    });
  }

  /**
   * The pills with one edit made to them. Every change to the arrangement comes through here, and through `asLayout` on
   * the way out, so a group a removal has left with one pill or none is tidied whichever edit it was. `raw` is wiped
   * with every pill edit, the typed form the reader left behind no longer describing the tree.
   *
   * An edit that spreads the search past what a search box takes leaves it as it was, and the refusal under the box
   * says why, as it does for a typed query: filling in a span's empty end turns a pill that wrote nothing into a
   * clause, which inside a group can multiply the rest. The refusal is worked out from this render's tree rather than
   * inside the update, which has to stay a function of the tree it is handed, and from that tree laid out, the one the
   * cap is measured on: a removal can leave a bracket the edit fits by only until tidying takes it out.
   *
   * An edit can take the button that made it off the page. The focus then goes to the pill now in that place, or to
   * *Type to add* after the last, rather than to the page: to its ✕ after a removal, so a reader can go on removing,
   * and to its face otherwise, as where a `filter(…)` was opened up or collapsed.
   *
   * `saying` is what the view tail says of the tree edited, which is what it said before but for a `filter(…)` opened
   * up, collapsed or saved over.
   */
  const edit = (
    change: (tree: Group) => Node,
    saying: (was: State, tree: Node) => Partial<View> = ({ said }) => said,
  ) => {
    const pressed = document.activeElement;

    // The pills that the press on a tint collapses start with the one after it, or the first in the group after it.
    const after = pressed?.matches('.collapse') ? pressed.nextElementSibling : null;
    const place = [...document.querySelectorAll('.pills .pill')].findIndex(
      (pill) => pill.contains(pressed) || after?.contains(pill),
    );
    const next = `.pills ${pressed?.matches('.drop') ? '.drop' : '.face'}, .pills .add`;

    setTimeout(() => {
      if (place !== -1 && document.activeElement === document.body) {
        document.querySelectorAll<HTMLElement>(next)[place]?.focus();
      }
    });

    setState((was) => {
      const tree = asLayout(change(layoutOf(was.tree, known)), known);

      return tree === null ? was : { ...was, tree, said: saying(was, tree) };
    });
    typing.setRaw('');

    const tried = change(layoutOf(state.tree, known));

    typing.setRawError(asLayout(tried, known) === null ? clausesOf(laidOut(tried), known).error : null);
  };

  /**
   * Back to the blank page, which is the box's text as well as the pills: a typed query left behind would come back
   * full over a search that says nothing.
   *
   * The grouping and the sort go too, as part of the search they are beside. The Compact toggle is not cleared: it says
   * how this reader likes their strings rather than what they look for, and shows which way it is set.
   *
   * What was cleared is left for Back to return to, the button being easy to hit by mistake. A page with nothing to
   * clear is written the same cleared, and leaves nothing.
   */
  function clear() {
    const cleared = { ...emptyState(), optimise: state.optimise };
    const next = toFragment(cleared);

    if (next !== mine) {
      pushQuery('search', next);
    }

    setState(cleared);
    resetBoxes();
  }

  function openNaming() {
    filters.setUnsaved(false);
    namingRef.current?.showModal();
  }

  /**
   * The search saved as a filter. The box goes on with the grouping and the sort that were kept with it, as though the
   * reader had typed them. Where it named the filter it was saved over, the box goes on with all that was saved, as
   * pressing that filter puts it in: the name finds the new filter by now, so `!filter(Nundo)` saved as Nundo would
   * leave the box searching for the opposite.
   */
  function onSaved({ label, fragment: kept }: OwnFilter) {
    setSaveLabel('Saved');

    if (kept === keeping) {
      return;
    }

    if (kept === keepingPicked) {
      setState((was) => ({ ...was, said: firstSaid(was.said, picked) }));
      typing.setRaw('');
    } else {
      const { tree, said } = ownPressed(label, fromFragment(kept));

      edit(
        () => tree,
        () => said,
      );
    }
  }

  /**
   * A filter renamed, which a search naming it goes on finding under its new name. The box writes its text afresh from
   * the pills, as the reader's own can have the old name in it, but for text it could not read, which is not lost.
   */
  function onRenamed(renames: Renames) {
    const renamed = withRenames(state, renames);

    if (renamed !== state) {
      setState(renamed);

      if (!refused) {
        typing.setRaw('');
      }
    }
  }

  /** Opens up a filter that searches for nothing, or collapses it. The search is the same either way. */
  function toggleEmpty(name: string) {
    keepFocus('.pills :is(.open, .collapse)');
    setEmptyOpen((was) => toggled(was, name));
  }

  /**
   * One pill. A term and a name say themselves; a range carries its two boxes, because a span is the only pill whose
   * content the reader goes on editing after placing it. A browser translating the page leaves pills alone, as it does
   * the search anywhere else in the box, since these are the words Copy writes.
   *
   * Called rather than rendered as `<Pill />`, as is the clause below it. A component declared inside this one is a new
   * component *type* on every render, so Preact would unmount and remount every pill each time, and a span box would
   * lose the caret on every digit typed into it.
   */
  function renderPill(leaf: Leaf, path: Path) {
    const range = leaf.kind === 'range' ? RANGES_BY_ID.get(leaf.id) : undefined;
    const press = leaf.negated ? 'ruled out, press to require it' : 'required, press to rule it out';

    // A `filter(…)` naming no filter this browser holds says so on the pill itself, as well as under the box, by the
    // name without the quotes `filter("Gone")` may wrap it in, as `unknown` names it.
    const reference = isReference(leaf) ? unquoted(leaf.value) : null;
    const missing = reference !== null && unknown.includes(reference);

    // What it opens up into. One that only lays the finds out, as All Pokémon does, holds no pills, so it says that.
    const holds = opened({ ...leaf, negated: false }, known);
    const opens = reference !== null && holds !== null;
    const empty = opens && isGroup(holds) && holds.parts.length === 0;

    if (empty && isReference(leaf) && emptyOpen.includes(reference)) {
      const id = `empty-${pathAttribute(path)}`;

      return renderHeld(
        leaf,
        <span id={id} class="nothing">
          {leaf.negated ? 'Empty search, ruled out: finds no Pokémon' : 'Empty search: finds every Pokémon'}
        </span>,
        () => toggleEmpty(reference),
        id,
      );
    }

    return (
      <span
        key={pathAttribute(path)}
        class={`pill ${leaf.negated ? 'out' : 'in'}${reference === null ? '' : ' reference'}${missing ? ' unknown' : ''}`}
        data-kind={leaf.kind}
        translate={false}
        title={missing ? `No filter is named ${reference}` : (leafText(leaf) ?? 'nothing yet')}
      >
        <button
          type="button"
          class="face"
          aria-label={`${leafLabel(leaf)}${missing ? ', an unknown filter' : ''} — ${press}`}
          onClick={(event) => {
            // The first can take the tint off a filter opened up, or put it on, which moves the pills.
            pressAgain(event, '.pills .face');
            edit((tree) => update(tree, path, (node) => (isGroup(node) ? node : { ...node, negated: !node.negated })));
          }}
        >
          <span class="state" aria-hidden="true">
            {leaf.negated ? '!' : '✓'}
          </span>
          <span class="name">{leafLabel(leaf)}</span>
        </button>

        {/* Together, so that where the pill is too narrow for one line they go under the label as one. */}
        <span class="tail">
          {range && leaf.kind === 'range' && bounds.renderBounds(edit, path, range, leaf.from, leaf.to)}

          {/* A `filter(…)` it can find opens up into what the filter holds, for the reader to change it. */}
          {opens && (
            <button
              type="button"
              class="open"
              aria-label={`Show what ${reference} holds`}
              title="Show what this filter holds"
              onClick={(event) => {
                passOverSecond(event);

                if (empty) {
                  toggleEmpty(reference);

                  return;
                }

                saidBefore.set(reference, state.said);
                bounds.dropHeld();
                setOpenedUp((was) => [...new Set([...was, reference])]);
                edit(
                  (tree) => update(tree, path, (node) => opened(node, known) ?? node),
                  (was, tree) => saidOpened(was, tree, laidOutBy),
                );
              }}
            >
              ▾
            </button>
          )}

          <button
            type="button"
            class="drop"
            aria-label={`Remove ${leafLabel(leaf)}`}
            onClick={(event) => {
              pressAgain(event, '.pills .drop');
              bounds.dropHeld();
              edit((tree) => update(tree, path, () => null));
            }}
          >
            ✕
          </button>
        </span>
      </span>
    );
  }

  /**
   * One part of the search: a pill, or a group drawn together so the word between its parts reads as holding them apart
   * from the one outside. A group inside a group is drawn inside it, however deep, and a path is a place in the tree.
   */
  function renderNode(node: Node, path: Path) {
    if (!isGroup(node)) {
      return renderPill(node, path);
    }

    const any = node.junction === 'any';

    return (
      <span class={any ? 'any' : 'all'} role="group" aria-label={any ? 'Any of these' : 'All of these'}>
        {renderParts(node, path)}
      </span>
    );
  }

  /**
   * The parts of a group, with the word that joins them between. The pills of a filter opened up are drawn together on
   * a tint, behind the press that collapses them.
   */
  function renderParts({ junction, parts }: Group, path: Path) {
    const joint = <span class="joint">{junction === 'any' ? 'or' : 'and'}</span>;
    const here = tintedPlaces.filter((one) => pathAttribute(one.path) === pathAttribute(path));

    return parts.map((part, at) => {
      const place = here.find((one) => one.at <= at && at < one.at + one.count);

      if (place !== undefined && place.at !== at) {
        return null;
      }

      return (
        <Fragment key={at}>
          {at > 0 && joint}
          {place === undefined
            ? renderNode(part, [...path, at])
            : renderHeld(
                place.pill,
                parts.slice(at, at + place.count).map((held, index) => (
                  <Fragment key={index}>
                    {index > 0 && joint}
                    {renderNode(held, [...path, at + index])}
                  </Fragment>
                )),

                // Greyed while a span box being typed in has one of them other than the filter has it.
                places.some((one) => JSON.stringify(one) === JSON.stringify(place)) ? () => collapse(place) : null,
              )}
        </Fragment>
      );
    });
  }

  /** The pills of a filter opened up put back into its `filter(…)`. */
  function collapse(place: Collapsible) {
    bounds.dropHeld();
    edit(
      (tree) => putBack(tree, place),
      (was, tree) => saidCollapsed(was, tree, laidOutBy, saidBefore.get(place.pill.value) ?? {}),
    );
  }

  /**
   * A filter opened up: what it holds on a tint, behind the press that collapses it, which is drawn as its `pill`. The
   * press is greyed where `onCollapse` is null, and `about` is the `id` of what is said of it.
   */
  function renderHeld(pill: AtomLeaf, held: ComponentChildren, onCollapse: (() => void) | null, about?: string) {
    return (
      <span key="held" class="held" role="group" aria-label={`What ${leafText(pill)} holds`}>
        <button
          type="button"
          class={`collapse ${pill.negated ? 'out' : 'in'}`}
          translate={false}
          aria-label={`Collapse ${leafText(pill)}`}
          aria-describedby={about}
          title="Collapse this filter"
          aria-disabled={onCollapse === null}
          onClick={(event) => {
            if (onCollapse !== null) {
              passOverSecond(event);
              onCollapse();
            }
          }}
        >
          <span class="state" aria-hidden="true">
            {pill.negated ? '!' : '✓'}
          </span>
          <span class="name">{leafLabel(pill)}</span>
          <span class="arrow" aria-hidden="true">
            ▴
          </span>
        </button>
        {held}
      </span>
    );
  }

  const { raw, offered, active, activeRow, footer } = typing;
  const shared = kindHelp(offered);
  const activeHelp = footerHelp(offered, active);

  return (
    <>
      <header class="page">
        <h1 class="sr">Search Strings</h1>
        <p class="sub">
          Build a search string for Pokémon GO's storage screen, with the game set to English. Type a term or a Pokémon
          into the box and pick it from the list.
        </p>
      </header>

      <main class="builder">
        <section class="output" aria-label="The search" ref={outputRef}>
          <div class="string">
            {/*
             * The box as text while the reader types in it, and as pills while they do not. Around the pills, a press
             * anywhere in the box is a press to type, for a pointer; *Type to add* is the same press for a keyboard,
             * and the one a screen reader is told about.
             */}
            {editing ? (
              <div class="typed">
                {/*
                 * The words tinted, under an input whose own text is drawn over them. The input cannot colour part of
                 * its value, so this holds the same text in the same face, transparent, and paints a background behind
                 * each word; `useTypeahead` keeps the two scrolled alike.
                 */}
                <div ref={typing.tintsRef} class="tints" aria-hidden="true" translate={false}>
                  {tinted(raw, rows ?? [])}
                </div>
                <input
                  ref={typing.inputRef}
                  id="query"
                  type="text"
                  value={raw}
                  placeholder="Type a term or a Pokémon"
                  autocomplete="off"
                  spellcheck={false}
                  role="combobox"
                  aria-label="Search string"
                  aria-expanded={offered.length > 0}
                  aria-controls="suggestions"
                  aria-autocomplete="list"
                  aria-activedescendant={activeRow ? `suggestion-${active}` : undefined}
                  aria-invalid={rawError !== null}
                  onBeforeInput={typing.onBeforeInput}
                  onInput={typing.onInput}
                  onKeyDown={typing.onKeyDown}
                  onClick={typing.closeList}
                  onScroll={(event) => {
                    if (typing.tintsRef.current !== null) {
                      typing.tintsRef.current.scrollLeft = event.currentTarget.scrollLeft;
                    }
                  }}
                  onFocus={typing.resumeTyping}
                  onBlur={typing.stopTyping}
                />

                {/*
                 * The list floats over the page rather than pushing it down, and a press anywhere on it keeps the
                 * focus in the box, as leaving the box closes it. With no list, what is said is a last line of the box.
                 *
                 * A row is keyed by its kind and label rather than by what it writes, two ranges both writing `hp`;
                 * `complete.test.ts` holds the pair unique. A kind's rows are headed by the kind and what is worth
                 * knowing about all of them, under the row back to the kinds; every other list says each row's kind
                 * beside it, if anything, and that on the first row of the kind. A row's help is its description, so a
                 * screen reader still names the row by its label. What is said under the list is in its row too,
                 * hidden, and from before the keyboard is on it, as Firefox reports a row ahead of a description it is
                 * given in the same step.
                 */}
                <div class="popup" onMouseDown={(event) => event.preventDefault()}>
                  {/* [html-validate-disable-next prefer-native-element -- a select cannot be a combobox's popup] */}
                  <ul
                    ref={typing.listRef}
                    class="suggestions"
                    id="suggestions"
                    role="listbox"
                    aria-label="Completions"
                    hidden={offered.length === 0}
                  >
                    {offered.map((row, index) => {
                      const drawnOn = helpAt(offered, index);
                      const under = footerHelp(offered, index);
                      const about = under === undefined ? drawnOn : index;

                      return (
                        <Fragment key={`${row.kind}:${row.label}`}>
                          {index === 1 && inKind(offered) && (
                            <>
                              <li class="kind" role="presentation">
                                {row.kind}
                              </li>
                              {shared !== undefined && (
                                <li class="shared" role="presentation">
                                  {ticked(shared)}
                                </li>
                              )}
                            </>
                          )}
                          <li
                            id={`suggestion-${index}`}
                            role="option"
                            class={row.opens === '' ? 'back' : row.opens === undefined ? undefined : 'opens'}
                            aria-selected={index === active}
                            {...(about !== -1 && {
                              'aria-label': [row.label, row.note].filter(Boolean).join(' '),
                              'aria-describedby': `suggestion-${about}-about`,
                            })}
                            onMouseDown={() => typing.take(row)}
                          >
                            <span class="called">{row.label}</span>
                            {row.note !== undefined && <span class="note">{row.note}</span>}
                            {drawnOn === index && (
                              <span class="about" id={`suggestion-${index}-about`}>
                                {ticked(row.help ?? '')}
                              </span>
                            )}
                            {under !== undefined && (
                              <span id={`suggestion-${index}-about`} hidden>
                                {spans(under).join('')}
                              </span>
                            )}
                          </li>
                        </Fragment>
                      );
                    })}
                  </ul>
                  {activeHelp !== undefined && <p class="help">{ticked(activeHelp)}</p>}

                  {/*
                   * Read out as it comes up, from a part of the page that is there before it. Apart from the help of
                   * the row the keyboard is on, which is often the same words: in one place they would not change as
                   * the row is taken, and so would not be read out.
                   */}
                  <div role="status">{footer !== undefined && <p class="help">{ticked(footer)}</p>}</div>
                </div>
              </div>
            ) : (
              <div
                class="pills"
                onClick={(event) => {
                  // The words between the pills and a group's outline are the box's too. A pill's presses are its own,
                  // and the ▴ on a tint and *Type to add* each hear their own. The path is the one the press went down,
                  // as a pill's button can be out of its pill by now: the pills are drawn again before the box hears of
                  // a press on one.
                  const own = '.pill, .collapse, .add';

                  if (!event.composedPath().some((one) => one instanceof Element && one.matches(own))) {
                    typing.startTyping();
                  }
                }}
              >
                {renderParts(root, [])}

                {/* What the search says of the view, as it is typed: a filter saved from it keeps this and no more. */}
                {tailParts(state.said).map(({ part, text }) => (
                  <span key={part} class="pill" data-kind="view" translate={false}>
                    <button type="button" class="face" aria-label={`Change ${text}`} onClick={typing.startTyping}>
                      {text}
                    </button>
                    <span class="tail">
                      <button
                        type="button"
                        class="drop"
                        aria-label={`Remove ${text}`}
                        onClick={(event) => {
                          pressAgain(event, '.pills .drop');
                          keepFocus('.pills .drop, .pills .add');
                          setState((was) => ({ ...was, said: { ...was.said, [part]: undefined } }));
                        }}
                      >
                        ✕
                      </button>
                    </span>
                  </span>
                ))}

                <button ref={typing.addRef} type="button" class="add" onClick={typing.startTyping}>
                  Type to add…
                </button>
              </div>
            )}
            {/*
             * The search under a screen reader, read out when it changes. As the box holds it, a filter by its name,
             * and not as Copy writes it, which can be hundreds of characters for one pill. Silent while the reader is
             * typing — a live region on `raw` would read every keystroke back — and silent during a refusal, where the
             * refusal line below carries the news.
             */}
            <code class="sr" aria-live="polite" translate={false}>
              {!editing && rawError === null && error === null ? unshortened : ''}
            </code>
            {/*
             * A button's label that changes is not read out by itself. **Save** fills this once its dialog is shut,
             * which would hide it.
             */}
            <span class="sr" role="status">
              {copied ? 'Copied' : saved && 'Saved'}
            </span>
            <span class="buttons">
              {/* Icons rather than words, the label going to `aria-label` and `title` instead. */}
              <button
                type="button"
                class={copied ? 'copy worked' : 'copy'}
                aria-label={copied ? 'Copied' : 'Copy'}
                title={copied ? 'Copied' : 'Copy'}
                aria-describedby={copyNotes.length > 0 ? copyNotes.join(' ') : undefined}
                {...greyed(!canCopy, copying.copy)}
              >
                {icon(copied ? DONE_ICON : COPY_ICON)}
              </button>

              <button
                type="button"
                class={saved ? 'save worked' : 'save'}
                aria-label={saveLabel}
                title={saved ? 'Saved' : 'Save this search as a filter'}
                disabled={!keepable || read.error !== null || refused}
                onClick={openNaming}
              >
                {icon(saved ? DONE_ICON : SAVE_ICON)}
              </button>

              <button
                type="button"
                class="guide"
                aria-label="How to write a search"
                title="How to write a search"
                onClick={() => {
                  setHelping(true);
                  helpRef.current?.showModal();
                }}
              >
                {icon(HELP_ICON)}
              </button>
            </span>
          </div>

          {/*
           * The search to copy by hand, where the browser would not copy it. `query` whatever the box is showing, so
           * the reader copies the string the game reads rather than their own brackets. It sits in a text box so that
           * Select All, by keys or a phone's menu, takes the search rather than the whole page.
           */}
          {copying.refused && canCopy && (
            <label class="by-hand">
              {copyHint(navigator)}.
              <textarea ref={copying.ref} value={query} rows={3} readOnly spellcheck={false} />
            </label>
          )}

          <div class="meta">
            <Arrange
              view={view}
              opened={openRows}
              onGroup={(group, kept) => setState((was) => relaid(was, withGroup(group, kept), laidOutBy))}
              onSort={(change) =>
                setState((was) => {
                  const { group, sort } = viewIn(was, laidOutBy);

                  return relaid(was, settled({ group, sort: change(sort) }), laidOutBy);
                })
              }
            />
            <div class="acts">
              <label class="toggle" title="Write the same search in fewer characters">
                <input
                  type="checkbox"
                  checked={state.optimise}
                  onChange={(event) => setState((was) => ({ ...was, optimise: event.currentTarget.checked }))}
                />
                Compact
              </label>
              {backToResults !== null && (
                <button
                  type="button"
                  class="ghost"
                  aria-label="Back to the start of the results"
                  title="Back to the start of the results"
                  onClick={backToResults}
                >
                  ↑ Results
                </button>
              )}
              <button type="button" class="ghost" onClick={clear}>
                Clear
              </button>
            </div>
          </div>

          {/*
           * One refusal line for both the read of the typed text and the compose of the pills — either blocks the
           * string. `role="alert"` makes a screen reader say it when it appears, which is what the aria-live region
           * above keeps quiet for: the refusal is more useful than a search that no longer composes.
           */}
          <p id="refusalNote" class="broken" role="alert" hidden={error === null && rawError === null}>
            {/* Not through `ticked`, which would pair a backtick typed in the text with one in the refusal. */}
            {unread !== null && (
              <>
                <code class="unread">{unread}</code> was not read.{' '}
              </>
            )}
            {ticked(rawError ?? error ?? '')}
          </p>

          {/*
           * The rest of the notes, in a part of the page that is there before any of them, as a screen reader says what
           * comes up only inside one it already knows. `aria-atomic` has it say the note that came up and not the
           * others, and a sentence whose words change whole rather than the word alone.
           */}
          <div class="notes" role="status" aria-atomic="false">
            <p class="caveat" aria-atomic="true" hidden={changed.length === 0}>
              {ticked(changed.join(' '))}
            </p>

            {/* Hints and not refusals, as a name can be one the reader gave a Pokémon or a tag: Copy stays on. */}
            <p class="help" aria-atomic="true" hidden={nameless.length === 0}>
              No Pokémon is called {listed(nameless, 'or')}
              {!family && `, so ${nameless.length === 1 ? 'this looks' : 'these look'} for a nickname or tag`}.
            </p>

            <p class="help" aria-atomic="true" hidden={unjoined.length === 0}>
              Put <code>&</code> between terms: {listed(unjoined)}.
            </p>

            {/*
             * A local-only note where an atom the game has no term for, like `costume(…)`, is in the box. Not an alarm
             * — the search still runs on the PGSharp export. The Copy button is off because Pokémon GO's search box has
             * nothing to put the atom in; Save stays on because the search is still worth keeping. Each atom is named
             * with its value, since `attack(15)` copies where `attack(14)` does not.
             */}
            <p id="localNote" class="help" aria-atomic="true" hidden={localOnly.length === 0}>
              This search uses {listed(localOnly)}, which {localOnly.length === 1 ? 'only works' : 'only work'} locally,
              on your PGSharp export, so it can't be copied into Pokémon GO. You can still save it.
            </p>

            {/*
             * A `filter(…)` naming no filter this browser holds: one removed since, or one of a sender's own in a link
             * that does not carry its search. Copy is off, as the game would be sent the search without it.
             */}
            <p id="unknownNote" class="broken" aria-atomic="true" hidden={unknown.length === 0}>
              This browser has no {unknown.length === 1 ? 'filter' : 'filters'} named {listed(unknown)}, so it can't be
              copied. Save {unknown.length === 1 ? 'one under that name' : 'them under those names'}, or take{' '}
              {unknown.length === 1 ? 'it' : 'them'} out.
            </p>

            <p id="lengthNote" class="caveat" aria-atomic="true" hidden={notes.long === ''}>
              {notes.long}
            </p>

            {/*
             * The filter the search uses is the reader's own, which can be a later one than the link was made with.
             */}
            <p class="caveat" aria-atomic="true" hidden={names.length === 0}>
              {listed(names)} {names.length === 1 ? 'is a different search' : 'are different searches'} in this link.{' '}
              {names.length === 1 ? 'Yours is used.' : 'Yours are used.'}{' '}
              <button
                type="button"
                class="ghost"
                onClick={(event) => {
                  passOverSecond(event);
                  keepFocus('.pills .add');

                  const tree = allOpened(state.tree, searches);

                  arrange({ tree, said: saidOpened(state, tree, laidOutBy) });
                }}
              >
                Use the link's
              </button>
            </p>

            <p class="caveat" hidden={!partial}>
              Part of this link could not be read.
            </p>

            <p class="help" hidden={!asSpecies}>
              Each name here only matches that species, so a Pokémon nicknamed or tagged with another of these names may
              be missed.
            </p>

            <p class="caveat" hidden={mishandled.length === 0}>
              {mishandled.map(({ term, note }) => (
                <span key={term} class="mishandled">
                  <code>{term}</code> — {ticked(note)}.
                </span>
              ))}
            </p>

            {/*
             * The names Compact shortened are folded, being there to check rather than to read. How the search strays
             * for it stays in sight, since a reader about to transfer what it finds has to know.
             */}
            <div class="help rewritten" hidden={rewrites.length === 0}>
              <details>
                <summary aria-atomic="true">
                  {rewrites.length} {rewrites.length === 1 ? 'name' : 'names'} shortened
                </summary>
                <p class="pairs">
                  {rewrites.map(([from, to], index) => (
                    <span key={`${from} ${to}`} class="rewrite">
                      <code>{from}</code> → <code>{to}</code>
                      {index < rewrites.length - 1 ? ', ' : ''}
                    </span>
                  ))}
                </p>
              </details>
              {lossy.numbered && (
                <p>A dex number matches only the species, where the name would also match nicknames and tags.</p>
              )}
              {lossy.fragment && (
                <p>A shortened name also matches nicknames that start with it, but not a tag with the full name.</p>
              )}
            </div>
          </div>
        </section>

        <FiltersPanel
          filters={filters}
          tree={state.tree}
          folded={collapsed.includes('filters')}
          onFold={() => toggleCollapsed('filters')}
          onArrange={arrange}
          onRenamed={onRenamed}
        />

        <Results
          query={mine}
          tree={state.tree}
          filters={known}
          view={view}
          folded={collapsed.includes('results')}
          onFold={() => toggleCollapsed('results')}
          onOpened={setOpenRows}
          onPast={(back) => setBackToResults(() => back)}
          local={read.localOnly.length > 0 && read.unknown.length === 0 && read.error === null}
          canCopy={canCopy}
          rows={rows}
          data={data}
          judge={judge}
        />
      </main>

      <SearchHelp dialogRef={helpRef} open={helping} filters={known} onClose={() => setHelping(false)} />
      <SavingDialog
        dialogRef={namingRef}
        filters={filters}
        fragment={keeping}
        picked={picked}
        withPicked={keepingPicked}
        onSaved={onSaved}
      />
    </>
  );
}
