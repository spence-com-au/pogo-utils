/**
 * The Battle page: Team Leader training or GO Battle League battles played on the phone, as `pnpm battle run` plays
 * them, from the browser. The phone connected from the phone button is lent to the battle's Worker for the run, which
 * plays it there, where a hidden tab's timers are not held back, and tells the page what it does: how the run stands,
 * the two sides of the battle and what each does, laid out as the terminal lays out its panel, with the phone's screen
 * beside them.
 *
 * The run is the document's rather than the page's, in `session.ts`, so it goes on while another tab is open and is
 * found again, Stop and all, on coming back. What was typed into the form is the fragment's, as on the Pokédex page, so
 * Back brings it back as it was left.
 */

import { type ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { useSession, session, type Told } from '../battle/session.js';
import { greyed } from '../focus.js';
import { DEMO_BATTLE } from '../generated.js';
import { DEMO_SERIAL, phoneStore, usePhone } from '../phone-store.js';
import { usePhoneTurn, whereabouts } from '../phone-turn.js';
import { currentPlatform } from '../platform.js';
import { capitalise } from '../pokemon/names.js';
import { replaceQuery, writeTitle } from '../router.js';
import { LEADERS, LEAGUES, type Mode } from '../tools/battle/menus.mts';
import { OptionError, readOptions, type Asked } from '../tools/battle/options.mts';
import { PARTY, summary, type Fight, type Side } from '../tools/battle/reporter.mts';
import { noBattles, noWebUsb } from '../core/browser/usb-support.js';
import { type Image } from '../core/png.mts';
import { UsbDebugging } from '../usb-debugging.js';

/**
 * Why this browser cannot connect a phone, and why it cannot play a battle on any, or null where it can: fixed for the
 * page's life, so asked once.
 */
const unsupported = noWebUsb();
const unplayable = noBattles();

/**
 * The form as typed: every field, whichever mode leaves it out. Each mode has its own league, Training's one of three
 * and GO Battle League's any name, so that switching modes leaves neither holding the other's.
 */
export interface Fields {
  mode: 'training' | 'gbl';
  leader: string;
  league: string;
  gblLeague: string;
  party: string;
  recheck: 'no' | 'yes';
  count: string;
}

/** The form before anything is typed. */
const DEFAULTS: Fields = {
  mode: 'training',
  leader: 'spark',
  league: 'great',
  gblLeague: '',
  party: '',
  recheck: 'no',
  count: '',
};

/** What each option is called on the page, which a refusal reads after as `--count` reads on the command line. */
const LABELS: Record<keyof Asked, string> = {
  mode: 'Mode',
  leader: 'Leader',
  league: 'League',
  party: 'Party',
  recheck: 'Recheck',
  count: 'Count',
};

/**
 * The options the form asks for, as `pnpm battle run`'s flags would: a leader for Training alone and a party for GO
 * Battle League alone, whatever was typed into the other's field before the mode changed, and a blank party or count
 * as one not given, which is whichever party the screen opens on, and battles until stopped. Only a party named is
 * rechecked, the tick standing for when one is typed again.
 */
export function askedOf({ mode, leader, league, gblLeague, party, recheck, count }: Fields): Asked {
  return {
    mode,
    league: mode === 'training' ? league : gblLeague,
    ...(mode === 'training' ? { leader } : party.trim() && { party, recheck: recheck === 'yes' }),
    ...(count.trim() && { count: count.trim() }),
  };
}

/**
 * The form read as a run, or why it cannot be: the CLI's rules and words, each refusal headed by its field's label.
 */
export function optionsOf(fields: Fields): ReturnType<typeof readOptions> | { refused: string } {
  try {
    return readOptions(askedOf(fields));
  } catch (error) {
    if (error instanceof OptionError) {
      return { refused: `${LABELS[error.option]} ${error.says}.` };
    }

    throw error;
  }
}

/** `fields` showing the run asked for, as `optionsOf` would read it back. */
export function fieldsOf({ mode, count }: { mode: Mode; count: number }, fields: Fields): Fields {
  return {
    ...fields,
    ...(mode.mode === 'training'
      ? { mode: 'training', leader: mode.leader, league: mode.league }
      : { mode: 'gbl', gblLeague: mode.league, party: mode.party ?? '', recheck: mode.recheck ? 'yes' : 'no' }),
    count: count === Infinity ? '' : String(count),
  };
}

/** The form as a fragment carries it: each field that is not at its default. */
export function toFragment(fields: Fields): string {
  const names = Object.keys(DEFAULTS) as (keyof Fields)[];
  const typed = names.filter((name) => fields[name] !== DEFAULTS[name]);

  return new URLSearchParams(typed.map((name) => [name, fields[name]])).toString();
}

/** The form a fragment carries, a choice it names that the form does not offer read as the default. */
export function fromFragment(fragment: string): Fields {
  const params = new URLSearchParams(fragment);
  const typed = (name: keyof Fields) => params.get(name) ?? DEFAULTS[name];
  const chosen = (name: keyof Fields, offered: readonly string[]) =>
    offered.find((one) => one === params.get(name)) ?? DEFAULTS[name];

  return {
    mode: params.get('mode') === 'gbl' ? 'gbl' : 'training',
    leader: chosen('leader', LEADERS),
    league: chosen('league', LEAGUES),
    gblLeague: typed('gblLeague'),
    party: typed('party'),
    recheck: params.get('recheck') === 'yes' ? 'yes' : 'no',
    count: typed('count'),
  };
}

/**
 * The form an arrival opens: the one its fragment carries, or on a bare fragment, as a tab links, the one the run under
 * way was started with, where there is one, so that the form does not go blank as the run stops.
 */
export const arrived = (fragment: string, running: { mode: Mode; count: number } | undefined): Fields =>
  running && !fragment ? fieldsOf(running, DEFAULTS) : fromFragment(fragment);

/**
 * How often the canvas asks the Worker for a frame, in milliseconds: ten a second, as the terminal's panel draws the
 * phone, each a megabyte cloned across the Worker's boundary.
 */
const PICTURE_MS = 100;

/** How many of each side's events and of the run's own the panel shows, the latest last. */
const SHOWN = 200;
const RUN_SHOWN = 8;

/** `image` drawn into `canvas`, sized to it. */
function draw(canvas: HTMLCanvasElement, { width, height, data }: Image) {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const pixels = new Uint8ClampedArray(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength);

  canvas.getContext('2d')?.putImageData(new ImageData(pixels, width, height), 0, 0);
}

/**
 * The phone's screen on a canvas while a run goes on, and its last frame once it is over, whichever page was open as it
 * ended. Frames are asked for by animation frame, which a hidden page is given none of, so a page out of sight asks the
 * Worker for nothing while its run plays on, and asks again once it is looked at.
 */
function Phone() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { phase } = session;
  const run = 'run' in phase ? phase.run : undefined;
  const over = phase.kind === 'over';

  useEffect(() => {
    if (!run) {
      return;
    }

    let asking = false;
    let askedAt = -Infinity;
    let next = requestAnimationFrame(function look(now) {
      if (!over) {
        next = requestAnimationFrame(look);
      }

      if (asking || now - askedAt < PICTURE_MS) {
        return;
      }

      asking = true;
      askedAt = now;

      void run.frame().then((image) => {
        asking = false;

        if (image && canvas.current) {
          draw(canvas.current, image);
        }
      });
    });

    return () => cancelAnimationFrame(next);
  }, [run, over]);

  return <canvas class="screen" ref={canvas} width={9} height={19} aria-label="The phone’s screen" />;
}

/**
 * `on` of `of` drawn as dots, as the game draws shields and Poké Balls, or each dashed where `on` is unread: the
 * terminal's `●` and `◓`, which a page's fonts draw unevenly.
 */
const Dots = (props: { class: string; of: number; on: number | null; label: string }) => (
  <span class={props.class} role="img" aria-label={`${props.on ?? '?'} ${props.label}`}>
    {Array.from({ length: props.of }, (_, i) => (
      <i key={i} class={props.on === null ? 'unread' : i < props.on ? 'on' : undefined} />
    ))}
  </span>
);

/** One side as the terminal's panel draws it: name, how strong, its HP and the party it has left. */
function SideOf({ side, title, children }: { side: Side; title: string; children?: ComponentChildren }) {
  const { hp, left, shields } = side;

  return (
    <div class="side">
      <h3>{title}</h3>
      <p class="name">
        <strong>{side.species ?? '?'}</strong> <span>CP {side.cp ?? '?'}</span>
      </p>
      <div
        class="hp"
        role="meter"
        aria-label="HP"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={hp === null ? undefined : Math.round(hp * 100)}
      >
        <span style={{ width: `${Math.round((hp ?? 0) * 100)}%` }} />
      </div>
      <p class="strength">
        <span>{hp === null ? '?' : Math.round(hp * 100)}%</span>
        <Dots class="shields" of={2} on={shields} label="shields left" />
        <Dots class="balls" of={PARTY} on={left} label={`of ${PARTY} Pokémon left`} />
      </p>
      {children}
    </div>
  );
}

/** The battle under way, ours at the left and theirs at the right, and what is to be done in it. */
function Battle({ fight }: { fight: Fight | undefined }) {
  if (!fight) {
    return <p class="none">No battle yet.</p>;
  }

  return (
    <div class="sides">
      <SideOf side={fight.own} title="Ours">
        {fight.ourEnergy && <p>about {fight.ourEnergy.energy} energy</p>}
        <p>{fight.moves.join(', ') || 'moves not read yet'}</p>
        <p>
          {fight.bait ? 'baiting with' : 'throwing'} {fight.throwing ?? 'the first ready'}
        </p>
        <p>{fight.shield ? 'shielding' : 'not shielding'}</p>
      </SideOf>
      <SideOf side={fight.opponent} title="Theirs">
        {fight.energy && <p>about {fight.energy.energy} energy</p>}
      </SideOf>
    </div>
  );
}

/** An event, with why after it drawn as less to read. */
const Line = ({ told: { line, why } }: { told: Told }) => (
  <>
    {line}
    {why && <span class="why">: {why}</span>}
  </>
);

/**
 * The panel the terminal draws, less what is there for debugging: how the run stands above, the battle and what each
 * side did, ours at the left and theirs at the right, and what the run did between battles below.
 */
function Panel() {
  const { phase, status, told } = session;
  const sides = told.filter(({ side }) => side).slice(-SHOWN);
  const runs = told.filter(({ side }) => !side).slice(-RUN_SHOWN);

  return (
    <section class="panel">
      <p class="summary">{summary(status, phase.kind === 'over', false)}</p>
      <Battle fight={status?.fight} />
      {/*
       * Newest at the foot, kept in view by laying the list out from the foot up. Each line is its event's own element,
       * which the browser holds in place for a reader who has scrolled up, as more go in under it.
       */}
      {sides.length > 0 && (
        <ol class="did">
          {sides.reverse().map((one) => (
            <li key={one} class={one.side}>
              <Line told={one} />
            </li>
          ))}
        </ol>
      )}
      {runs.length > 0 && (
        <ol class="runs">
          {runs.map((one, i) => (
            <li key={i}>
              <Line told={one} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default function BattlePage({ query: fragment }: { query: string }) {
  const { phase, playing } = useSession();
  const phone = usePhone();
  const { elsewhere } = usePhoneTurn();

  const busy = phase.kind === 'connecting' || phase.kind === 'running';
  const running = busy ? playing : undefined;
  const ready = !busy && phone !== null && unplayable === null;

  const [fields, setFields] = useState(() => arrived(fragment, running));
  const [refused, setRefused] = useState<string | null>(null);

  const mine = toFragment(fields);

  // A link or Back from one form to another hands the page a new query rather than building it again.
  useLayoutEffect(() => {
    setFields(arrived(fragment, running));
  }, [fragment]);

  // Keyed on the fragment for the reason the Pokédex page's is: on the render a link arrives on, the fields are still
  // the previous visit's.
  useLayoutEffect(() => {
    replaceQuery('battle', mine);
  }, [mine]);

  useLayoutEffect(() => writeTitle('battle'));

  // The demo phone plays the one battle it recorded, whatever is asked of it, so the form says which and is held there.
  // A run under way shows what it was started with instead, since its phone is lent to it rather than held here.
  const demo = phone?.serial === DEMO_SERIAL;
  const shown: Fields = running
    ? fieldsOf(running, fields)
    : demo
      ? { ...fields, mode: 'training', leader: DEMO_BATTLE.leader, league: DEMO_BATTLE.league }
      : fields;
  const recorded = demo && !busy ? 'The demo phone only plays its recorded battle' : undefined;

  // A refusal is of the form as it was when Start was pressed, so any change to the form takes it down. A layout
  // effect, as an ordinary one waits for a paint and could then take down the refusal of an Enter right behind the last
  // keystroke.
  useLayoutEffect(() => setRefused(null), [toFragment(shown)]);

  const field = (name: keyof Fields) => (event: Event) =>
    setFields({ ...fields, [name]: (event.currentTarget as HTMLInputElement | HTMLSelectElement).value });

  function start(event: SubmitEvent) {
    event.preventDefault();

    if (!ready) {
      return;
    }

    const options = optionsOf(shown);

    if ('refused' in options) {
      setRefused(options.refused);
      return;
    }

    // Enter in a field presses Start too, and the run disables the field, which would drop the focus.
    event.submitter?.focus({ preventScroll: true });

    void session.start(phoneStore, options);
  }

  const state =
    phase.kind === 'connecting'
      ? phase.message
      : phase.kind === 'running'
        ? phase.stopping
          ? 'Stopping and restoring the phone’s settings…'
          : 'Running. Leave the phone alone until it stops.'
        : unplayable !== null
          ? unplayable
          : demo
            ? 'Ready on the demo phone, which replays a recorded Training battle.'
            : phone
              ? `Ready to play on ${phone.name}.`
              : elsewhere?.lent || elsewhere?.busy
                ? `${whereabouts(elsewhere)}.`
                : elsewhere
                  ? `${whereabouts(elsewhere)}. Use it here with 📱 in the top bar.`
                  : unsupported !== null
                    ? `${unsupported} Or try the demo phone with 📱 in the top bar.`
                    : 'No phone connected. Connect one, or try the demo phone, with 📱 in the top bar.';

  return (
    <>
      <header class="page">
        <h1 class="sr">Battle</h1>
        <p class="sub">
          Play Team Leader training or GO Battle League battles on an Android phone.{' '}
          {currentPlatform() === 'other' && (
            <>
              Plug it in by USB with <UsbDebugging /> on{unplayable === null && ', or try the demo phone'}.{' '}
            </>
          )}
          The page watches the screen and taps through each battle and the menus between them, starting from the map or
          anywhere in between.
        </p>
      </header>

      <main class="battle">
        <form class="panel options" onSubmit={start}>
          <div class="fields">
            <label>
              Mode
              <select value={shown.mode} disabled={busy || demo} title={recorded} onChange={field('mode')}>
                <option value="training">Team Leader training</option>
                <option value="gbl">GO Battle League</option>
              </select>
            </label>

            {shown.mode === 'training' ? (
              <>
                <label>
                  Leader
                  <select value={shown.leader} disabled={busy || demo} title={recorded} onChange={field('leader')}>
                    {LEADERS.map((leader) => (
                      <option key={leader} value={leader}>
                        {capitalise(leader)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  League
                  <select value={shown.league} disabled={busy || demo} title={recorded} onChange={field('league')}>
                    {LEAGUES.map((league) => (
                      <option key={league} value={league}>
                        {capitalise(league)} League
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : (
              <>
                <label>
                  League
                  <input
                    type="text"
                    autocomplete="off"
                    placeholder="ultra, fantasy cup…"
                    value={shown.gblLeague}
                    disabled={busy}
                    onInput={field('gblLeague')}
                  />
                </label>
                <label>
                  Party
                  <input
                    type="text"
                    autocomplete="off"
                    placeholder="the one already selected"
                    value={shown.party}
                    disabled={busy}
                    onInput={field('party')}
                  />
                </label>
              </>
            )}

            <label>
              Count
              <input
                type="text"
                inputMode="numeric"
                autocomplete="off"
                placeholder="until stopped"
                value={shown.count}
                disabled={busy}
                onInput={field('count')}
              />
            </label>
          </div>

          {shown.mode === 'gbl' && (
            <label class="recheck">
              <input
                type="checkbox"
                checked={shown.recheck === 'yes'}
                disabled={busy || !shown.party.trim()}
                onChange={(event) => setFields({ ...fields, recheck: event.currentTarget.checked ? 'yes' : 'no' })}
              />
              <span>
                Recheck the party’s Pokémon
                <span class="note">
                  The Pokémon in a party you name are remembered. Tick this after changing one or its moves.
                </span>
              </span>
            </label>
          )}

          <div class="actions">
            <button class="run" type="submit" aria-disabled={!ready}>
              Start
            </button>
            <button class="ghost" type="button" {...greyed(!busy || phase.stopping, () => session.stop())}>
              Stop
            </button>
          </div>

          {refused && (
            <p class="status err" role="alert">
              {refused}
            </p>
          )}
        </form>

        <p class={phase.kind === 'over' && phase.failed ? 'status err' : 'status'} role="status">
          {phase.kind === 'over' ? phase.lines.map((line) => <span key={line}>{line}</span>) : state}
        </p>

        {/* Start cannot be pressed with no phone held, and how the last run ended does not say so. */}
        {phase.kind === 'over' && phone === null && (
          <p class="status" role="status">
            {state}
          </p>
        )}

        {'run' in phase && (
          <div class="arena">
            <Phone />
            <Panel />
          </div>
        )}
      </main>
    </>
  );
}
