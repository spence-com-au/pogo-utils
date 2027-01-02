/**
 * A species' Pokédex entry, drawn as the game's own: its picture on the sky, the number and the name, the row of its
 * forms, its genders and types beside the switch that marks what is picked, and the entry tiles under two tabs.
 *
 * Picking a tile draws it large and has the switch be about it, as picking one in the game does. What is not of the
 * game's screen is the second tab's: the facts and the forms table.
 */

import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import type { GameData } from '../core/game-master.mts';
import { isFocusLost, keepFocus, pressOnce } from '../focus.js';
import { LOCALE } from '../locale.js';
import { Grip, movedTo, standing, useMoving } from '../moving.js';
import { usePicture } from '../picture.js';
import { COSTUME_ORDER_KEY, inReadersOrder, loadCostumeOrder, storeCostumeOrder } from '../pokedex/costume-order.js';
import { CATEGORIES, HUNTS, tileNumber, type Entry } from '../pokedex/entries.js';
import {
  costumesOf,
  formsOf,
  PLAIN,
  tilesOf,
  type EntryCostume,
  type EntryForm,
  type EntryTile,
  type Gender,
} from '../pokedex/entry-tiles.js';
import type { Icons } from '../pokedex/icons.js';
import { missingOf, type MarkChanges, type MarkList, type Marks } from '../pokedex/marks.js';
import { ownedForms, type OwnedForms } from '../pokedex/owned.js';
import { sprites } from '../pokedex/pictures.js';
import type { Mode } from '../pokedex/state.js';
import { colourOf } from '../pokedex/types.js';
import { regionOf } from '../pokemon/generations.js';
import { typeIcon } from '../pokemon/pogo-assets.js';
import { isRepeated } from '../popover.js';
import { toHash } from '../router.js';
import { onSavedElsewhere } from '../saved-elsewhere.js';
import { dexFragment, nameFragment } from '../search/link.js';
import { writeable } from '../search/species.js';
import { Sprite } from '../sprite.js';
import { UNSAVED } from '../stored-list.js';
import { PGSTATS } from '../inventory/pgstats.mts';
import type { Row } from '../inventory/snapshot.mts';
import { GENDER_ICONS, POKE_BALL, TILE_ICONS } from './entry-icons.js';
import { UnloadedData, type Unloaded } from './pokedex-data.js';

const CATEGORY_LABELS = new Map(CATEGORIES.map(({ id, label }) => [id, label]));

const GENDER_WORDS: Readonly<Record<Gender, string>> = { male: 'Male', female: 'Female' };

/** Why the switch changes nothing for a costume's tile, neither of which takes a mark. */
const UNMARKED = {
  costume: `This costume is here because ${PGSTATS} has one.`,
  costumeShiny: `This tile fills in by itself once ${PGSTATS} has one.`,
} as const;

/**
 * A type as the game's entry draws one: its round icon over its name. An icon that does not arrive is hidden rather
 * than left as the browser's broken-image glyph, which leaves a disc of the type's own colour.
 */
function TypeBadge({ type }: { type: string }) {
  const src = typeIcon(type);
  const { missing, asked, onError } = usePicture(src);

  return (
    <li class="type">
      <span class="disc" style={{ '--type': colourOf(type) }}>
        <img key={asked} hidden={missing} src={src} alt="" width={36} height={36} decoding="async" onError={onError} />
      </span>
      {type}
    </li>
  );
}

/** A mark whose glyph is for the eye and whose words are for a screen reader. */
function Mark({ kind, glyph, words }: { kind: string; glyph: string; words: string }) {
  return (
    <span class={`mark ${kind}`} title={words}>
      <span aria-hidden="true">{glyph}</span>
      <span class="sr">{words}</span>
    </span>
  );
}

/** A yes or a no, a tick or a dash to the eye and said as words to a screen reader. */
const YesNo = ({ value, yes, no }: { value: boolean; yes: string; no: string }) =>
  value ? <Mark kind="yes" glyph="✓" words={yes} /> : <Mark kind="no" glyph="—" words={no} />;

/**
 * The forms table, which only a species that has forms gets. The `Yours` column is drawn only once a read off the phone
 * has landed — `owned` is null until then — so a reader who has not connected one sees the table the page has always
 * shown rather than a column of dashes reading as "you own none of these". A form an owned one could not be told apart
 * from is a `?` for the same reason. The column is beside the names, so it is in view on a phone, where the table
 * scrolls sideways.
 */
function Variants({ entry, owned }: { entry: Entry; owned: OwnedForms | null }) {
  return (
    <section class="variants">
      <h3>Forms and variants ({entry.variants.length})</h3>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              {['Form', ...(owned ? ['Yours'] : []), 'In GO', 'Shiny', 'Wild'].map((title) => (
                <th key={title} scope="col">
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entry.variants.map(({ name, pokemon }) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {owned && (
                  <td>
                    {owned.get(name) === 'unsure' ? (
                      <Mark kind="unsure" glyph="?" words="may be yours" />
                    ) : (
                      <YesNo value={owned.get(name) === 'yours'} yes="in your collection" no="not yours" />
                    )}
                  </td>
                )}
                <td>
                  <YesNo value={pokemon.released || owned?.get(name) === 'yours'} yes="released" no="not released" />
                </td>
                <td>
                  <YesNo value={pokemon.released && pokemon.shinyEligible} yes="shiny available" no="no shiny" />
                </td>
                <td>
                  <YesNo value={pokemon.released && pokemon.spawns} yes="spawns in the wild" no="does not spawn" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * What is true of a species, for the Info tab.
 *
 * PGSharp's nearby feed shows wild spawns alone, so what is missing and never spawns is said to be out of its reach
 * once, naming the hunts where it can still alert on another.
 */
function Facts({ entry, marks }: { entry: Entry; marks: Marks }) {
  const missing = HUNTS.filter(({ id }) => missingOf(entry, id, marks).length > 0);
  const silent = missing.filter(({ id }) => !missingOf(entry, id, marks).some(({ spawns }) => spawns));

  // What says whether a species has a shiny or spawns is the list of those in the game, which one that is held can be
  // missing from.
  const listed = [entry.species, ...entry.variants.map(({ pokemon }) => pokemon)].some(({ released }) => released);

  const facts: readonly { name: string; value: ComponentChildren }[] = [
    {
      name: 'Region',
      value: entry.generation === null ? '?' : `${regionOf(entry.dex) ?? '?'} — generation ${entry.generation}`,
    },
    { name: 'In Pokémon GO', value: entry.released ? 'Yes' : 'Not yet' },
    { name: 'Shiny', value: entry.shiny ? 'Available' : listed ? 'Not yet' : '—' },
    {
      name: 'In the wild',
      value: (
        <>
          {entry.spawns ? 'Spawns' : listed ? 'No' : '—'}
          {silent.length > 0 && (
            <p class="note">
              {silent.length === missing.length
                ? 'PGSharp’s nearby feed cannot alert you to this one.'
                : `PGSharp’s nearby feed cannot alert you for ${silent.map(({ label }) => label).join(', ')}.`}
            </p>
          )}
        </>
      ),
    },
    ...(entry.categories.length > 0
      ? [{ name: 'Category', value: entry.categories.map((id) => CATEGORY_LABELS.get(id)).join(', ') }]
      : []),
  ];

  return (
    <dl class="facts">
      {facts.map(({ name, value }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What a tab or a tile is called, with the star the game has ahead of `100%` for the eye alone. */
export const Label = ({ of, children }: { of: Mode | null; children: ComponentChildren }) => (
  <>
    {of === 'perfect' && <span aria-hidden="true">★ </span>}
    {children}
  </>
);

/**
 * The tiles of one list, each a button. A press picks it or, while editing, marks it or takes its mark off. `stays` is
 * null but while editing, and then says which tiles no press changes.
 */
function Tiles({
  tiles,
  picked,
  stays,
  onPress,
}: {
  tiles: readonly EntryTile[];
  picked: string | undefined;
  stays: ((tile: EntryTile) => boolean) | null;
  onPress: (tile: EntryTile) => void;
}) {
  const lastPressed = useRef<string | null>(null);

  return (
    <ul class="cases">
      {tiles.map((tile) => {
        const { id, label, icon, mark, registered, picture } = tile;
        const marks = stays !== null && mark !== null;

        return (
          <li key={id}>
            <button
              type="button"
              class={registered ? 'case' : 'case unmet'}
              aria-pressed={stays === null ? id === picked : marks ? registered : undefined}
              aria-disabled={stays?.(tile)}
              title={icon === null && label !== '' ? label : undefined}
              onClick={(event) => {
                // The second press of a double one would undo the first. On another tile it counts, since a phone
                // counts quick taps on two neighbours as a double one too.
                if (stays === null || !isRepeated(event) || lastPressed.current !== id) {
                  lastPressed.current = id;
                  onPress(tile);
                }
              }}
            >
              {icon !== null && <span class="corner">{TILE_ICONS[icon]}</span>}
              {picture !== null && <Sprite key={picture} src={picture} size={112} />}

              {/* The game writes nothing on the plain tile or a costume, which leaves no name to read them out by. */}
              <span class={icon === null ? 'sr' : 'label'}>
                <Label of={icon}>{label === '' ? 'Normal' : label}</Label>
              </span>
              {!registered && !marks && <span class="sr">, not registered</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The costumes of the entry form under `form`, which the reader can put in an order of their own while `editing`. A
 * tile is then the grip it is moved by, all of it. `onPress` has the title of one pressed, and `onSay` is told what
 * came of a move: why it was not kept, or nothing where it was.
 */
function Costumes({
  form,
  costumes,
  picked,
  editing,
  onPress,
  onSay,
}: {
  form: string;
  costumes: readonly EntryCostume[];
  picked: string | undefined;
  editing: boolean;
  onPress: (title: string) => void;
  onSay: (words: string) => void;
}) {
  const [, redraw] = useState(0);

  useEffect(() => onSavedElsewhere([COSTUME_ORDER_KEY], () => redraw((count) => count + 1)), []);

  const order = loadCostumeOrder(form);
  const workedOut = costumes.map(({ key }) => key);
  const every = inReadersOrder(workedOut, order);
  const shown = every.flatMap((key) => costumes.find((one) => one.key === key) ?? []);

  /** Keeps an order, or none where it is the one worked out, which can change with the next export. */
  function rearrange(keys: readonly string[]) {
    const asWorkedOut = keys.length === workedOut.length && keys.every((key, at) => key === workedOut[at]);
    const kept = storeCostumeOrder(form, asWorkedOut ? [] : keys);

    onSay(kept ? '' : UNSAVED);
    redraw((count) => count + 1);

    return kept;
  }

  const moving = useMoving<HTMLUListElement>(
    shown.map(({ key }) => key),
    (key, spot) => rearrange(movedTo(every, (one) => one, key, spot)),
  );

  if (!editing || costumes.length === 1) {
    return (
      <>
        <h3>Costume</h3>
        <Tiles
          tiles={shown.map(({ title, tiles: [plain] }) => ({ ...plain, id: title, label: title }))}
          picked={picked}
          stays={editing ? () => true : null}
          onPress={({ id }) => onPress(id)}
        />
      </>
    );
  }

  return (
    <>
      <h3>Costume</h3>
      <div class="arrange">
        <p>Hold a costume and drag it to its place.</p>
        {order.length > 0 && (
          <button
            type="button"
            class="reset"
            onClick={() => {
              keepFocus('.cases .grip');
              rearrange([]);
            }}
          >
            Reset order
          </button>
        )}
      </div>
      <ul
        ref={moving.grid}
        class={moving.lift === null ? 'cases arranging' : 'cases arranging moving'}
        onTouchMove={moving.still}
      >
        {shown.map(({ title, key, tiles: [{ picture }] }) => {
          const { classes, transform } = standing(moving, key);

          return (
            <li
              key={key}
              data-key={key}
              class={classes.join(' ')}
              style={transform === undefined ? undefined : { transform }}
            >
              <span class="case">{picture !== null && <Sprite key={picture} src={picture} size={112} />}</span>
              <Grip
                moving={moving}
                of={key}
                label={title}
                describedBy="costumesMoving"
                onPress={() => onPress(title)}
              />
            </li>
          );
        })}
      </ul>
      <p id="costumesMoving" class="sr">
        Drag it, or use the arrow keys.
      </p>
      <p class="sr" aria-live="polite">
        {moving.said}
      </p>
    </>
  );
}

/** What the reader last picked in an entry. Each part is absent until they pick one. */
interface Picked {
  form?: string;
  tile?: string;
  gender?: Gender;

  /** The title of a costume, whose tiles then stand in for the form's. */
  costume?: string;

  /** The mode and the species it was picked in, since a step to another starts afresh. */
  at: string;
}

/**
 * The entry itself. `data` is null until the game master lands, with `unloaded` set where it did not, and `rows` until
 * an export has been read. `onSay` puts a line in `refusal`, which the page clears on a step to another species.
 */
export function PokedexEntry({
  entry,
  mode,
  icons,
  types,
  data,
  unloaded,
  rows,
  madeUp,
  marks,
  inExport,
  onMark,
  refusal,
  onSay,
  step,
  first,
  last,
}: {
  entry: Entry;
  mode: Mode;
  icons: Icons;
  types: readonly string[];
  data: GameData | null;
  unloaded: Unloaded;
  rows: readonly Row[] | null;
  madeUp: boolean;
  marks: Marks;
  inExport: MarkChanges;
  onMark: (list: MarkList, key: string) => void;
  refusal: string;
  onSay: (words: string) => void;
  step: (by: number) => void;
  first: boolean;
  last: boolean;
}) {
  /**
   * Held with the species it was made for rather than by keying this component by dex number, which would remount the
   * step buttons inside it and drop the focus off the one just pressed — and with it the dialog's arrow keys, until the
   * reader tabbed back in.
   */
  const at = `${mode}/${entry.dex}`;
  const [kept, setKept] = useState<Picked | null>(null);
  const picked: Picked = kept?.at === at ? kept : { at };

  /** Kept from one species to the next, for a reader stepping through to read the facts of each. */
  const [informing, setInforming] = useState(false);

  /**
   * Whether a press on a tile marks it and the costumes can be moved, where the form has either. Kept from one species
   * to the next too, for a reader stepping through to mark what they have of each.
   */
  const [editingOn, setEditingOn] = useState(false);

  /** Whether `refusal` is about the tiles, and so said among them rather than under the switch. */
  const [amongTiles, setAmongTiles] = useState(false);

  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  /**
   * A step can still take away the control that had the focus: the arrow just pressed, disabled at either end of the
   * list; a form or a tile the next species does not have; a search link, which a name holding a game operator does not
   * get. The focus then falls out of the dialog, and the arrow keys with it, so it is handed to an arrow — the previous
   * one at the end of the list and the next one anywhere else, which is where a reader stepping through goes. With one
   * species left both arrows are disabled, and the dialog's close button takes it instead.
   */
  useEffect(() => {
    const dialog = prevRef.current?.closest('dialog');

    if (!isFocusLost() || !dialog?.open) {
      return;
    }

    if (first && last) {
      dialog.querySelector<HTMLButtonElement>('.close')?.focus();
    } else {
      (last ? prevRef : nextRef).current?.focus();
    }
  }, [entry.dex, first, last]);

  const barRef = useRef<HTMLDivElement>(null);

  // A costume far down a long list is picked with the tiles it changes, and Back over them, off the top of the screen.
  useEffect(() => {
    if (picked.costume !== undefined) {
      barRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [picked.costume]);

  const pictureOf = useMemo(() => (data === null ? null : sprites(data, icons)), [data, icons]);

  /** The shiny's Pokédex slot of a form, for one whose shiny is out. */
  const shinyOf = ({ key }: EntryForm) => entry.slots.shiny.find((slot) => slot.key === key);

  const forms = formsOf(entry, data, icons);

  // An entry opens on the tile of the tab it was opened from, as the game's does, and so on a form that has one.
  const form =
    forms.find(({ key }) => key === picked.form) ??
    (mode === 'shiny' ? forms.find((one) => shinyOf(one) !== undefined) : undefined) ??
    forms.find(({ main }) => main);

  if (form === undefined) {
    return null;
  }

  const gender = form.genders?.find((one) => one === picked.gender) ?? form.genders?.[0] ?? null;
  const costumes = costumesOf({ entry, form, gender, data, rows, pictureOf });
  const every = tilesOf({ entry, form, gender, data, marks });
  const markable = every.some(({ mark }) => mark !== null);
  const editable = markable || costumes.length > 1;
  const editing = editingOn && editable;
  const own = editing ? every : every.filter(({ hidden }) => !hidden);

  // Neither of a costume's tiles takes a mark, so editing is of the form's own, whatever was picked before it.
  const costume = editing ? undefined : costumes.find(({ title }) => title === picked.costume);
  const tiles = costume?.tiles ?? own;
  const wanted = picked.tile ?? (mode === 'pokemon' ? PLAIN : mode);

  // By its icon where that is not its `id`, as the Mega tab opens on the first Mega.
  const tile = tiles.find(({ id }) => id === wanted) ?? tiles.find(({ icon }) => icon === wanted) ?? tiles[0];

  const picture = tile?.picture ?? form.picture(false, gender);
  const golden = tile?.shiny ?? false;

  const shownTypes = form.types.length > 0 ? form.types : types;

  // Of every form, not only the one picked, so that the count is the species'.
  const registrable = forms
    .flatMap((one) => tilesOf({ entry, form: one, gender, data, marks }))
    .filter(({ mark, hidden }) => mark !== null && !hidden);

  const mine = rows?.filter(({ dex }) => dex === entry.dex).length;

  const counts = [
    ...(mine === undefined ? [] : [{ name: madeUp ? 'Demo' : 'Yours', value: mine.toLocaleString(LOCALE) }]),
    ...(registrable.length === 0
      ? []
      : [
          {
            name: 'Registered',
            value: `${registrable.filter(({ registered }) => registered).length} / ${registrable.length}`,
          },
        ]),
  ];

  const pick = (change: Partial<Picked>) => {
    onSay('');
    setKept({ ...picked, ...change });
  };

  const stays = ({ mark, registered }: EntryTile) =>
    mark === null || (registered && inExport[mark.list].includes(mark.key));

  /** Marks a tile, or takes its mark off, or says why neither was done: under the switch, or `among` the tiles. */
  const toggle = (one: EntryTile, among: boolean) => {
    setAmongTiles(among);

    if (one.mark === null) {
      // The form's plain tile takes no mark either and has nothing to say, so it only clears what was said before.
      onSay(costume === undefined ? '' : UNMARKED[one.shiny ? 'costumeShiny' : 'costume']);
    } else {
      onMark(one.mark.list, one.mark.key);
    }
  };

  const sayAmongTiles = (words: string) => {
    setAmongTiles(true);
    onSay(words);
  };

  const formRow = (battleOnly: boolean) => {
    const row = forms.filter((one) => one.battleOnly === battleOnly);

    return row.length === 0 ? null : (
      <div class="formrow">
        <p id={battleOnly ? 'battleOnlyLabel' : 'formLabel'} class={battleOnly ? undefined : 'sr'}>
          {battleOnly ? 'Battle-only form' : 'Form'}
        </p>
        <div role="group" aria-labelledby={battleOnly ? 'battleOnlyLabel' : 'formLabel'}>
          {row.map((one) => {
            const slot = golden ? shinyOf(one) : undefined;
            const missing = slot !== undefined && !marks.shiny.has(slot.key);
            const drawnAs = one.picture(slot !== undefined, one.key === form.key ? gender : null);

            return (
              <button
                key={one.key}
                type="button"
                class={missing ? 'form unmet' : 'form'}
                aria-pressed={one.key === form.key && costume === undefined}
                onClick={() => pick({ form: one.key, costume: undefined, tile: wanted })}
              >
                <span class="frame">{drawnAs !== null && <Sprite key={drawnAs} src={drawnAs} size={56} />}</span>
                <span class={one.label === '' ? 'sr' : one.regional ? 'regional' : undefined}>
                  {one.label === '' ? entry.name : one.label}
                </span>
                {missing && <span class="sr">, not registered</span>}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div class={golden ? 'entry shiny' : 'entry'}>
      {/* What the sheet draws the picture of a tile not registered through, as the grid's own does an empty tile's. */}
      <svg class="defs" width="0" height="0" aria-hidden="true">
        <filter id="shade">
          <feFlood />
          <feComposite in2="SourceAlpha" operator="in" />
        </filter>
      </svg>

      <div class="hero">
        <button
          ref={prevRef}
          type="button"
          class="step prev"
          aria-label="Previous species"
          disabled={first}
          onClick={() => step(-1)}
        >
          ‹
        </button>
        <figure class="picture">
          {/* Keyed by the picture, since an `<img>` given a new one goes on drawing the last until it has loaded. */}
          {picture !== null && <Sprite key={picture} src={picture} size={240} eager />}
        </figure>
        <button
          ref={nextRef}
          type="button"
          class="step next"
          aria-label="Next species"
          disabled={last}
          onClick={() => step(1)}
        >
          ›
        </button>
      </div>

      <div class="ground">
        <div class="title">
          {POKE_BALL}
          <span class="num">{tileNumber(entry.dex)} </span>
          <h2 id="detailName" aria-live="polite">
            {entry.name}
          </h2>
        </div>

        {/* Picking a form takes a costume off, so a species with one form has a row too where it has costumes. */}
        {(forms.length > 1 || costumes.length > 0) && (
          <>
            {formRow(false)}
            {formRow(true)}
          </>
        )}

        <div class="traits">
          <div class="genders" role="group" aria-label="Gender">
            {form.genders?.length === 0 && (
              <span class="gender none" title="No gender">
                <span class="sr">No gender</span>
              </span>
            )}
            {form.genders?.map((one) => (
              <button
                key={one}
                type="button"
                class={`gender ${one}`}
                aria-label={GENDER_WORDS[one]}
                aria-pressed={one === gender}
                onClick={() => pick({ gender: one })}
              >
                {GENDER_ICONS[one]}
              </button>
            ))}
          </div>

          <ul class="types" aria-label="Types">
            {shownTypes.map((type) => (
              <TypeBadge key={type} type={type} />
            ))}
          </ul>

          <div class="register" onKeyDown={pressOnce}>
            {tile === undefined ? (
              <span>Not in GO yet</span>
            ) : (
              <button
                type="button"
                class="switch"
                role="switch"
                aria-checked={tile.registered}
                aria-disabled={stays(tile)}
                onClick={() => toggle(tile, false)}
              >
                <span class="track" aria-hidden="true">
                  <span class="knob">
                    <svg viewBox="0 0 24 24">
                      <path d={tile.registered ? 'M6 12.5l4 4L18 8' : 'M7 12h10'} />
                    </svg>
                  </span>
                </span>
                <span class="sr">{tile.label} </span>
                {tile.registered ? 'Registered' : 'Missing'}
              </button>
            )}
          </div>
        </div>

        {counts.length > 0 && (
          <dl class="counts">
            {counts.map(({ name, value }) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}

        <p class="refusal" role="status">
          {!amongTiles && refusal}
        </p>

        <UnloadedData unloaded={unloaded} />

        <div class="views" role="group" aria-label="Show">
          {[
            { id: 'caught', label: 'Caught', on: !informing },
            { id: 'info', label: 'Info', on: informing },
          ].map(({ id, label, on }) => (
            <button key={id} type="button" aria-pressed={on} onClick={() => setInforming(id === 'info')}>
              {label}
            </button>
          ))}
        </div>

        {informing ? (
          <div class="info">
            <Facts entry={entry} marks={marks} />

            {/*
             * A species not in the game cannot be in the storage a search string is typed into, so it gets no search. A
             * name holding a game operator has no spelling the game reads as one term either — Type: Null's colon is an
             * OR, so its family's link would ask for `+type` or ` null` — so `writeable` filters those too, the same
             * check the search page's own suggestion list reads.
             */}
            {entry.released && writeable(entry.name) && (
              <a class="outlined" href={toHash('search', nameFragment(`+${entry.name.toLowerCase()}`))}>
                Search its family
              </a>
            )}
            {entry.variants.length > 0 && (
              <Variants entry={entry} owned={rows === null ? null : ownedForms(rows, entry)} />
            )}
          </div>
        ) : (
          <div class={editing ? 'tiles editing' : 'tiles'} onKeyDown={pressOnce}>
            {(editable || costume !== undefined) && (
              <div ref={barRef} class="editbar">
                <p role="status">
                  {(amongTiles && refusal) ||
                    (editing && markable && 'Press a tile to mark it as registered or missing.')}
                </p>
                {costume !== undefined && (
                  <button
                    type="button"
                    onClick={({ detail }) => {
                      // This button goes as it is pressed, and the focus with it out of the dialog, where no arrow key
                      // steps. The picked tile stays, so it takes that first, and is scrolled to only for the keyboard.
                      document
                        .querySelector<HTMLElement>('.tiles .cases [aria-pressed="true"]')
                        ?.focus({ preventScroll: detail > 0 });

                      pick({ form: form.key, costume: undefined, tile: wanted });
                    }}
                  >
                    Back<span class="sr"> to {form.label === '' ? entry.name : form.label}</span>
                  </button>
                )}
                {editable && (
                  <button
                    type="button"
                    onClick={(event) => {
                      // The second press of a double one would turn it back to what it was.
                      if (!isRepeated(event)) {
                        onSay('');
                        setEditingOn(!editing);
                      }
                    }}
                  >
                    {editing ? 'Done' : 'Edit'}
                  </button>
                )}
              </div>
            )}
            {tiles.length === 0 ? (
              <p>Nothing to catch yet.</p>
            ) : (
              <Tiles
                tiles={tiles}
                picked={tile?.id}
                stays={editing ? stays : null}
                onPress={(one) => (editing ? toggle(one, true) : pick({ form: form.key, tile: one.id }))}
              />
            )}
            {costumes.length > 0 && (
              <Costumes
                key={form.key}
                form={form.key}
                costumes={costumes}
                picked={costume?.title}
                editing={editing}
                onPress={(title) =>
                  editing
                    ? sayAmongTiles(UNMARKED.costume)
                    : pick({ form: form.key, costume: title === costume?.title ? undefined : title, tile: PLAIN })
                }
                onSay={sayAmongTiles}
              />
            )}
            {entry.released && writeable(entry.name) && (
              <a class="outlined" href={toHash('search', dexFragment(entry.dex))}>
                See all {entry.name}
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
