/**
 * Google as `src/drive.ts` meets it: the script that signs the reader in, and a Drive that keeps what is saved to it.
 * It answers as [the Drive API](https://developers.google.com/workspace/drive/api/reference/rest/v3/files) is
 * documented to, so a test over it says nothing of whether Google still does.
 */

import { vi } from 'vitest';

const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOADS = 'https://www.googleapis.com/upload/drive/v3/files';

/** When a fake Drive's first copy is saved, each after it being a day later. */
const FIRST = Date.UTC(2099, 10, 23, 9);
const DAY = 86_400_000;

export class FakeGoogle {
  /** How many times the script was asked for, and the sign-in window opened. */
  scripts = 0;
  signIns = 0;

  /** Whether the script loads, or does as an empty file, which is how a content blocker can answer for it. */
  loads: boolean | 'empty' = true;

  /** What goes wrong with a sign-in: an error Google answers, or a window's. */
  refuses: { answer: string } | { window: 'popup_closed' | 'popup_failed_to_open' } | null = null;

  /** How many seconds each sign-in gives. */
  seconds = 3599;

  /** What Drive refuses everything with, or null where it takes it. */
  refusal: { status: number; body: string } | null = null;

  /** The copies in the reader's Drive by their IDs, in the order they were saved. */
  readonly copies = new Map<string, { text: string; saved: number }>();

  #saves = 0;
  #token = '';

  /** Saves `text` as a copy, as the site open on another device does. */
  save(text: string, id = `copy-${this.copies.size + 1}`) {
    this.copies.delete(id);
    this.copies.set(id, { text, saved: FIRST + this.#saves++ * DAY });
  }

  /** Takes back the access last given, as a reader can in their Google account. */
  revoke() {
    this.#token = '';
  }

  /** What a `<script>` put on the page does. */
  load(script: { src: string; onload(): void; onerror(): void }) {
    this.scripts++;

    queueMicrotask(() => {
      if (!this.loads || !script.src.startsWith('https://accounts.google.com/')) {
        script.onerror();

        return;
      }

      vi.stubGlobal('google', this.loads === 'empty' ? undefined : this);
      script.onload();
    });
  }

  readonly accounts = {
    oauth2: {
      initTokenClient: (client: google.accounts.oauth2.TokenClientConfig) => ({
        requestAccessToken: () => {
          this.signIns++;

          if (this.refuses && 'window' in this.refuses) {
            client.error_callback?.({ type: this.refuses.window } as google.accounts.oauth2.ClientConfigError);
          } else if (this.refuses) {
            client.callback({ error: this.refuses.answer } as google.accounts.oauth2.TokenResponse);
          } else {
            this.#token = `${client.client_id} ${client.scope} ${this.signIns}`;

            client.callback({
              access_token: this.#token,
              expires_in: String(this.seconds),
            } as google.accounts.oauth2.TokenResponse);
          }
        },
      }),
    },
  };

  readonly fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const { method = 'GET', body } = init;
    const url = new URL(input);
    const at = url.origin + url.pathname;
    const id = at.slice(at.lastIndexOf('/') + 1);

    if (this.#token === '' || new Headers(init.headers).get('Authorization') !== `Bearer ${this.#token}`) {
      return new Response('{"error":{"message":"Request had invalid authentication credentials."}}', { status: 401 });
    }

    if (this.refusal) {
      return new Response(this.refusal.body, { status: this.refusal.status });
    }

    if (method === 'GET' && at === FILES && url.searchParams.get('spaces') === 'appDataFolder') {
      const [newest] = [...this.copies].reverse();

      return Response.json({
        files: newest ? [{ id: newest[0], modifiedTime: new Date(newest[1].saved).toISOString() }] : [],
      });
    }

    if (method === 'GET' && url.searchParams.get('alt') === 'media') {
      return new Response(this.copies.get(id)?.text);
    }

    // Where to send a copy: a new one, which has to be put in the site's own folder, or one over a copy already there.
    if (method === 'POST' && at === UPLOADS && JSON.parse(String(body)).parents?.[0] === 'appDataFolder') {
      return new Response(null, { headers: { Location: `https://upload.test/copy-${this.copies.size + 1}` } });
    }

    if (method === 'PATCH' && at === `${UPLOADS}/${id}` && this.copies.has(id)) {
      return new Response(null, { headers: { Location: `https://upload.test/${id}` } });
    }

    if (method === 'PUT' && url.host === 'upload.test') {
      this.save(String(body), id);

      return Response.json({ id });
    }

    throw new Error(`Nothing here answers ${method} ${input}`);
  };
}

/** Puts a fake Google behind the page, for `vi.unstubAllGlobals` to take away. */
export function installFakeGoogle(): FakeGoogle {
  const google = new FakeGoogle();

  vi.stubGlobal('google', google);
  vi.stubGlobal('fetch', google.fetch);
  vi.stubGlobal('document', {
    createElement: () => ({ remove() {} }),
    head: { append: (script: Parameters<FakeGoogle['load']>[0]) => google.load(script) },
  });

  return google;
}
