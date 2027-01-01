/** The parties the Battle tab remembers, in the database the battle's Worker shares with the page. */

import { inStore } from '../indexed-db.js';
import { type Shelf } from '../tools/battle/party-memory.mts';
import { DATABASE } from './awake.js';

const STORE = 'parties';

export const partyShelf: Shelf = {
  get: (key) => inStore<unknown>(DATABASE, STORE, 'readonly', (store) => store.get(key)),
  put: (key, party) => inStore(DATABASE, STORE, 'readwrite', (store) => store.put(party, key)),
};
