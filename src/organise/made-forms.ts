/**
 * The forms a Pokémon is given by fusing it with another or by giving it its crown, by species. Each is made from the
 * one other form its species has.
 */
export const MADE_FORMS: Readonly<Record<string, readonly string[]>> = {
  Kyurem: ['Black', 'White'],
  Necrozma: ['Dusk Mane', 'Dawn Wings', 'Ultra'],
  Zacian: ['Crowned Sword'],
  Zamazenta: ['Crowned Shield'],
  Calyrex: ['Ice Rider', 'Shadow Rider'],
};
