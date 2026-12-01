/**
 * The entry point, and the only module the markup names.
 *
 * Every stylesheet is imported here rather than by each page, which is esbuild's decision rather than a preference: a
 * page is reached through `import()`, so a stylesheet imported from one lands in that chunk's own CSS file — and
 * esbuild ships no runtime to fetch it, so the page sheets were emitted and nothing ever loaded them.
 *
 * Importing them from the entry puts the lot in the one `main.css` that `index.html` links. What makes that safe is
 * the scoping: each page sheet is wrapped in `body[data-page='…']`, between them giving the same class names a
 * different meaning per page.
 */

import { render } from 'preact';

// The shell's own, which outlive any page: the design tokens, the tab bar, and the shared heading and footer.
import './theme.css';
import './nav.css';
import './chrome.css';

/*
 * Leaflet's, ahead of the page sheets because `map.css` overrides its popup rules. The scoping makes those
 * overrides win on specificity alone, so the order is belt and braces rather than the thing holding them up.
 */
import 'leaflet/dist/leaflet.css';

// The pages', in the tab bar's order. Each is scoped to its own page and inert on the others.
import './events.css';
import './map.css';
import './search.css';
import './pokedex.css';
import './integrations.css';
import './switch-link.css';
import './battle.css';

import { byId } from './dom.js';
import { dropObsoleteStorage } from './obsolete-storage.js';
import { Shell } from './shell.js';

dropObsoleteStorage();

render(<Shell />, byId('root'));
