import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

import { SITE } from './ics.mts';

/** What each `<meta>` in `index.html` holds, by its `name` or `property`. */
const METAS = new Map(
  [...readFileSync('index.html', 'utf8').matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]+)"/g)].map(
    ([, name, content]) => [name, content],
  ),
);

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8')) as {
  name: string;
  description: string;
  icons: { src: string }[];
};

/** Each is a copy the build does not check: a picture renamed or a site moved would leave every link without one. */
test('the preview of a link says what the manifest says, with one of its icons', () => {
  expect(METAS.get('og:title')).toBe(manifest.name);
  expect(METAS.get('description')).toBe(manifest.description);
  expect(METAS.get('og:description')).toBe(manifest.description);
  expect(manifest.icons.map(({ src }) => `${SITE}/${src}`)).toContain(METAS.get('og:image'));
});
