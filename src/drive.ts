/**
 * The site backup's copy in the reader's own Google Drive: one file, in the hidden folder Drive gives each app, which
 * neither the reader nor another app can open. The `drive.appdata` scope reaches that folder and nothing else of
 * theirs.
 *
 * The site has no server to keep a Google secret, so Google gives it an hour's access at a time and nothing to renew it
 * with. Each hour's comes of a sign-in window, which a browser opens only for a press. So nothing here runs unless the
 * reader has just asked for it.
 *
 * Failures are worded for Settings, which shows them after what it was doing and a colon.
 */

import { httpStatus, PATIENCE_MS } from './core/fetch-ok.mts';

/** Google's own script for signing in, which Google asks sites to load from there rather than keep a copy of. */
const SIGN_IN = 'https://accounts.google.com/gsi/client';

/**
 * What Google knows this site by. No secret, since every sign-in shows it: Google takes it only from a page on one of
 * the origins that the site's project in the Google Cloud console lists.
 */
const CLIENT_ID = '410226361897-ns2phlrq1pe9q3q1gs679esrfvf0h4gd.apps.googleusercontent.com';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

const API = 'https://www.googleapis.com';

/** How long a copy has to arrive, either way: an export runs to megabytes, and a phone may be on a slow connection. */
const TRANSFER_MS = 5 * 60_000;

const UNREACHABLE = 'check your connection and try again';
const NOT_LOADED = 'the Google sign-in did not load. A content blocker or your connection may be stopping it';
const UNFINISHED = 'the Google sign-in was not finished';

/** The copy in Drive, and when it was saved. */
export interface DriveCopy {
  id: string;
  saved: Date;
}

let loading: Promise<void> | null = null;

/**
 * Loads Google's script, once. Called ahead of the press that needs it, since a browser lets a press open a window only
 * for so long after it. One that did not load, or not within `PATIENCE_MS`, is asked for again by the next call: on a
 * connection that has died unnoticed, a browser can wait over two minutes to say so.
 */
export function loadSignIn(): Promise<void> {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');

    const fail = (reason: string) => {
      clearTimeout(patience);
      loading = null;

      // Taken off the page it is still fetched, and its end would then have a later call's script asked for again.
      script.onerror = null;
      script.onload = null;
      script.remove();
      reject(new Error(reason));
    };

    const patience = setTimeout(() => fail(UNREACHABLE), PATIENCE_MS);

    script.src = SIGN_IN;

    // The error does not say why, and a browser can say that it is online over a connection that has died.
    script.onerror = () => fail(navigator.onLine ? NOT_LOADED : UNREACHABLE);

    script.onload = () => {
      // A content blocker can answer with an empty file, which loads as Google's own does.
      if (typeof google === 'undefined') {
        fail(NOT_LOADED);

        return;
      }

      clearTimeout(patience);
      resolve();
    };

    document.head.append(script);
  });

  return loading;
}

/**
 * The access Google last gave, and when it runs out. Held in memory alone: in `localStorage` it would be one more key
 * of the site backup.
 */
let access: { token: string; until: number } | null = null;

/** A token Drive will take, signing in for one where none is held. */
async function signIn(): Promise<string> {
  if (access !== null && Date.now() < access.until) {
    return access.token;
  }

  await loadSignIn();

  const { access_token: token, expires_in: seconds } = await new Promise<google.accounts.oauth2.TokenResponse>(
    (resolve, reject) => {
      google.accounts.oauth2
        .initTokenClient({
          client_id: CLIENT_ID,
          scope: SCOPE,
          callback: (answer) => (answer.error ? reject(new Error(UNFINISHED)) : resolve(answer)),
          error_callback: ({ type }) =>
            reject(
              new Error(type === 'popup_failed_to_open' ? 'allow pop-ups for this site and try again' : UNFINISHED),
            ),
        })
        .requestAccessToken();
    },
  );

  // A minute short, so that it does not run out between one request and the next.
  access = { token, until: Date.now() + (Number(seconds) - 60) * 1000 };

  return token;
}

/** What Drive answers at `url`, read whole, or a refusal in Google's own words, which say when a Drive is full. */
async function ask(url: string, init: RequestInit = {}, patience = PATIENCE_MS) {
  const headers = { 'Authorization': `Bearer ${await signIn()}`, 'Content-Type': 'application/json' };
  let response: Response;
  let text: string;

  try {
    response = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(patience) });
    text = await response.text();
  } catch (e) {
    throw new Error(UNREACHABLE, { cause: e });
  }

  if (response.status === 401) {
    access = null;

    throw new Error('the Google sign-in ran out, so try again');
  }

  if (!response.ok) {
    throw new Error(reasonIn(text) ?? httpStatus(response));
  }

  return { text, headers: response.headers };
}

/** The reason a refusal of Google's gives, or null for one that is not in the shape its APIs answer in. */
function reasonIn(text: string): string | null {
  try {
    return (JSON.parse(text) as { error: { message: string } }).error.message;
  } catch {
    return null;
  }
}

/**
 * The copy in the reader's Drive, or null where there is none. The newest, as two devices that each save a first copy
 * at once leave two.
 */
export async function findCopy(): Promise<DriveCopy | null> {
  const query = new URLSearchParams({
    spaces: 'appDataFolder',
    orderBy: 'modifiedTime desc',
    pageSize: '1',
    fields: 'files(id,modifiedTime)',
  });

  const { text } = await ask(`${API}/drive/v3/files?${query}`);
  const [newest] = (JSON.parse(text) as { files: { id: string; modifiedTime: string }[] }).files;

  return newest === undefined ? null : { id: newest.id, saved: new Date(newest.modifiedTime) };
}

/** What `copy` holds. */
export const readCopy = async ({ id }: DriveCopy): Promise<string> =>
  (await ask(`${API}/drive/v3/files/${id}?alt=media`, {}, TRANSFER_MS)).text;

/**
 * Saves `text` as the copy in Drive, answering the one it took the place of, or null where it is the first.
 *
 * As a resumable upload, though none is ever resumed: it is the one kind Google takes past 5 MB, and it leaves the copy
 * in Drive as it was until all of the new one has arrived.
 */
export async function saveCopy(text: string): Promise<DriveCopy | null> {
  const before = await findCopy();
  const start = `${API}/upload/drive/v3/files`;
  const { headers } = await (before === null
    ? ask(`${start}?uploadType=resumable`, {
        method: 'POST',
        body: JSON.stringify({ name: 'pogo-utils-backup.json', parents: ['appDataFolder'] }),
      })
    : ask(`${start}/${before.id}?uploadType=resumable`, { method: 'PATCH', body: '{}' }));

  const upload = headers.get('Location');

  if (upload === null) {
    throw new Error('Google did not say where to send it');
  }

  await ask(upload, { method: 'PUT', body: text }, TRANSFER_MS);

  return before;
}
