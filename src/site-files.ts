/**
 * The two files a reader can open here, told apart by what is in them. Each has a button of its own, which refuses the
 * other, so what is said of one names the button that takes it rather than leave the reader to think their file is no
 * good.
 */

import { canKeep } from './export-file.js';
import { NAMESPACE, OLD_PREFIX } from './storage-names.js';

/** PGSharp's export or a site backup. */
export type SiteFile = 'export' | 'backup';

/** The object `text` is the JSON of, or null where it is none. */
function objectIn(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);

    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Which of the site's files `text` is, or null for any other. */
function fileIn(text: string): SiteFile | null {
  const value = objectIn(text);

  if (value === null) {
    return null;
  }

  if (Array.isArray(value.pokemons)) {
    return 'export';
  }

  // The first version of a backup says whose it is in front of its keys alone.
  return value.namespace === NAMESPACE || Object.keys(value).some((key) => key.startsWith(OLD_PREFIX))
    ? 'backup'
    : null;
}

/**
 * What to tell the reader of `text`, refused where `wanted` was asked for, if it is another of the site's files: what
 * it is and where it goes, to follow a colon. Null where it is not.
 */
export function otherFile(text: string, wanted: SiteFile): string | null {
  const file = fileIn(text);

  switch (file === wanted ? null : file) {
    case 'export':
      return `it is PGSharp’s export. ${canKeep() ? 'Choose the folder it is in' : 'Open it'} with 📱 in the top bar.`;

    case 'backup':
      return 'it is a backup of this site. Import it with ⚙️ in the top bar.';

    case null:
      return null;
  }
}
