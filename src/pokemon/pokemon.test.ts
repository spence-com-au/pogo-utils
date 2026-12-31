/**
 * Two things travel down a `Pokemon` chain — the cursor a marker lands on and the target a new variant hangs off — and
 * every test here is a defect that confuses them.
 *
 * Most assert a state the defaults do not produce, so a declaration that lost its marker fails rather than passing for
 * nothing. `DARMANITAN` and `TAUROS` carry the whole of the cursor and the target between them, so the cases are read
 * off the real dex wherever one of those can say it.
 */

import { expect, test } from 'vitest';

import Pokemon from './pokemon.js';
import POKEMON, { speciesNamed } from './pokedex.js';
import { GALAR, PALDEA } from './regions.js';

test('a marker lands on what was declared last rather than on the species', () => {
  const darmanitan = speciesNamed('DARMANITAN');

  // `isNotReleased` sits after the second `addForm`, so Zen Mode is what it marks. A marker reaching the receiver
  // instead would narrow the species and its Standard Mode out of everything that asks what can be had.
  expect(darmanitan.form('ZEN_MODE').released).toBe(false);
  expect(darmanitan.form('STANDARD_MODE').released).toBe(true);
  expect(darmanitan.released).toBe(true);
});

test('a form hangs off the target, so one name can sit under both a species and its regional variant', () => {
  // Declaring a form twice at the same target throws, so the dex importing at all is this working: `DARMANITAN` names
  // Standard Mode and Zen Mode once on the species and again under Galarian, which collide unless `withRegion` moved
  // the target that `addForm` reads.
  expect(Object.keys(POKEMON)).toHaveLength(1025);

  const galarian = speciesNamed('DARMANITAN').region(GALAR);

  expect(galarian.form('ZEN_MODE').released).toBe(false);
  expect(galarian.form('STANDARD_MODE').released).toBe(true);
});

test("forms declared after a descent are the variant's, not the species'", () => {
  const tauros = speciesNamed('TAUROS');

  // The three breeds are declared after `withRegion(PALDEA)`, so they are Paldean Tauros' forms. Reaching for one on
  // the species has to stop here rather than answer undefined, which is the reading `dom.js` takes of a stale id.
  expect(tauros.region(PALDEA).form('COMBAT_BREED').dex).toBe(128);
  expect(() => tauros.form('COMBAT_BREED')).toThrow(/has no COMBAT_BREED form/);
});

test('a Regional still spawns where the four rarity markers stop it', () => {
  // `isRegional` says where the wild turns one up, not whether it does, so it is the one marker here that leaves
  // spawning alone — and Paldean Tauros not spawning is its own `doesNotSpawn` rather than a consequence of the region.
  expect([speciesNamed('TAUROS').regional, speciesNamed('TAUROS').spawns]).toEqual([true, true]);
  expect(speciesNamed('TAUROS').region(PALDEA).spawns).toBe(false);

  expect(new Pokemon(999).isLegendary().spawns).toBe(false);
  expect(new Pokemon(999).isMythical().spawns).toBe(false);
  expect(new Pokemon(999).isBaby().spawns).toBe(false);
  expect(new Pokemon(999).isUltraBeast().spawns).toBe(false);

  // Meltan is the Mythical the wild does turn up, which it says for itself. `pokedex.ts` marks a class only after every
  // entry is declared, so what an entry says of spawning has to hold whichever of the two came first.
  expect([speciesNamed('MELTAN').mythical, speciesNamed('MELTAN').spawns]).toEqual([true, true]);
  expect(new Pokemon(999).doesSpawn().isMythical().spawns).toBe(true);
  expect(new Pokemon(999).isMythical().doesSpawn().spawns).toBe(true);
});

test('a regional variant keeps its species’ Regional flag unless it hands it back', () => {
  // Every breed of Paldean Tauros is region-locked, so the species' `isRegional` reaches all of them.
  const paldean = speciesNamed('TAUROS').region(PALDEA);

  expect(
    [paldean, ...['COMBAT_BREED', 'BLAZE_BREED', 'AQUA_BREED'].map((breed) => paldean.form(breed))].map(
      (variant) => variant.regional,
    ),
  ).toEqual([true, true, true, true]);

  // Galarian Mr. Mime turns up anywhere, which the `isNotRegional` after `addRegion` says.
  expect([speciesNamed('MR_MIME').regional, speciesNamed('MR_MIME').region(GALAR).regional]).toEqual([true, false]);
});

test('a form starts from where the species stood when it was declared', () => {
  const species = new Pokemon(999).addForm('EARLY').isNotReleased().addForm('LATE');

  // `isNotReleased` landed on Early, so the species never stopped being released and Late inherits that. A form seeded
  // from the defaults instead would quietly re-release everything declared beneath something marked.
  expect(species.form('EARLY').released).toBe(false);
  expect(species.form('LATE').released).toBe(true);
  expect(species.released).toBe(true);

  expect(new Pokemon(999).isNotShinyEligible().addForm('AFTER').form('AFTER').shinyEligible).toBe(false);
});

test('a form or a region the species does not have stops here, naming the species', () => {
  expect(() => speciesNamed('BULBASAUR').form('NOPE')).toThrow(/^BULBASAUR has no NOPE form/);
  expect(() => speciesNamed('BULBASAUR').region(GALAR)).toThrow(/^BULBASAUR has no Galarian form/);
});

test('a form declared twice stops rather than replacing the first', () => {
  const species = new Pokemon(999).addForm('TWICE').isNotReleased();

  // A second declaration overwriting the first would leave it unreachable through `form` and its marker silently
  // undone, which is the one disagreement in this model that could have been quiet.
  expect(() => species.addForm('TWICE')).toThrow(/already has a TWICE form/);
  expect(species.form('TWICE').released).toBe(false);
});

test('a frozen species refuses a builder and goes on answering a read', () => {
  // The dex is frozen once declared, so a builder called from a page throws rather than flipping state every consumer
  // of the shared table sees.
  expect(() => speciesNamed('BULBASAUR').isNotReleased()).toThrow(/^BULBASAUR is frozen/);
  expect(speciesNamed('BULBASAUR').released).toBe(true);
  expect(speciesNamed('BULBASAUR').dex).toBe(1);
});

test('the coercions split the name from the number, through every level of nesting', () => {
  const zen = speciesNamed('DARMANITAN').region(GALAR).form('ZEN_MODE');

  // `as` renames a species' forms and regions with it and recurses, so a variant two levels down reads as its own path
  // rather than as the `#555` it was built with — which is what makes the throws above name something.
  expect(String(zen)).toBe('Galarian DARMANITAN (ZEN_MODE)');

  // Every form and variant shares the species' dex.
  expect(Number(zen)).toBe(555);
});

test('variants list the regions before the forms, each answering for its own', () => {
  // `DARMANITAN` is the one of the two that can show the order at all, carrying a region and two forms at the same
  // level. Asked of a species holding only one kind the list reads the same either way round, which is a test named for
  // something its data cannot say.
  expect(speciesNamed('DARMANITAN').variants.map((variant) => [variant.region, variant.form])).toEqual([
    [GALAR, null],
    [null, 'STANDARD_MODE'],
    [null, 'ZEN_MODE'],
  ]);

  // A variant that carries variants answers for them in turn, so the species lists Paldean Tauros alone and Paldean
  // Tauros lists the three breeds rather than the species listing every descendant.
  expect(speciesNamed('TAUROS').variants).toEqual([
    { region: PALDEA, form: null, pokemon: speciesNamed('TAUROS').region(PALDEA) },
  ]);

  expect(
    speciesNamed('TAUROS')
      .region(PALDEA)
      .variants.map((variant) => variant.form),
  ).toEqual(['COMBAT_BREED', 'BLAZE_BREED', 'AQUA_BREED']);
});

/** A dex number no species has, for a case about a species the dex has not frozen. */
const SPARE = 9001;

/**
 * A marker on the variant once a form hangs off it leaves that form with what it inherited when it was made: the
 * inheritance is a copy taken at creation rather than a lookup through the parent.
 */
test('a variant inherits its parent’s state when it is made, not when it is read', () => {
  const species = new Pokemon(SPARE).withRegion('Hisuian').addForm('BREED');

  species.region('Hisuian').isNotReleased();

  expect(species.region('Hisuian').released).toBe(false);
  expect(species.region('Hisuian').form('BREED').released).toBe(true);
});

/**
 * A region declared twice is refused as a form declared twice is, and for the same reason: a bare `set` would hand the
 * second declaration a fresh variant carrying none of the first's markers, leaving the first unreachable through
 * `region` and its markers silently undone.
 */
test('a region declared twice is refused', () => {
  const species = new Pokemon(SPARE).addRegion('Hisuian');

  expect(() => species.addRegion('Hisuian')).toThrow(/already has a Hisuian variant/);
});

/**
 * Every marker lands on all of what was declared last, which is what makes `addForms` one declaration and not several.
 */
test('a marker after addForms reaches every form it declared', () => {
  const species = new Pokemon(SPARE).addForms('ONE', 'TWO', 'THREE').isNotReleased();

  expect(['ONE', 'TWO', 'THREE'].map((form) => species.form(form).released)).toEqual([false, false, false]);
  expect(species.released).toBe(true);
});

/**
 * How `pokedex.ts` marks what is vended, after every entry has moved its cursor on: the marker reaches the species and
 * its forms, and stops at a regional variant, which is released apart from it.
 */
test('a marker after inEveryForm reaches the species and its forms, and not its regional variants', () => {
  const species = new Pokemon(SPARE).addRegion('Hisuian').addForms('ONE', 'TWO');

  species.inEveryForm().isNotReleased();

  expect([species, species.form('ONE'), species.form('TWO')].map(({ released }) => released)).toEqual([
    false,
    false,
    false,
  ]);
  expect(species.region('Hisuian').released).toBe(true);
});

/** Freezing seals the variants too, so a builder reached through `form` or `region` throws as the species' own does. */
test('freeze reaches a variant', () => {
  const species = new Pokemon(SPARE).addForm('SPEED').addRegion('Hisuian').freeze();

  expect(() => species.form('SPEED').isNotReleased()).toThrow(/is frozen/);
  expect(() => species.region('Hisuian').addRegion('Paldean')).toThrow(/is frozen/);
});
