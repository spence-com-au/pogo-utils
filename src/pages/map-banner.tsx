/** What could not be loaded for the Map page, said over the map: the background, some of the files or all of them. */

import { greyed } from '../focus.js';
import { countryOf } from '../gpx-dialect.js';
import type { Files } from './map-files.js';

const LIST = new Intl.ListFormat('en-AU', { type: 'conjunction' });

export function Banner({
  files: { fatal, loading, unreachable, rejected, retry },
  tilesFailed,
  onClose,
}: {
  files: Pick<Files, 'fatal' | 'loading' | 'unreachable' | 'rejected' | 'retry'>;
  tilesFailed: boolean;
  onClose: () => void;
}) {
  return (
    <div id="banner" role="alert" hidden={!fatal && !tilesFailed && unreachable.length === 0 && rejected.length === 0}>
      {fatal ? (
        <>
          Could not load the routes and waypoints. Check your connection and try again.
          <button type="button" class="run" {...greyed(loading, () => retry())}>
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
