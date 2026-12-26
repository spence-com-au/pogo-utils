// What a chat app can show for a link to the site: it reads the page's head and runs no script. Exits 1 while the head
// holds a title and neither a description nor a picture, 0 once it holds both, 2 if a step could not be done.
import { BASE } from '../harness/h.mjs';

try {
  const response = await fetch(BASE);

  if (!response.ok) {
    throw new Error(`The site answered ${response.status}`);
  }

  const head = (await response.text()).split('</head>')[0].replace(/<!--[\s\S]*?-->/g, '');
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => tag);
  const says = (name) => metas.find((tag) => new RegExp(`(name|property)=["']${name}["']`, 'i').test(tag));
  const title = /<title>([^<]*)/i.exec(head)?.[1] ?? '';
  const description = says('description') ?? says('og:description');
  const picture = says('og:image') ?? says('twitter:image');

  console.log(`Title: ${title}`);
  console.log(`Description: ${description ?? 'none'}`);
  console.log(`Picture: ${picture ?? 'none'}`);
  console.log('Want a description and a picture, so a link in a chat says what it opens');
  process.exitCode = description && picture ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
}
