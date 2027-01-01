/** What the Map page says over the map of what did not load: the files with the entries, or the background map. */

import { greyed } from '../focus.js';
import { countryOf } from '../gpx-dialect.js';
import type { Failure } from './map-load.js';

const LIST = new Intl.ListFormat('en-AU', { type: 'conjunction' });

export function Banner({
  fatal,
  loading,
  unreachable,
  rejected,
  tilesFailed,
  onRetry,
  onClose,
}: {
  tilesFailed: boolean;
  onRetry: () => void;
  onClose: () => void;

  /** Whether there is nothing to draw, which leaves the reader to ask again rather than close this. */
  fatal: boolean;

  /** Whether the files are being asked for. */
  loading: boolean;

  /** The files that could not be fetched, and those that were and could not be read. */
  unreachable: readonly string[];
  rejected: readonly Failure[];
}) {
  return (
    <div id="banner" role="alert" hidden={!fatal && !tilesFailed && unreachable.length === 0 && rejected.length === 0}>
      {fatal ? (
        <>
          Could not load the routes and waypoints. Check your connection and try again.
          <button type="button" class="run" {...greyed(loading, onRetry)}>
            Try again
          </button>
        </>
      ) : (
        <button type="button" class="close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      )}

      {/*
       * What could not be fetched is kept apart from what could not be read: the two want opposite things from the
       * reader, so a server that is down must not read as metadata to correct. A file holds one country, named for it,
       * which is what the first is told by. The second names the file and why, for whoever is changing it.
       */}
      {unreachable.length > 0 && (
        <p>
          Could not load {LIST.format(unreachable.map(countryOf))}, so {unreachable.length === 1 ? 'its' : 'their'}{' '}
          places are missing. Reload the page to try again.
        </p>
      )}

      {tilesFailed && !fatal && <p>The background map could not be loaded.</p>}

      {rejected.length > 0 && (
        <>
          <b>
            {rejected.length} file{rejected.length === 1 ? '' : 's'} rejected — fix the GPX metadata:
          </b>
          <ul>
            {rejected.map(({ file, reason }) => (
              <li key={file}>
                <code>{file}</code> — {reason}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
