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
import './organise.css';
import './battle.css';
import './integrations.css';

// The privacy policy's, which is a document of its own but links the same `main.css`.
import './privacy.css';

import { coinBagReleaseStore } from './coin-bag/release-store.js';
import { consoleLog, setPhoneLog } from './core/phone-log.mts';
import { byId } from './dom.js';
import { KEYS } from './event-prefs.js';
import { eventStore } from './event-store.js';
import { pgsharpReleaseStore } from './pgsharp/release-store.js';
import { onSavedElsewhere } from './saved-elsewhere.js';
import { keepScroll } from './scroll.js';
import { Shell } from './shell.js';
import './translated.js';

const root = byId('root');

// The phone log, to the console for as long as the document lives: what the site sends the phone, at `debug`, which
// DevTools keeps under Verbose, and a failure at `warn`.
setPhoneLog(consoleLog());

// For as long as the document lives, the top bar reading the store on every page. Ahead of the first draw, which reads
// the preferences for the first time, so no save falls between the two.
onSavedElsewhere(Object.values(KEYS), () => eventStore.savedElsewhere());

// The computer may have gone to another time zone while the tab was out of view, as on a flight.
document.addEventListener('visibilitychange', () => eventStore.followZone());

for (const store of [pgsharpReleaseStore, coinBagReleaseStore]) {
  onSavedElsewhere([store.acknowledgedKey], () => void store.savedElsewhere());
}

keepScroll(root);
render(<Shell />, root);
