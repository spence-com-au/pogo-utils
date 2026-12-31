/**
 * The way from the map to the game's main menu, as every tool that takes it knows it: the button that opens the menu
 * and the labels the menu is known by. Where on the button to tap, and how many of the labels are enough, is each
 * tool's own to say.
 */

import type { Point } from './layout.mts';
import { fold, type Line } from './ocr.mts';

/** The middle of the map's Poké Ball, which opens the main menu: across, and widths from the foot of the screen. */
export const MAP_BALL: Point = [0.5, -0.1436];

const POKEDEX = 'pokedex';

/** The main menu's labels beside BATTLE's, which the Battle tab's header holds too, as `fold` leaves each. */
export const MAIN_LABELS: readonly string[] = [POKEDEX, 'pokemon', 'shop', 'items'];

/**
 * The POKÉDEX button's label, which OCR reads where it can miss the others: off the Pixel 8 Pro's
 * `src/tools/search/fixtures/menu.png` it reads no POKÉMON. As a line of its own, since the map can hold the word too.
 */
export const menuLabel = (lines: readonly Line[]) => lines.find((line) => fold(line.text) === POKEDEX);
