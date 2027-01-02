/**
 * `text` with no more than `most` characters of it, and `…` after one cut short. By the character rather than the code
 * unit, so that an emoji is not cut in half.
 */
export function cutShort(text: string, most: number): string {
  const characters = [...text];

  return characters.length > most ? `${characters.slice(0, most).join('').trimEnd()}…` : text;
}
