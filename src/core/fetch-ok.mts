/**
 * Fetching as the pages and the Node scripts alike do it, and naming the status of a response that failed. In
 * `src/core/` because it runs in a browser as well as under Node: both projects check it, each against its own `fetch`.
 */

/**
 * A response's status as a failure names it: the code, and the reason phrase after it where the server sent one.
 * HTTP/2 sends no reason phrase, so the code alone is all there is to say — trimmed here rather than where it is
 * printed, so that no space trails it whether it ends the message or something follows it: `…: 404` and
 * `…: 302, not a redirect`.
 */
export const httpStatus = (response: Response): string => `${response.status} ${response.statusText}`.trim();

/**
 * `fetch`, refusing a response that is not ok with its status alone, so each caller names the file in its own words.
 */
export async function fetchOk(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);

  if (!response.ok) {
    throw new Error(httpStatus(response));
  }

  return response;
}

/**
 * Where `url` redirects to, as an absolute URL, without following it: the one hop, read off the `Location` header, so
 * a script can stop at the destination without fetching it. Throws on anything that is not a redirect.
 */
export async function redirectOf(url: string): Promise<string> {
  const response = await fetch(url, { redirect: 'manual' });
  const location = response.headers.get('location');

  if (response.status < 300 || response.status >= 400 || location === null) {
    throw new Error(`${url}: ${httpStatus(response)}, not a redirect`);
  }

  return new URL(location, url).href;
}
