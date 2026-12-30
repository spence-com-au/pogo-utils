import { DATA, disc, fightThen, fixture, minigameNoneFainted, painted, pasted, xerneas } from './node/test-run.mts';
import { type Point } from './layout.mts';
import { Player } from './play.mts';
import { type FrameKind } from './recognise.mts';
import { RetapTrial } from './retap-trial.mts';
import { expect, test } from 'vitest';

const FRAME_MS = 20;
const BUTTON: Point = [0.5, 0.9];

/**
 * A fight of throws, each tapped by a `Player` as its button lights 1s into the fight and gone `goes` milliseconds
 * after, one every 10s, the opponent's prompt coming `overtakes` after the light where it does: when each was tapped
 * after its light, and what the trial told of them.
 */
function fought(throws: readonly { goes: number; overtakes?: number }[]) {
  const told: string[] = [];
  const trial = new RetapTrial(DATA, (line, _side, why) => told.push(`${line}: ${why ?? ''}`));
  const player = new Player({ width: 360, height: 760 });

  const taps = throws.map(({ goes, overtakes = Infinity }, i) => {
    const from = i * 10_000;
    const tapped: number[] = [];

    for (let ms = 0; ms < 9_000; ms += FRAME_MS) {
      const now = from + ms;
      const since = ms - 1_000;
      const prompted = since >= overtakes && since < overtakes + 200;
      const lit = since >= 0 && since < goes && !prompted ? [BUTTON] : [];
      const frameKind: FrameKind = prompted ? 'shield' : lit.length > 0 ? 'charged' : since < 0 ? 'battle' : 'playing';

      if (prompted) {
        trial.overtaken();
      }

      const pending = tapped.length > 0 && since < goes + 3_500;
      const playing = since >= goes + 3_500 && since < goes + 3_500 + FRAME_MS;
      const retapMs = trial.see(now, { frameKind, lit: lit.map(([x]) => x), pending, playing, fast: 'Geomancy' });
      const action = player.next(frameKind, now, { ready: lit, shield: false, retapMs });

      if (action.kind === 'tap') {
        trial.tapped(now, action.at[0], 'Moonblast');
        tapped.push(since);
      }
    }

    return tapped;
  });

  return { taps, told };
}

test('taps every other throw still waiting half a second on, and again when the usual tap would come', () => {
  const { taps, told } = fought([{ goes: 1_300 }, { goes: 1_300 }, { goes: 2_300 }, { goes: 2_300 }]);

  expect(taps).toEqual([
    [20, 520, 1020],
    [20, 1020],
    [20, 520, 1020, 2020],
    [20, 1020, 2020],
  ]);
  expect(told.slice(0, 2)).toEqual([
    'retap trial, second tap at 0.5s: Moonblast lit by Geomancy (3 turns) 1.00s into the fight, tapped at 0.02s, 0.52s, 1.02s, gone at 1.30s',
    'retap trial, second tap at 1s: Moonblast lit by Geomancy (3 turns) 1.00s into the fight, tapped at 0.02s, 1.02s, gone at 1.30s',
  ]);
});

test('gives no turn to a throw gone on its first tap', () => {
  const { taps, told } = fought([{ goes: 1_300 }, { goes: 200 }, { goes: 1_300 }]);

  expect(taps).toEqual([[20, 520, 1020], [20], [20, 1020]]);
  expect(told[1]).toMatch(/^retap trial, no second tap due: .* gone at 0\.20s$/);
});

test('says where the opponent threw first, and hurries no throw waiting behind theirs', () => {
  const { taps, told } = fought([{ goes: 1_300, overtakes: 100 }]);

  expect(taps[0]).toHaveLength(2);
  expect(told).toHaveLength(1);
  expect(told[0]).toMatch(/^retap trial, no second tap due: .*, the opponent throwing first$/);
});

const XERNEAS_LIT = 'charged-pixel8-xerneas-not-very-effective';

/** Xerneas filling for 1.5s, then with both buttons lit, still so for 1.3s after a tap, and then the minigame. */
const waiting = () => {
  const lit = pasted(xerneas(), fixture(XERNEAS_LIT), [0.1, 1.86, 0.9, 2.16]);
  const discs = painted(painted(xerneas(), [200, 120, 190], disc(0.31, 39, 50)), [190, 60, 80], disc(0.69, 39, 45));

  return {
    next: { frame: pasted(discs, fixture(XERNEAS_LIT), [0, 745 / 360, 1, 802 / 360]), lasts: { ms: 1500, to: 'lit' } },
    lit: { frame: lit, tap: [0.31, 0.69].map((x) => ({ at: [x, 0.895] as const, to: 'waiting' })) },
    waiting: { frame: lit, lasts: { ms: 1300, to: 'minigame' } },
    minigame: minigameNoneFainted(),
  };
};

test.each([
  ['twice more, telling the trial', true, 2, 1],
  ['once more, telling nothing of it', false, 1, 0],
])('a run taps a throw still waiting 1.3s on %s', async (_, retapTrial, again, trialled) => {
  const { events } = await fightThen(waiting(), { mode: { mode: 'gbl', league: 'master' }, retapTrial });

  expect(events.filter((line) => line.includes('its button still lit'))).toHaveLength(again);
  expect(events.filter((line) => line.startsWith('own: retap trial'))).toHaveLength(trialled);
  expect(events.filter((line) => line.startsWith('own: threw'))).toHaveLength(1);
});
