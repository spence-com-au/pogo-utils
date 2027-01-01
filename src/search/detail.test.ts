/**
 * What the Search page's detail dialog says about one Pokémon from the made-up export, where its arrows step, which
 * Pokémon it stays on and which marks its card has.
 */

import type { GameData } from '../core/game-master.mts';
import { holding, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import type { Row } from '../tools/inventory/snapshot.mts';
import { badgesOf, cardLabel, dayOf, foundAgain, pokedexLink, sectionsOf, stepFrom, type Fact } from './detail.js';
import { expect, test } from 'vitest';

function row(index: number): Row {
  const found = ROWS.find((one) => one.index === index);

  if (!found) {
    throw new Error(`the fixture has no row ${index}`);
  }

  return found;
}

/** Each fact as one line of text, so a whole dialog reads as a short table in a failure. */
function said(fact: Fact): string {
  switch (fact.kind) {
    case 'text':
      return `${fact.label}: ${fact.text}`;
    case 'ivs':
      return `${fact.label}: ${fact.ivs.attack}/${fact.ivs.defense}/${fact.ivs.stamina}`;
    case 'moves':
      return `${fact.label}: ${fact.moves.map(({ name, legacy }) => (legacy ? `${name} (legacy)` : name)).join(', ')}`;
    case 'pills':
      return `${fact.label}: [${fact.pills.join('] [')}]`;
    case 'lines':
      return `${fact.label}: ${fact.lines.join(' | ')}`;
  }
}

/** Pinned, so the dates read the same on every machine. */
const AU = { locale: 'en-AU', timeZone: 'UTC' };

const dialog = (one: Row) =>
  Object.fromEntries(sectionsOf(one, null, AU).map(({ title, facts }) => [title, facts.map(said)]));

test('lays out what the export holds of a Pokémon, section by section', () => {
  expect(dialog(row(2))).toEqual({
    Stats: ['IVs: 15/15/15', 'Level: 25', 'HP: 120', 'Weight: 34.00 kg', 'Height: 1.30 m', 'Size: XL'],
    Moves: ['Fast: Quick Attack', 'Charged: Discharge, Focus Blast'],
    Identity: [
      'Species: Alolan Marowak',
      'Gender: Female',
      'Types: Fire / Ghost',
      'Background: Barcelona City Safari 2023',
    ],
    History: [
      'Caught: 13 Sept 2020',
      'Caught in: Spain',
      'Origin: Raid',
      'Ball: Premier Ball',
      'Traded: 15 Apr 2022',
      'Party Play: Caught in a party',
      'Walked as buddy: 4 km',
    ],
    Status: ['Tags: [Trade]'],
  });
});

test('puts who it is first, then its stats', () => {
  const titles = (data: GameData | null) => sectionsOf(row(2), data, AU).map(({ title }) => title);

  expect(titles(DATA)).toEqual(['Identity', 'Stats', 'Worked out', 'Moves', 'History', 'Status']);
  expect(titles(null), 'before the game data has come').toEqual(['Identity', 'Stats', 'Moves', 'History', 'Status']);
});

test('leaves out a row with nothing to say, and a section with no rows left', () => {
  const bare: Row = {
    ...row(1),
    gender: 'none',
    size: null,
    tags: [],
    slots: [null, null, null],
    origin: 'none',
    events: [],
    ball: 'none',
  };

  const sections = dialog(bare);

  expect(sections['Moves']).toBeUndefined();
  expect(sections['Status']).toBeUndefined();
  expect(sections['Stats']).not.toContainEqual(expect.stringMatching(/^Size/));
  expect(sections['Identity']).toEqual(['Species: Pikachu', 'Types: Electric']);
  expect(sections['History']).toEqual(['Caught: 14 Nov 2023']);
});

test('names the background, or its kind where the game data has no name for it', () => {
  const background = (over: Partial<Row>) =>
    dialog({ ...row(1), ...over })['Identity']?.find((line) => line.startsWith('Background'));

  expect(background({ background: 'special', backgroundName: 'Season 19 2025' })).toBe('Background: Season 19 2025');
  expect(background({ background: 'location', backgroundName: null })).toBe('Background: Location background');
  expect(background({ background: null, backgroundName: null })).toBe('Background: Unknown background');
  expect(background({ background: 'none', backgroundName: null })).toBeUndefined();
});

test('says how it was caught, and the events it was caught under', () => {
  const history = (over: Partial<Row>) => dialog({ ...row(1), ball: 'none', ...over })['History'];

  expect(history({ origin: 'wild', events: [] })).toEqual(['Caught: 14 Nov 2023', 'Origin: Wild']);
  expect(history({ origin: 'invasion', events: ['gofest2026'] })).toContain('Origin: Team GO Rocket');
  expect(history({ origin: 'stampcollection', events: [] })).toContain('Origin: Stamp Rally');
  expect(history({ origin: 'none', events: ['safari_city_2026_munich_title'] })).toEqual([
    'Caught: 14 Nov 2023',
    'Event: Safari City 2026 Munich',
  ]);
  expect(history({ origin: null, events: ['gofest2021_day1', 'badge_gotour2022'] })).toEqual([
    'Caught: 14 Nov 2023',
    'Events: GO Fest 2021 Day 1, GO Tour 2022',
  ]);
});

test('says the country it was caught in, or its Egg came from, and nothing where there is none', () => {
  const place = (one: Row) => dialog(one)['History']?.filter((line) => /^(?:Caught in|Egg from):/.test(line));

  // The fixture's Venusaur hatched, and its Unown has no place.
  expect(place(row(2))).toEqual(['Caught in: Spain']);
  expect(place(row(6))).toEqual(['Egg from: United Kingdom']);
  expect(place(row(3))).toEqual([]);
});

test('says when it was traded and who it came from, and nothing for one never traded', () => {
  const history = (over: Partial<Row>) =>
    dialog({ ...row(1), origin: 'none', events: [], ball: 'none', ...over })['History'];

  expect(history({ tradedAt: 1650000000000, tradedFrom: 'MadeUpFriend' })).toEqual([
    'Caught: 14 Nov 2023',
    'Traded: 15 Apr 2022, from MadeUpFriend',
  ]);
  expect(history({ tradedAt: 1650000000000, tradedFrom: null })).toEqual([
    'Caught: 14 Nov 2023',
    'Traded: 15 Apr 2022',
  ]);
  expect(history({ tradedAt: null })).toEqual(['Caught: 14 Nov 2023']);
});

test('says it hatched once, from its origin where the game recorded one', () => {
  const history = (over: Partial<Row>) => dialog({ ...row(1), events: [], ...over })['History'];

  expect(history({ origin: 'egg', hatched: true })).toEqual(['Caught: 14 Nov 2023', 'Origin: Egg']);
  expect(history({ origin: 'none', hatched: true })).toEqual(['Caught: 14 Nov 2023', 'Hatched: Yes']);
});

test('names the ball it was caught in, and none for one the export names no ball for or that hatched', () => {
  const ball = (one: Row) => dialog(one)['History']?.find((line) => line.startsWith('Ball'));

  // The fixture's Unown, and its Venusaur, which hatched with the Poké Ball the export gives every hatched one.
  expect(ball(row(3))).toBe('Ball: Master Ball');
  expect(row(6)).toMatchObject({ hatched: true, ball: 'Poké Ball' });
  expect(ball(row(6))).toBeUndefined();

  expect(ball({ ...row(3), ball: 'none' })).toBeUndefined();
  expect(ball({ ...row(3), ball: null })).toBeUndefined();
});

test('says it has Mega Evolved, to what level where the export gives one, and nothing where it never has', () => {
  const mega = (over: Partial<Row>) =>
    dialog({ ...row(1), ...over })['History']?.find((line) => /^(Mega|Primal)/.test(line));

  expect(dialog(row(6))['History']).toContain('Mega Evolved: Mega Level 2');

  // The export gives no level for a species with a Mega X and Y.
  expect(mega({ megaEvolved: [3, 2], megaLevel: null })).toBe('Mega Evolved: Yes');
  expect(mega({ megaEvolved: [4], megaLevel: 3 })).toBe('Primal Reversion: Primal Level 3');
  expect(mega({ megaEvolved: [4], megaLevel: null })).toBe('Primal Reversion: Yes');
  expect(mega({})).toBeUndefined();
});

test('says what has been put into it, and nothing where nothing has', () => {
  const history = (over: Partial<Row>) =>
    dialog({ ...row(1), origin: 'none', events: [], ball: 'none', ...over })['History']?.slice(1);

  expect(history({})).toEqual([]);

  expect(
    history({
      bestBuddy: true,
      powerUps: 40,
      walkedKm: 1180,
      buddyCandy: 275,
      battles: { total: 2750, won: 1480 },
      teams: [
        { league: 'Great League', name: 'Bubbles' },
        { league: null, name: 'Unnamed' },
      ],
    }),
  ).toEqual([
    'Best Buddy: Yes',
    'Power-ups: 40',
    'Walked as buddy: 1,180 km, 275 Candy',
    'Trainer Battles: 2,750, won 1,480',
    'Battle teams: Great League · Bubbles, Unnamed',
  ]);

  expect(
    history({
      walkedKm: 2,
      battles: { total: 1, won: 0 },
      teams: [{ league: 'Max Battle', name: 'Bubbles' }],
    }),
  ).toEqual(['Walked as buddy: 2 km', 'Trainer Battles: 1, won 0', 'Battle team: Max Battle · Bubbles']);
});

test('lists the levels of the Max moves it has unlocked, as the search finds them', () => {
  const max = (over: Partial<Row>) =>
    dialog({ ...row(1), ...over })['Moves']?.find((line) => line.startsWith('Max moves'));

  // The fixture's Charmander, whose Max Guard is locked.
  expect(dialog(row(5))['Moves']).toContain('Max moves: Attack 2, Spirit 1');
  expect(max({ max: 'gigantamax', maxMoves: { attack: 3, guard: 2, spirit: 1 } })).toBe(
    'Max moves: Attack 3, Guard 2, Spirit 1',
  );

  // Every Max Pokémon has its attack, one the export lists no Max move for included.
  expect(max({ max: 'dynamax', maxMoves: { attack: 0, guard: 0, spirit: 0 } })).toBe('Max moves: Attack 1');

  // An Eternatus, whose Max moves the export lists without marking it as able to Dynamax.
  expect(max({ max: null, maxMoves: { attack: 3, guard: 0, spirit: 0 } })).toBe('Max moves: Attack 3');
  expect(max({})).toBeUndefined();
});

test('marks a move that can no longer be learned, by the species and form it is on', () => {
  const moves = (over: Partial<Row>, ...held: [string | number, string, string?]) =>
    dialog(holding({ ...row(1), ...over }, ...held))['Moves'];

  // Pikachu (dex 25) is the fixture's row.
  expect(moves({}, 'Thunder Shock', 'Grass Knot', 'Thunderbolt')).toEqual([
    'Fast: Thunder Shock',
    'Charged: Grass Knot (legacy), Thunderbolt',
  ]);

  // The same move on a species that never held it as a legacy one.
  expect(moves({ dex: 1 }, 0, 'Grass Knot')).toEqual(['Charged: Grass Knot']);

  // Only the form tells these two apart, so a form dropped or taken from the wrong field changes one of them.
  const tornadus = { dex: 641, species: 'Tornadus' };

  expect(moves({ ...tornadus, form: 'Incarnate' }, 0, 'Bleakwind Storm')).toEqual([
    'Charged: Bleakwind Storm (legacy)',
  ]);
  expect(moves({ ...tornadus, form: 'Therian' }, 0, 'Bleakwind Storm')).toEqual(['Charged: Bleakwind Storm']);
});

test('says a slot holds a move the game data does not know yet, and nothing of an empty one', () => {
  const moves = (...held: [string | number, string | number, (string | number)?]) =>
    dialog(holding(row(1), ...held))['Moves'];

  expect(moves(99999, 'Discharge')).toEqual(['Fast: Unknown move', 'Charged: Discharge']);
  expect(moves('Quick Attack', 99999)).toEqual(['Fast: Quick Attack', 'Charged: Unknown move']);
  expect(moves('Quick Attack', 'Discharge', 99999)).toEqual(['Fast: Quick Attack', 'Charged: Discharge, Unknown move']);
  expect(moves(0, 'Discharge')).toEqual(['Charged: Discharge']);
  expect(moves('Quick Attack', 0)).toEqual(['Fast: Quick Attack']);
});

test('says Genderless for a Pokémon the game gave no gender', () => {
  // The fixture's Unown, whose export gives it gender 3.
  expect(dialog(row(3))['Identity']).toContain('Gender: Genderless');
});

test('names the nickname beside the species it stands in for', () => {
  expect(dialog({ ...row(1), nickname: 'Sparky' })['Identity']).toEqual([
    'Nickname: Sparky',
    'Species: Pikachu',
    'Gender: Male',
    'Types: Electric',
  ]);
});

test('names a costume the export settled on, and every one it might be where it did not', () => {
  expect(dialog({ ...row(1), costume: ['Gofest 2026 Cap Red'] })['Identity']).toContain(
    'Costume: GO Fest 2026 Cap Red',
  );
  expect(dialog({ ...row(1), costume: ['Jan 2020', 'Copy 2019'] })['Identity']).toContain(
    'Costume: One of: Jan 2020, Clone',
  );
  expect(dialog({ ...row(1), dex: 150, species: 'Mewtwo', costume: ['A'] })['Identity']).toEqual(
    expect.arrayContaining(['Species: Mewtwo', 'Costume: Armored']),
  );
  expect(dialog({ ...row(1), costume: null })['Identity']).not.toContainEqual(expect.stringMatching(/^Costume/));
});

test('shows the level with its boost, as the game and the CP do', () => {
  expect(dialog({ ...row(1), level: 51, unboostedLevel: 50, bestBuddy: true })).toMatchObject({
    Stats: expect.arrayContaining(['Level: 51']),
    History: expect.arrayContaining(['Best Buddy: Yes']),
  });
  expect(dialog({ ...row(1), level: 40.5 })['Stats']).toContain('Level: 40.5');
});

test('says where it stands now, and the notes the export left on it', () => {
  expect(
    dialog({ ...row(1), defender: true, training: true, notes: ['The game data here doesn’t know form Foo yet'] })[
      'Status'
    ],
  ).toEqual([
    'Tags: [Keepers]',
    'Gym: Defending a gym',
    'Hyper Training: In training',
    'Notes: The game data here doesn’t know form Foo yet',
  ]);
});

test('writes a date the reader’s way, on the day it was in their time zone', () => {
  expect(dayOf(1600000000000, AU)).toBe('13 Sept 2020');
  expect(dayOf(1600000000000, { locale: 'en-US', timeZone: 'UTC' })).toBe('Sep 13, 2020');
  expect(dayOf(1700000000000, { locale: 'en-AU', timeZone: 'Australia/Sydney' })).toBe('15 Nov 2023');
});

test('steps to the neighbour, and nowhere past either end', () => {
  expect(stepFrom(3, 1, 10)).toBe(4);
  expect(stepFrom(3, -1, 10)).toBe(2);
  expect(stepFrom(0, -1, 10)).toBeNull();
  expect(stepFrom(9, 1, 10)).toBeNull();
});

test('steps nowhere from a Pokémon a new search has taken out of the list', () => {
  expect(stepFrom(-1, 1, 10)).toBeNull();
});

/** The rows a new read of the export makes once it has lost those of `gone`, numbered afresh as `rowsOf` does. */
const readAgain = (rows: readonly Row[], ...gone: number[]) =>
  rows.filter(({ index }) => !gone.includes(index)).map((one, place): Row => ({ ...one, index: place + 1 }));

test('stays on the Pokémon opened when a new read has lost one listed before it', () => {
  expect(foundAgain(row(3), readAgain(ROWS, 1))).toEqual({ ...row(3), index: 2 });
});

test('opens the Pokémon a history entry names by its id', () => {
  expect(foundAgain({ id: row(3).id }, ROWS)).toBe(row(3));
});

test('stays on no Pokémon once the one opened has gone from the export', () => {
  expect(foundAgain(row(3), readAgain(ROWS, 3))).toBeNull();
  expect(foundAgain(row(3), readAgain(ROWS, 1, 3))).toBeNull();
});

test('opens the row pressed where the export gives several one id, and stays on none of them after a new read', () => {
  const pressed: Row = { ...row(3), id: '' };
  const rows = [{ ...row(1), id: '' }, pressed];

  expect(foundAgain(pressed, rows)).toBe(pressed);
  expect(foundAgain(pressed, readAgain(rows))).toBeNull();
});

test('links the species’ Pokédex entry', () => {
  expect(pokedexLink(105)).toBe('#/pokedex?n=105');
});

test('marks a card for each thing its Pokémon is, and for nothing it is not', () => {
  const marks = (over: Partial<Row>) => badgesOf({ ...row(1), ...over });

  expect(marks({})).toEqual([]);
  expect(marks({ shiny: true })).toEqual([{ kind: 'shiny', label: 'Shiny' }]);
  expect(marks({ shadow: true })).toEqual([{ kind: 'shadow', label: 'Shadow' }]);
  expect(marks({ purified: true })).toEqual([{ kind: 'purified', label: 'Purified' }]);
  expect(marks({ max: 'dynamax' })).toEqual([{ kind: 'dynamax', label: 'Dynamax' }]);
  expect(marks({ max: 'gigantamax' })).toEqual([{ kind: 'gigantamax', label: 'Gigantamax' }]);

  // Lucky is the gold ring round the picture instead.
  expect(marks({ lucky: true })).toEqual([]);

  // The fixture's Charmander, which is two things at once.
  expect(badgesOf(row(5)).map(({ label }) => label)).toEqual(['Shadow', 'Dynamax']);
});

test('names the background in its mark, and marks one the game data has no name for too', () => {
  const background = (over: Partial<Row>) => badgesOf({ ...row(1), ...over });

  expect(background({ background: 'special', backgroundName: 'Season 19 2025' })).toEqual([
    { kind: 'background', label: 'Background: Season 19 2025' },
  ]);
  expect(background({ background: 'location', backgroundName: null })).toEqual([
    { kind: 'background', label: 'Background' },
  ]);

  // A card too new for the game data to know.
  expect(background({ background: null, backgroundName: null })).toEqual([{ kind: 'background', label: 'Background' }]);
});

test('tells a screen reader what the card shows, the marks included', () => {
  const bare = (index: number) => holding(row(index), 0, 0);

  expect(cardLabel(bare(2), ['Shiny', 'Background'])).toBe('Alolan Marowak, CP 1203, Shiny, Background');
  expect(cardLabel(bare(1), [])).toBe('Pikachu, CP 764, Favourite');

  // The figure the cards are sorted by follows the CP, as it does on the card.
  expect(cardLabel(bare(1), ['Shiny'], { label: 'IVs', text: '41/45' })).toBe(
    'Pikachu, CP 764, IVs 41/45, Shiny, Favourite',
  );

  // The label replaces the card's text, so it names the costume, and the species a nickname leaves to the picture.
  const costume = ['Gofest 2026 Cap Red'];

  expect(cardLabel({ ...bare(2), nickname: 'Bramble' }, ['Shiny'])).toBe('Bramble, Alolan Marowak, CP 1203, Shiny');
  expect(cardLabel({ ...bare(1), costume }, [])).toBe('Pikachu, GO Fest 2026 Cap Red, CP 764, Favourite');
  expect(cardLabel({ ...bare(1), nickname: 'Sparky', costume }, [])).toBe(
    'Sparky, Pikachu, GO Fest 2026 Cap Red, CP 764, Favourite',
  );

  // Two of Pikachu's costumes share the game master's name, so the label and the dialog say which this is.
  const scarf: Row = { ...bare(1), costume: ['Gofest 2022'], costumeEvolves: null };

  expect(cardLabel(scarf, [])).toBe('Pikachu, GO Fest 2022 Scarf, CP 764, Favourite');
  expect(dialog(scarf)['Identity']).toContain('Costume: GO Fest 2022 Scarf');

  // Neither a species the game data does not know nor a costume it cannot settle on is guessed at.
  expect(cardLabel({ ...bare(1), nickname: 'Sparky', species: null }, [])).toBe('Sparky, CP 764, Favourite');
  expect(cardLabel({ ...bare(1), costume: ['Jan 2020', 'Party Hat'] }, [])).toBe('Pikachu, CP 764, Favourite');

  // A form shown as a mark is said in words, or Unown's `!` and `?` would sound alike.
  const unown = { ...bare(1), species: 'Unown', form: 'Question Mark' };

  expect(cardLabel(unown, [])).toBe('Unown (Question Mark), CP 764, Favourite');
  expect(cardLabel({ ...unown, nickname: 'Why' }, [])).toBe('Why, Unown (Question Mark), CP 764, Favourite');
});

test('tells a screen reader the moves on the card after everything else, and which are legacy', () => {
  const moves = (...held: [string | number, string | number, string?]) =>
    cardLabel(holding(row(1), ...held), ['Shiny']);

  expect(moves('Thunder Shock', 'Grass Knot', 'Thunderbolt')).toBe(
    'Pikachu, CP 764, Shiny, Favourite, Thunder Shock, Grass Knot (legacy), Thunderbolt',
  );

  // One the game data does not know yet is said as the card has it, and an empty slot not at all.
  expect(moves(99999, 0)).toBe('Pikachu, CP 764, Shiny, Favourite, Unknown move');
});
