/**
 * The game master the tests read: a copy of `data/game-master.json` that stays put when the site's file follows
 * upstream. A re-vend moves numbers the tests pin, a move's power or how many forms there are, and the captures the
 * readers are tested on are frames of the game as it stood when they were taken, so a test reading the site's file
 * would fail on a re-vend that broke nothing. Keeping the two apart is what lets a re-vend land on `master` unreviewed.
 *
 * Refresh it by copying `data/game-master.json` over it when a test needs something newer, and fix whatever pins move
 * in the same commit. A table the copy predates can be copied in on its own, which moves no pin, as `locationCards`
 * was. A test of the site's file itself — that every form has a silhouette, that a legacy move reaches
 * only itself — reads that file instead, since its point is to fail when upstream moves.
 */

import { type GameData } from '../core/game-master.mts';
import { fixture } from './fixture.mts';

export const GAME_MASTER_FIXTURE = new URL('game-master.json', import.meta.url);

export const DATA = JSON.parse(new TextDecoder().decode(fixture(GAME_MASTER_FIXTURE))) as GameData;
