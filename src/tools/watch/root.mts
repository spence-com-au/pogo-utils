/**
 * The root of the server at the address `server`, with one slash at its end, which is not always the host's own root.
 * One behind a reverse proxy under a subpath, as `https://example.com/ntfy`, answers at `https://example.com/ntfy/`, so
 * the path is kept. Throws on an address `fetch` cannot reach, which parsing alone does not tell: `localhost:8080` is a
 * URL as well, `localhost:` read as its scheme.
 */
export function rootOf(server: string): URL {
  const url = new URL(server.replace(/\/*$/, '/'));

  if (!/^https?:$/.test(url.protocol)) {
    throw new TypeError(`${url.protocol} is neither http: nor https:`);
  }

  return url;
}
