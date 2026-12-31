/**
 * `work` with its answer for each thing it is asked of kept. A search asks its atoms of every Pokémon, so it would fold
 * the same value and the same names over and over, which costs more than the rest of the search.
 */
export function remembered<T, K = string>(work: (asked: K) => T): (asked: K) => T {
  const answers = new Map<K, T>();

  return (asked) => {
    let answer = answers.get(asked);

    if (answer === undefined) {
      answer = work(asked);
      answers.set(asked, answer);
    }

    return answer;
  };
}
